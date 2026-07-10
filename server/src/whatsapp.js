import fs from 'node:fs';
import pkg from 'whatsapp-web.js';
import QRCode from 'qrcode';
import { config } from './config.js';
import { parseDrive } from './parser.js';
import {
  upsertMessage, insertDrive, driveExistsForMessage,
  getConfig, setConfig, getAllMessages, deleteDriveByMessage,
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

  ingest({
    id: msg.id?._serialized || String(msg.id),
    body,
    author: msg.author || msg.from,
    timestamp: (msg.timestamp || Math.floor(Date.now() / 1000)) * 1000,
  });
}

function ingest(m) {
  if (driveExistsForMessage(m.id)) return;
  const parsed = parseDrive(m.body);
  if (!parsed) return;
  insertDrive({
    messageId: m.id,
    author: m.author,
    postedAt: m.timestamp,
    ...parsed,
  });
  console.log(`[wa] drive detected: ${parsed.company || '(unknown company)'}`);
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
    const groups = chats.filter((c) => c.isGroup && (chosenId ? c.id._serialized === chosenId : isTargetGroup(c)));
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
        ingest({ id, body, author: msg.author || msg.from, timestamp: (msg.timestamp || 0) * 1000 });
      }
      console.log(`[wa] backfilled ${messages.length} messages from "${chat.name}"`);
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

/** Re-run the parser across every stored message (e.g. after tuning rules). */
export function reprocessAll() {
  const messages = getAllMessages();
  let created = 0;
  for (const m of messages) {
    if (driveExistsForMessage(m.id)) continue;
    const parsed = parseDrive(m.body);
    if (!parsed) continue;
    insertDrive({ messageId: m.id, author: m.author, postedAt: m.timestamp, ...parsed });
    created += 1;
  }
  return { scanned: messages.length, created };
}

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
