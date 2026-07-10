import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR, config } from './config.js';

fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(config.dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS messages (
    id         TEXT PRIMARY KEY,
    chat_id    TEXT,
    chat_name  TEXT,
    author     TEXT,
    timestamp  INTEGER,
    body       TEXT,
    created_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS drives (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    message_id   TEXT UNIQUE,
    company      TEXT,
    role         TEXT,
    stipend      TEXT,
    ctc          TEXT,
    location     TEXT,
    work_mode    TEXT,
    deadline     TEXT,
    deadline_ts  INTEGER,
    eligibility  TEXT,
    cgpa         TEXT,
    batch        TEXT,
    apply_link   TEXT,
    raw_excerpt  TEXT,
    author       TEXT,
    posted_at    INTEGER,
    dismissed    INTEGER DEFAULT 0,
    edited       INTEGER DEFAULT 0,
    created_at   INTEGER,
    updated_at   INTEGER,
    FOREIGN KEY (message_id) REFERENCES messages(id)
  );

  CREATE TABLE IF NOT EXISTS config (
    key   TEXT PRIMARY KEY,
    value TEXT
  );
`);

// Lightweight migrations for columns added after the initial schema.
{
  const msgCols = db.prepare(`PRAGMA table_info(messages)`).all().map((c) => c.name);
  if (!msgCols.includes('processed')) {
    // Track which messages have already been run through the parser/LLM so
    // reconnecting doesn't re-classify (and re-bill) everything.
    db.exec(`ALTER TABLE messages ADD COLUMN processed INTEGER DEFAULT 0`);
  }

  const driveCols = db.prepare(`PRAGMA table_info(drives)`).all().map((c) => c.name);
  if (!driveCols.includes('applied')) {
    // Whether the user has marked this drive as applied.
    db.exec(`ALTER TABLE drives ADD COLUMN applied INTEGER DEFAULT 0`);
  }
}

// ---- messages ----------------------------------------------------------

const upsertMessageStmt = db.prepare(`
  INSERT INTO messages (id, chat_id, chat_name, author, timestamp, body, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET body = excluded.body, chat_name = excluded.chat_name
`);

export function upsertMessage(m) {
  upsertMessageStmt.run(
    m.id,
    m.chatId ?? null,
    m.chatName ?? null,
    m.author ?? null,
    m.timestamp ?? null,
    m.body ?? '',
    Date.now()
  );
}

export function getAllMessages() {
  return db.prepare(`SELECT * FROM messages ORDER BY timestamp ASC`).all();
}

export function isProcessed(id) {
  const r = db.prepare(`SELECT processed FROM messages WHERE id = ?`).get(id);
  return !!(r && r.processed);
}

export function markProcessed(id) {
  db.prepare(`UPDATE messages SET processed = 1 WHERE id = ?`).run(id);
}

export function resetProcessed() {
  db.prepare(`UPDATE messages SET processed = 0`).run();
}

// ---- drives ------------------------------------------------------------

const DRIVE_FIELDS = [
  'company', 'role', 'stipend', 'ctc', 'location', 'work_mode',
  'deadline', 'deadline_ts', 'eligibility', 'cgpa', 'batch',
  'apply_link', 'raw_excerpt', 'author', 'posted_at',
];

const insertDriveStmt = db.prepare(`
  INSERT INTO drives (
    message_id, company, role, stipend, ctc, location, work_mode,
    deadline, deadline_ts, eligibility, cgpa, batch, apply_link,
    raw_excerpt, author, posted_at, created_at, updated_at
  ) VALUES (
    @message_id, @company, @role, @stipend, @ctc, @location, @work_mode,
    @deadline, @deadline_ts, @eligibility, @cgpa, @batch, @apply_link,
    @raw_excerpt, @author, @posted_at, @now, @now
  )
  ON CONFLICT(message_id) DO NOTHING
`);

export function insertDrive(d) {
  const row = { message_id: d.messageId, now: Date.now() };
  for (const f of DRIVE_FIELDS) row[f] = d[toCamel(f)] ?? null;
  return insertDriveStmt.run(row);
}

export function deleteDriveByMessage(messageId) {
  db.prepare(`DELETE FROM drives WHERE message_id = ? AND edited = 0`).run(messageId);
}

export function getDrives({ search, mode, sort, includeDismissed } = {}) {
  const where = [];
  const params = {};
  if (!includeDismissed) where.push('dismissed = 0');
  if (search) {
    where.push('(company LIKE @q OR role LIKE @q OR location LIKE @q OR raw_excerpt LIKE @q)');
    params.q = `%${search}%`;
  }
  if (mode) {
    where.push('work_mode = @mode');
    params.mode = mode;
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  let orderSql = 'ORDER BY posted_at DESC';
  if (sort === 'deadline') {
    // Soonest real deadline first; unknowns sink to the bottom.
    orderSql = 'ORDER BY (deadline_ts IS NULL) ASC, deadline_ts ASC';
  } else if (sort === 'company') {
    orderSql = 'ORDER BY company COLLATE NOCASE ASC';
  }

  return db.prepare(`SELECT * FROM drives ${whereSql} ${orderSql}`).all(params);
}

export function getDrive(id) {
  return db.prepare(`SELECT * FROM drives WHERE id = ?`).get(id);
}

export function updateDrive(id, fields) {
  const allowed = [...DRIVE_FIELDS, 'dismissed'];
  const sets = [];
  const params = { id, now: Date.now() };
  for (const [k, v] of Object.entries(fields)) {
    const col = toSnake(k);
    if (!allowed.includes(col)) continue;
    sets.push(`${col} = @${col}`);
    params[col] = v;
  }
  if (!sets.length) return getDrive(id);
  sets.push('edited = 1', 'updated_at = @now');
  db.prepare(`UPDATE drives SET ${sets.join(', ')} WHERE id = @id`).run(params);
  return getDrive(id);
}

export function driveExistsForMessage(messageId) {
  return !!db.prepare(`SELECT 1 FROM drives WHERE message_id = ?`).get(messageId);
}

// Mark a drive applied/unapplied. Kept separate from updateDrive so it does NOT
// set the "edited" flag — marking applied shouldn't shield the parsed fields
// from a future re-scan.
export function setApplied(id, applied) {
  db.prepare(`UPDATE drives SET applied = ?, updated_at = ? WHERE id = ?`)
    .run(applied ? 1 : 0, Date.now(), id);
  return getDrive(id);
}

export function counts() {
  const total = db.prepare(`SELECT COUNT(*) c FROM drives WHERE dismissed = 0`).get().c;
  const messages = db.prepare(`SELECT COUNT(*) c FROM messages`).get().c;
  const upcoming = db.prepare(
    `SELECT COUNT(*) c FROM drives WHERE dismissed = 0 AND deadline_ts IS NOT NULL AND deadline_ts >= ?`
  ).get(Date.now()).c;
  const applied = db.prepare(`SELECT COUNT(*) c FROM drives WHERE dismissed = 0 AND applied = 1`).get().c;
  return { drives: total, messages, upcoming, applied };
}

// ---- config ------------------------------------------------------------

export function setConfig(key, value) {
  db.prepare(
    `INSERT INTO config (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, value == null ? null : String(value));
}

export function getConfig(key) {
  const row = db.prepare(`SELECT value FROM config WHERE key = ?`).get(key);
  return row ? row.value : null;
}

// ---- helpers -----------------------------------------------------------

function toCamel(s) {
  return s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
}
function toSnake(s) {
  return s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

export default db;
