import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// server/ root (one level up from src/)
export const SERVER_ROOT = path.resolve(__dirname, '..');

// Everything runtime-generated (DB + WhatsApp session) lives here and is gitignored.
export const DATA_DIR = path.join(SERVER_ROOT, 'data');

const apiKey = (process.env.LLM_API_KEY || process.env.GROQ_API_KEY || '').trim();

export const config = {
  port: Number(process.env.PORT) || 3001,
  // Optional hard filter on group name. Empty => choose group from the UI.
  groupName: (process.env.GROUP_NAME || '').trim(),
  backfillLimit: Number(process.env.BACKFILL_LIMIT) || 200,
  dbPath: path.join(DATA_DIR, 'waauto.db'),
  authPath: path.join(DATA_DIR, 'wwebjs_auth'),

  // LLM extraction (OpenAI-compatible). Defaults target Groq's free API.
  // Point LLM_BASE_URL at http://localhost:11434/v1 to use a local Ollama model.
  llm: {
    // On when a key is set (cloud), or when explicitly enabled (e.g. local Ollama).
    enabled: Boolean(apiKey) || process.env.LLM_ENABLED === 'true',
    baseUrl: (process.env.LLM_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/$/, ''),
    model: process.env.LLM_MODEL || 'llama-3.3-70b-versatile',
    apiKey,
    provider: process.env.LLM_PROVIDER || (process.env.LLM_BASE_URL?.includes('localhost') ? 'ollama' : 'groq'),
  },
};
