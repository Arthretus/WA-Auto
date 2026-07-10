import fs from 'node:fs';
import pkg from 'whatsapp-web.js';
import QRCode from 'qrcode';
import { config } from './config.js';
import { parseDrive, looksLikeDrive } from './parser.js';
import { classifyAndExtract, isLLMEnabled, llmInfo } from './llm.js';
import {
  upsertMessage, insertDrive, driveExistsForMessage,
  getConfig, setConfig, getAllMessages, deleteDriveByMessage,
  isProcessed, markProcessed, resetProcessed,
} from './db.js';

const { Client, LocalAuth } = pkg;

// Connection lifecycle state exposed to the API/UI.
let state = 'starting'; // starting | qr | authenticated | ready | disconnected | auth_failure
let lastQrDataUrl = null;
let clientInfo = null; // { pushname, wid }
let groupsCache = [];

const listeners = new Set();
function emit() {
  for (const fn of listeners) fn(getStatus());
}
export function onStatusChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

fs.mkdirSync(config.authPath, { recursive: true });

const client = new Client({
  authStrategy: new LocalAuth({ dataPath: config.authPath }),
  puppeteer: {
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
    ],
  },
});

client.on('qr', async (qr) => {
  state = 'qr';
  try {
    lastQrDataUrl = await QRCode.toDataURL(qr, { margin: 1, width: 320 });
  } catch {
    lastQrDataUrl = null;
  }
  console.log('[wa] QR generated — open the web app to scan it.');
  emit();
});

client.on('authenticated', () => {
  state = 'authenticated';
  lastQrDataUrl = null;
  console.log('[wa] authenticated');
  emit();
});

client.on('auth_failure', (msg) => {
  state = 'auth_failure';
  console.error('[wa] auth failure:', msg);
  emit();
});

client.on('ready', async () => {
  state = 'ready';
  lastQrDataUrl = null;
  clientInfo = {
    pushname: client.info?.pushname ?? null,
    wid: client.info?.wid?._serialized ?? null,
  };
  console.log(`[wa] ready as ${clientInfo.pushname}`);
  emit();
  await refreshGroups();
  await backfill();
});

client.on('disconnected', (reason) => {
  state = 'disconnected';
  console.warn('[wa] disconnected:', reason);
  emit();
});

// New messages (both incoming and our own via message_create).
client.on('message_create', (msg) => handleMessage(msg).catch((e) => console.error('[wa] handle error', e)));

async function handleMessage(msg) {
  let chat;
  try {
    chat = await msg.getChat();
  } catch {
    return;
  }
  if (!chat.isGroup) return;
  if (!isTargetGroup(chat)) return;

  const body = msg.body || '';
  if (!body.trim()) return;

  upsertMessage({
    id: msg.id?._serialized || msg.id?.id || String(msg.id),
    chatId: chat.id?._serialized,
    chatName: chat.name,
    author: msg.author || msg.from,
    timestamp: (msg.timestamp || Math.floor(Date.now() / 1000)) * 1000,
    body,
  });

  enqueue(() => processMessage({
    id: msg.id?._serialized || String(msg.id),
    body,
    author: msg.author || msg.from,
    timestamp: (msg.timestamp || Math.floor(Date.now() / 1000)) * 1000,
  }));
}

// Serialize all extraction so LLM calls never burst past the provider's rate
// limit — live messages and backfill share one queue.
const pstats = { queued: 0, done: 0, gated: 0, llmCalls: 0, llmErrors: 0, drives: 0, lastError: null, inFlight: false };
let queue = Promise.resolve();
function enqueue(fn) {
  pstats_queue();
  queue = queue.then(async () => {
    pstats.inFlight = true;
    try { await fn(); } finally { pstats.done += 1; pstats.inFlight = false; }
  }).catch((e) => { pstats.lastError = e.message; console.error('[wa] process error:', e.message); });
  return queue;
}
function pstats_queue() { pstats.queued += 1; }

export function getProcessingStats() {
  return { ...pstats };
}

// Classify + extract a single message. LLM decides is_drive when enabled;
// falls back to the rule-based parser if the LLM errors or is disabled.
// Returns true if a drive was stored.
async function processMessage(m) {
  if (isProcessed(m.id) || driveExistsForMessage(m.id)) return false;

  // Cheap gate: only spend an LLM call on messages that look job-related.
  // Real drive posts hit many keywords; this filters out obvious chatter.
  let parsed = null;
  if (looksLikeDrive(m.body)) {
    pstats.gated += 1;
    if (isLLMEnabled()) {
      try {
        pstats.llmCalls += 1;
        parsed = await classifyAndExtract(m.body);
      } catch (e) {
        pstats.llmErrors += 1;
        pstats.lastError = e.message;
        console.error('[llm] falling back to rules:', e.message);
        parsed = parseDrive(m.body);
      }
    } else {
      parsed = parseDrive(m.body);
    }
  }

  if (parsed) {
    pstats.drives += 1;
    insertDrive({ messageId: m.id, author: m.author, postedAt: m.timestamp, ...parsed });
    console.log(`[wa] drive: ${parsed.company || '(unknown company)'}`);
  }
  markProcessed(m.id);
  return !!parsed;
}

