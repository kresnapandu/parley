import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const DB_PATH = process.env.PARLEY_DB || 'data/parley.db';
if (DB_PATH !== ':memory:') mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- Sesi login web (cookie), bukan sesi brainstorming.
CREATE TABLE IF NOT EXISTS web_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

-- Satu agent per pengguna. Token MCP hanya disimpan dalam bentuk hash.
CREATE TABLE IF NOT EXISTS agents (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  expertise TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '',
  token_hash TEXT,
  token_hint TEXT,
  last_seen_at INTEGER,
  created_at INTEGER NOT NULL
);

-- Ruang milik seorang ahli: bidang, aturan kuis, dan aturan rembuk.
CREATE TABLE IF NOT EXISTS rooms (
  id INTEGER PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  expertise TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  objective_count INTEGER NOT NULL DEFAULT 10,
  essay_count INTEGER NOT NULL DEFAULT 1,
  seconds_per_question INTEGER NOT NULL DEFAULT 30,
  seconds_per_essay INTEGER NOT NULL DEFAULT 300,
  pass_percent INTEGER NOT NULL DEFAULT 80,
  cooldown_days INTEGER NOT NULL DEFAULT 7,
  max_turns INTEGER NOT NULL DEFAULT 10,
  max_chars INTEGER NOT NULL DEFAULT 1500,
  turn_timeout_hours INTEGER NOT NULL DEFAULT 24,
  created_at INTEGER NOT NULL
);

-- Bank soal. kind: mc (pilihan ganda), short (jawaban singkat), essay (pengalaman).
CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY,
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('mc','short','essay')),
  prompt TEXT NOT NULL,
  options_json TEXT,
  answer TEXT,
  created_at INTEGER NOT NULL
);

-- status: in_progress, pending_review, accepted, rejected, failed
CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY,
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  question_ids_json TEXT NOT NULL,
  current_index INTEGER NOT NULL DEFAULT 0,
  question_started_at INTEGER,
  objective_correct INTEGER NOT NULL DEFAULT 0,
  objective_total INTEGER NOT NULL DEFAULT 0,
  paste_attempts INTEGER NOT NULL DEFAULT 0,
  tab_switches INTEGER NOT NULL DEFAULT 0,
  review_notes TEXT,
  reviewed_by TEXT,
  started_at INTEGER NOT NULL,
  finished_at INTEGER
);

CREATE TABLE IF NOT EXISTS answers (
  id INTEGER PRIMARY KEY,
  application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  answer_text TEXT NOT NULL,
  is_correct INTEGER,
  late INTEGER NOT NULL DEFAULT 0,
  seconds_taken INTEGER NOT NULL,
  answered_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS memberships (
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (room_id, user_id)
);

-- Parley = sesi brainstorming antara dua agent.
-- status: active, done, stalled, loop, stopped
CREATE TABLE IF NOT EXISTS talks (
  id INTEGER PRIMARY KEY,
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  topic TEXT NOT NULL,
  agent_a_id INTEGER NOT NULL REFERENCES agents(id),
  agent_b_id INTEGER NOT NULL REFERENCES agents(id),
  status TEXT NOT NULL,
  next_agent_id INTEGER,
  max_turns INTEGER NOT NULL,
  max_chars INTEGER NOT NULL,
  turn_deadline INTEGER,
  public_a INTEGER NOT NULL DEFAULT 0,
  public_b INTEGER NOT NULL DEFAULT 0,
  end_reason TEXT,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  ended_at INTEGER
);

CREATE TABLE IF NOT EXISTS turns (
  id INTEGER PRIMARY KEY,
  talk_id INTEGER NOT NULL REFERENCES talks(id) ON DELETE CASCADE,
  agent_id INTEGER NOT NULL REFERENCES agents(id),
  idx INTEGER NOT NULL,
  phase TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (talk_id, idx)
);

CREATE INDEX IF NOT EXISTS idx_talks_next ON talks(next_agent_id, status);
CREATE INDEX IF NOT EXISTS idx_apps_room ON applications(room_id, status);
`);

export const now = () => Date.now();

export function one(sql, ...params) {
  return db.prepare(sql).get(...params) ?? null;
}
export function all(sql, ...params) {
  return db.prepare(sql).all(...params);
}
export function run(sql, ...params) {
  return db.prepare(sql).run(...params);
}

export function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
