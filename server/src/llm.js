// Provider-agnostic LLM extractor over any OpenAI-compatible chat API.
// Defaults to Groq's free endpoint; works unchanged with a local Ollama
// (LLM_BASE_URL=http://localhost:11434/v1). Given one WhatsApp message it
// decides whether the message is a real placement/internship drive and, if so,
// pulls out the structured fields. Returns the same shape as the rule-based
// parser (camelCase) so the ingestion path is identical, or null if not a drive.

import { config } from './config.js';

const { enabled, baseUrl, model, apiKey, provider } = config.llm;

export function isLLMEnabled() {
  return enabled;
}

export function llmInfo() {
  return { enabled, provider, model, baseUrl };
}

const SYSTEM_PROMPT = `You extract campus placement / internship drive details from a SINGLE WhatsApp message and respond with ONLY a JSON object (no prose, no markdown).

First decide is_drive: true only if the message is an official placement or internship DRIVE ANNOUNCEMENT — a company hiring/registration post carrying details such as company, role, stipend/CTC, eligibility, or how to register/apply. Casual chat, questions, opinions, reactions, doubts, "which company", "is it paid", forwarded jokes, and coordinator small-talk are NOT drives (is_drive=false).

Return exactly these keys:
- is_drive: boolean
- company: string|null
- role: string|null            (job profile / position)
- stipend: string|null         (as written, e.g. "40000 pm")
- ctc: string|null             (full-time / on-conversion package, e.g. "8 LPA")
- location: string|null        (work location)
- work_mode: "Remote"|"Hybrid"|"Onsite"|null
- eligibility: string|null     (branches / CGPA / backlog / experience criteria, concise)
- cgpa: string|null            (minimum CGPA as a number string, e.g. "8")
- batch: string|null           (graduation year, e.g. "2027")
- deadline_text: string|null   (the exact deadline phrase as written)
- deadline_iso: string|null    (deadline date as YYYY-MM-DD, or null if none/unclear)
- apply_link: string|null      (registration / application URL)

Use TODAY's date to resolve year-less or relative dates. If is_drive is false, set every other field to null. Never invent values — use null when a field is absent. Output must be valid JSON.`;

async function callChat(messages, { retries = 3 } = {}) {
  const url = `${baseUrl}/chat/completions`;
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          temperature: 0,
          max_tokens: 600,
          response_format: { type: 'json_object' },
          messages,
        }),
        // Hard timeout so one stalled request can never freeze the serial queue.
        signal: AbortSignal.timeout(25000),
      });
    } catch (e) {
      const reason = e.name === 'TimeoutError' ? 'request timed out' : e.message;
      if (attempt < retries) { await sleep(1000 * (attempt + 1)); continue; }
      throw new Error(`network error: ${reason}`);
    }

    if (res.status === 429 && attempt < retries) {
      // Cap the wait — never sleep off a huge retry-after and freeze the queue.
      // If the limit is truly exhausted, we exhaust retries and throw, so the
      // caller falls back to the rule-based parser and keeps moving.
      const ra = Number(res.headers.get('retry-after'));
      const wait = Math.min(ra ? ra * 1000 : 2000 * (attempt + 1), 8000);
      await sleep(wait);
      continue;
    }
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`${res.status} ${res.statusText} ${detail.slice(0, 200)}`);
    }
    const data = await res.json();
    return data.choices?.[0]?.message?.content ?? '';
  }
}

/** Classify + extract. Returns a drive object (camelCase) or null. Throws on API failure. */
export async function classifyAndExtract(text) {
  const today = new Date().toISOString().slice(0, 10);
  const content = await callChat([
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: `TODAY is ${today}.\n\nMessage:\n"""\n${text}\n"""` },
  ]);

  const obj = parseJson(content);
  if (!obj || obj.is_drive !== true) return null;

  const deadlineTs = isoToTs(obj.deadline_iso);
  return {
    company: clean(obj.company),
    role: clean(obj.role),
    stipend: clean(obj.stipend),
    ctc: clean(obj.ctc),
    location: clean(obj.location),
    workMode: normalizeMode(obj.work_mode),
    deadline: clean(obj.deadline_text) || (obj.deadline_iso ? fmtIso(obj.deadline_iso) : null),
    deadlineTs,
    eligibility: clean(obj.eligibility),
    cgpa: clean(obj.cgpa),
    batch: clean(obj.batch),
    applyLink: clean(obj.apply_link),
    rawExcerpt: text.slice(0, 1500),
  };
}

// ---- helpers -----------------------------------------------------------

function parseJson(s) {
  if (!s) return null;
  try { return JSON.parse(s); } catch {}
  // Strip ```json fences or grab the first {...} block as a fallback.
  const m = s.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch {} }
  return null;
}

function isoToTs(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const t = Date.parse(`${iso}T23:59:59`);
  return Number.isNaN(t) ? null : t;
}

function fmtIso(iso) {
  const t = isoToTs(iso);
  if (!t) return iso;
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function normalizeMode(m) {
  if (!m) return null;
  const s = String(m).toLowerCase();
  if (s.startsWith('remote')) return 'Remote';
  if (s.startsWith('hybrid')) return 'Hybrid';
  if (s.startsWith('on')) return 'Onsite';
  return null;
}

function clean(v) {
  if (v == null) return null;
  const s = String(v).trim();
  return s && s.toLowerCase() !== 'null' && s.toLowerCase() !== 'n/a' ? s : null;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