function isTargetGroup(chat) {
  // Priority: explicit group id chosen in UI > GROUP_NAME env > any group.
  const chosenId = getConfig('target_group_id');
  if (chosenId) return chat.id?._serialized === chosenId;
  if (config.groupName) {
    return (chat.name || '').toLowerCase() === config.groupName.toLowerCase();
  }
  return true; // no filter set yet — ingest all groups
}

async function backfill() {
  try {
    const chosenId = getConfig('target_group_id');
    const chats = await client.getChats();
    const groups = chats.filter((c) => isGroupChat(c) && (chosenId ? c.id._serialized === chosenId : isTargetGroup(c)));
    for (const chat of groups) {
      const messages = await chat.fetchMessages({ limit: config.backfillLimit });
      for (const msg of messages) {
        const body = msg.body || '';
        if (!body.trim()) continue;
        const id = msg.id?._serialized || String(msg.id);
        upsertMessage({
          id,
          chatId: chat.id?._serialized,
          chatName: chat.name,
          author: msg.author || msg.from,
          timestamp: (msg.timestamp || 0) * 1000,
          body,
        });
        enqueue(() => processMessage({ id, body, author: msg.author || msg.from, timestamp: (msg.timestamp || 0) * 1000 }));
      }
      console.log(`[wa] backfilled ${messages.length} messages from "${chat.name}" (extraction queued)`);
    }
  } catch (e) {
    console.error('[wa] backfill failed:', e.message);
  }
}

// A chat is a group if WhatsApp flags it, or its id lives on the group server
// (@g.us) — the latter also covers Community announcement/sub-groups, which
// don't always set isGroup on freshly linked devices.
function isGroupChat(c) {
  return (
    c?.isGroup === true ||
    c?.id?.server === 'g.us' ||
    (typeof c?.id?._serialized === 'string' && c.id._serialized.endsWith('@g.us')) ||
    !!c?.groupMetadata
  );
}

let lastChatDebug = { total: 0, groups: 0, at: 0, error: null };

async function refreshGroups() {
  try {
    const chats = await client.getChats();
    const groups = chats.filter(isGroupChat);
    groupsCache = groups.map((c) => ({
      id: c.id._serialized,
      name: c.name || c.formattedTitle || '(unnamed group)',
      participants: c.groupMetadata?.participants?.length ?? c.participants?.length ?? null,
      unread: c.unreadCount ?? 0,
    }));
    lastChatDebug = { total: chats.length, groups: groups.length, at: Date.now(), error: null };
    console.log(`[wa] refreshGroups: ${chats.length} chats, ${groups.length} groups`);
  } catch (e) {
    lastChatDebug = { ...lastChatDebug, at: Date.now(), error: e.message };
    console.error('[wa] refreshGroups failed:', e.message);
  }
}

export function getDebug() {
  return { state, ...lastChatDebug, cached: groupsCache.length };
}

// ---- public API used by routes ----------------------------------------

export function getStatus() {
  return {
    state,
    connected: state === 'ready',
    hasQr: !!lastQrDataUrl,
    info: clientInfo,
    targetGroupId: getConfig('target_group_id'),
    targetGroupName: getConfig('target_group_name') || config.groupName || null,
  };
}

export function getQr() {
  return lastQrDataUrl;
}

export async function getGroups() {
  if (state === 'ready') await refreshGroups();
  return groupsCache;
}

export function setTargetGroup(id, name) {
  setConfig('target_group_id', id);
  setConfig('target_group_name', name || null);
  // Pull history for the newly chosen group.
  if (state === 'ready') backfill().catch((e) => console.error(e));
  emit();
  return getStatus();
}

/**
 * Re-run extraction across every stored message. Drops auto-generated drives
 * (keeping any you manually edited), clears the processed flag, and re-queues
 * everything through the current extractor. Runs in the background because with
 * the LLM enabled it can take a while; drives stream in as they're detected.
 */
export function reprocessAll() {
  const messages = getAllMessages();
  for (const m of messages) {
    deleteDriveByMessage(m.id); // only removes non-edited drives
  }
  resetProcessed();
  for (const m of messages) {
    enqueue(() => processMessage({ id: m.id, body: m.body, author: m.author, timestamp: m.timestamp }));
  }
  console.log(`[wa] reprocess queued for ${messages.length} messages`);
  return { queued: messages.length, extractor: isLLMEnabled() ? 'llm' : 'rules' };
}

export { llmInfo };

export async function logout() {
  try {
    await client.logout();
  } catch (e) {
    console.error('[wa] logout error:', e.message);
  }
  state = 'disconnected';
  clientInfo = null;
  emit();
}

export function initWhatsApp() {
  console.log('[wa] initializing client…');
  client.initialize().catch((e) => {
    state = 'auth_failure';
    console.error('[wa] initialize failed:', e.message);
    emit();
  });
}

export { deleteDriveByMessage };
