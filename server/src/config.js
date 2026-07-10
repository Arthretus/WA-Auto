import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// server/ root (one level up from src/)
export const SERVER_ROOT = path.resolve(__dirname, '..');

// Everything runtime-generated (DB + WhatsApp session) lives here and is gitignored.
export const DATA_DIR = path.join(SERVER_ROOT, 'data');

export const config = {
  port: Number(process.env.PORT) || 3001,
  // Optional hard filter on group name. Empty => choose group from the UI.
  groupName: (process.env.GROUP_NAME || '').trim(),
  backfillLimit: Number(process.env.BACKFILL_LIMIT) || 200,
  dbPath: path.join(DATA_DIR, 'waauto.db'),
  authPath: path.join(DATA_DIR, 'wwebjs_auth'),
};
