// db.js — local SQLite database using Node 22's built-in node:sqlite (no native build).
// Requires Node >= 22.13 (node:sqlite unflagged). See README.
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// DATA_DIR lets a deploy point at a persistent disk (e.g. Render) or the
// Electron userData folder. Defaults to ./data locally.
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const DB_PATH = path.join(DATA_DIR, 'teacherhub.db');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

// ---- Schema ----------------------------------------------------------------
db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS courses (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  name             TEXT NOT NULL,
  color            TEXT DEFAULT '#0E7C7B',
  google_course_id TEXT,
  position         INTEGER DEFAULT 0,
  created_at       TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS units (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id  INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  position   INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS classes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  course_id     INTEGER REFERENCES courses(id) ON DELETE SET NULL,
  room          TEXT,
  schedule_type TEXT DEFAULT 'traditional',
  day_label     TEXT,
  period        TEXT,
  start_time    TEXT,
  end_time      TEXT,
  position      INTEGER DEFAULT 0,
  created_at    TEXT DEFAULT (datetime('now'))
);

-- Schedule grid: rows are periods, columns are days, content lives in cells.
CREATE TABLE IF NOT EXISTS periods (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  label      TEXT NOT NULL,
  start_time TEXT,
  end_time   TEXT,
  row_type   TEXT DEFAULT 'period',   -- period | break
  color      TEXT,                     -- optional row tint
  position   INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS cells (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  period_id  INTEGER NOT NULL REFERENCES periods(id) ON DELETE CASCADE,
  day        TEXT NOT NULL,            -- column key: 'mon'..'fri' or custom
  title      TEXT,
  note       TEXT,
  color      TEXT,
  course_id  INTEGER REFERENCES courses(id) ON DELETE SET NULL,
  col_span   INTEGER DEFAULT 1,
  row_span   INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(period_id, day)
);

-- Per-week schedule overrides. The base grid in "cells" stays the template;
-- a row here changes (or clears) one cell for one specific week only.
-- week = ISO date of that week's Monday.
CREATE TABLE IF NOT EXISTS cell_overrides (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  week       TEXT NOT NULL,
  period_id  INTEGER NOT NULL REFERENCES periods(id) ON DELETE CASCADE,
  day        TEXT NOT NULL,
  title      TEXT,
  note       TEXT,
  color      TEXT,
  course_id  INTEGER REFERENCES courses(id) ON DELETE SET NULL,
  col_span   INTEGER DEFAULT 1,
  row_span   INTEGER DEFAULT 1,
  cleared    INTEGER DEFAULT 0,        -- 1 = "this cell is empty this week"
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(week, period_id, day)
);

CREATE TABLE IF NOT EXISTS lessons (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id         INTEGER REFERENCES courses(id) ON DELETE SET NULL,
  unit_id           INTEGER REFERENCES units(id) ON DELETE SET NULL,
  class_id          INTEGER REFERENCES classes(id) ON DELETE SET NULL,
  date              TEXT,
  title             TEXT NOT NULL DEFAULT 'Untitled lesson',
  objectives        TEXT,
  essential_question TEXT,
  standards         TEXT,
  materials         TEXT,
  bell_ringer       TEXT,
  instruction       TEXT,
  guided_practice   TEXT,
  independent_work  TEXT,
  assessment        TEXT,
  homework          TEXT,
  reflection        TEXT,
  status            TEXT DEFAULT 'planned',
  is_substitute     INTEGER DEFAULT 0,
  position          INTEGER DEFAULT 0,
  created_at        TEXT DEFAULT (datetime('now')),
  updated_at        TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  title      TEXT NOT NULL,
  type       TEXT DEFAULT 'reminder',
  calendar   TEXT DEFAULT 'personal',
  date       TEXT,
  start_time TEXT,
  end_time   TEXT,
  notes      TEXT,
  course_id  INTEGER REFERENCES courses(id) ON DELETE SET NULL,
  google_id  TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tasks (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  title      TEXT NOT NULL,
  done       INTEGER DEFAULT 0,
  due_date   TEXT,
  position   INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS students (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  email      TEXT,
  google_id  TEXT,
  course_id  INTEGER REFERENCES courses(id) ON DELETE CASCADE,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS google_tokens (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  tokens     TEXT,
  updated_at TEXT DEFAULT (datetime('now'))
);

-- Short-lived stash of deleted rows so deletes can be undone from the UI.
CREATE TABLE IF NOT EXISTS undo_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  label      TEXT,
  payload    TEXT NOT NULL,            -- JSON: { rows: [...], relinks: [...] }
  created_at TEXT DEFAULT (datetime('now'))
);

-- ===== CURRICULUM PLANNER TABLES =====
CREATE TABLE IF NOT EXISTS curriculums (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id    INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  description  TEXT,
  weeks_total  INTEGER DEFAULT 9,
  created_at   TEXT DEFAULT (datetime('now')),
  updated_at   TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS curriculum_topics (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  curriculum_id INTEGER NOT NULL REFERENCES curriculums(id) ON DELETE CASCADE,
  title         TEXT NOT NULL,
  description   TEXT,
  position      INTEGER DEFAULT 0,
  start_week    INTEGER,
  end_week      INTEGER,
  created_at    TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS curriculum_subtopics (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  topic_id   INTEGER NOT NULL REFERENCES curriculum_topics(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  position   INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS curriculum_activities (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  curriculum_id INTEGER NOT NULL REFERENCES curriculums(id) ON DELETE CASCADE,
  topic_id      INTEGER REFERENCES curriculum_topics(id) ON DELETE SET NULL,
  subtopic_id   INTEGER REFERENCES curriculum_subtopics(id) ON DELETE SET NULL,
  lesson_id     INTEGER REFERENCES lessons(id) ON DELETE SET NULL,
  title         TEXT NOT NULL,
  description   TEXT,
  position      INTEGER DEFAULT 0,
  due_week      INTEGER,
  status        TEXT DEFAULT 'planned',
  date_taught   TEXT,
  memo          TEXT,
  created_at    TEXT DEFAULT (datetime('now')),
  updated_at    TEXT DEFAULT (datetime('now'))
);

-- Week planner topics. A topic is a free-text "what I'm teaching" note pinned
-- to one cell (week + day + period). It can optionally link to a lesson plan
-- and/or a curriculum activity. week = ISO date of that week's Monday.
CREATE TABLE IF NOT EXISTS week_topics (
  id                     INTEGER PRIMARY KEY AUTOINCREMENT,
  week                   TEXT NOT NULL,
  day                    TEXT NOT NULL,          -- column key: 'mon'..'fri' or custom
  period_id              INTEGER NOT NULL REFERENCES periods(id) ON DELETE CASCADE,
  title                  TEXT NOT NULL,
  notes                  TEXT,
  color                  TEXT,
  course_id              INTEGER REFERENCES courses(id) ON DELETE SET NULL,
  lesson_id              INTEGER REFERENCES lessons(id) ON DELETE SET NULL,
  curriculum_activity_id INTEGER REFERENCES curriculum_activities(id) ON DELETE SET NULL,
  status                 TEXT DEFAULT 'planned', -- planned | done
  position               INTEGER DEFAULT 0,
  created_at             TEXT DEFAULT (datetime('now')),
  updated_at             TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_lessons_date    ON lessons(date);
CREATE INDEX IF NOT EXISTS idx_lessons_course  ON lessons(course_id);
CREATE INDEX IF NOT EXISTS idx_events_date     ON events(date);
CREATE INDEX IF NOT EXISTS idx_events_google   ON events(google_id);
CREATE INDEX IF NOT EXISTS idx_cells_period    ON cells(period_id);
CREATE INDEX IF NOT EXISTS idx_overrides_week  ON cell_overrides(week);
CREATE INDEX IF NOT EXISTS idx_students_course ON students(course_id);
CREATE INDEX IF NOT EXISTS idx_week_topics_week ON week_topics(week);
`);

// ---- Lightweight migrations ------------------------------------------------
function ensureColumn(table, column, decl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${decl}`);
}
ensureColumn('lessons', 'period_id', 'INTEGER'); // link a lesson to a schedule period
ensureColumn('lessons', 'links', 'TEXT');        // JSON array of {label, url}
ensureColumn('curriculums', 'start_date', 'TEXT'); // Monday of week 1 (ISO); "This Week" counts from here
// Backfill: curriculums created before start_date existed count from their creation date.
db.exec(`UPDATE curriculums SET start_date = date(created_at) WHERE start_date IS NULL`);

// ---- Full-text search over lessons (SQLite FTS5, built into node:sqlite) ----
export let ftsAvailable = false;
try {
  db.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS lessons_fts USING fts5(
      title, objectives, essential_question, standards, materials, bell_ringer,
      instruction, guided_practice, independent_work, assessment, homework, reflection,
      content='lessons', content_rowid='id'
    );
    CREATE TRIGGER IF NOT EXISTS lessons_fts_ai AFTER INSERT ON lessons BEGIN
      INSERT INTO lessons_fts(rowid, title, objectives, essential_question, standards, materials,
        bell_ringer, instruction, guided_practice, independent_work, assessment, homework, reflection)
      VALUES (new.id, new.title, new.objectives, new.essential_question, new.standards, new.materials,
        new.bell_ringer, new.instruction, new.guided_practice, new.independent_work, new.assessment,
        new.homework, new.reflection);
    END;
    CREATE TRIGGER IF NOT EXISTS lessons_fts_ad AFTER DELETE ON lessons BEGIN
      INSERT INTO lessons_fts(lessons_fts, rowid, title) VALUES ('delete', old.id, old.title);
    END;
    CREATE TRIGGER IF NOT EXISTS lessons_fts_au AFTER UPDATE ON lessons BEGIN
      INSERT INTO lessons_fts(lessons_fts, rowid, title) VALUES ('delete', old.id, old.title);
      INSERT INTO lessons_fts(rowid, title, objectives, essential_question, standards, materials,
        bell_ringer, instruction, guided_practice, independent_work, assessment, homework, reflection)
      VALUES (new.id, new.title, new.objectives, new.essential_question, new.standards, new.materials,
        new.bell_ringer, new.instruction, new.guided_practice, new.independent_work, new.assessment,
        new.homework, new.reflection);
    END;
  `);
  // One-time backfill for databases created before FTS existed.
  const n = db.prepare(`SELECT count(*) n FROM lessons_fts`).get().n;
  const total = db.prepare(`SELECT count(*) n FROM lessons`).get().n;
  if (total > 0 && n === 0) db.exec(`INSERT INTO lessons_fts(lessons_fts) VALUES ('rebuild')`);
  ftsAvailable = true;
} catch (e) {
  // FTS5 missing from this SQLite build — search falls back to LIKE.
  console.warn('lessons_fts unavailable, search will use LIKE:', e.message);
}

// ---- Helpers ---------------------------------------------------------------
export function all(sql, params = []) { return db.prepare(sql).all(...params); }
export function get(sql, params = []) { return db.prepare(sql).get(...params); }
export function run(sql, params = []) { return db.prepare(sql).run(...params); }

export function getSetting(key, fallback = null) {
  const row = get('SELECT value FROM settings WHERE key = ?', [key]);
  return row ? row.value : fallback;
}
export function setSetting(key, value) {
  run(`INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [key, String(value)]);
}

// Stable secret for signing session cookies. Prefers SESSION_SECRET from the
// environment; otherwise generates one random value on first run and persists
// it, so local sessions survive restarts without deriving from the password.
export function getSessionSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  let s = getSetting('session_secret');
  if (!s) { s = crypto.randomBytes(32).toString('hex'); setSetting('session_secret', s); }
  return s;
}

// ---- Undo support ------------------------------------------------------------
// Stash rows (and any foreign keys that will be nulled) before a delete;
// returns an undo id the client can POST back to restore everything.
export function stashUndo(label, payload) {
  const r = run('INSERT INTO undo_log (label, payload) VALUES (?, ?)', [label, JSON.stringify(payload)]);
  return r.lastInsertRowid;
}
export function popUndo(id) {
  const row = get('SELECT * FROM undo_log WHERE id = ?', [id]);
  if (!row) return null;
  run('DELETE FROM undo_log WHERE id = ?', [id]);
  return JSON.parse(row.payload);
}
// Keep the log tidy — anything older than a day is no longer undoable anyway.
run(`DELETE FROM undo_log WHERE created_at < datetime('now', '-1 day')`);

export const DEFAULT_COLUMNS = [
  { key: 'mon', label: 'Monday' }, { key: 'tue', label: 'Tuesday' },
  { key: 'wed', label: 'Wednesday' }, { key: 'thu', label: 'Thursday' },
  { key: 'fri', label: 'Friday' },
];

const DEFAULT_PERIODS = [
  ['Homeroom',   '08:10', '08:20', 'period', '#CDEBD3'],
  ['1st Period', '08:20', '09:09', 'period', null],
  ['2nd Period', '09:11', '09:41', 'period', null],
  ['3rd Period', '09:42', '10:22', 'period', null],
  ['4th Period', '10:22', '11:03', 'period', null],
  ['5th Period', '11:04', '11:44', 'period', null],
  ['Lunch',      '11:45', '12:15', 'break',  '#D8D8D8'],
  ['6th Period', '12:16', '12:56', 'period', null],
  ['7th Period', '12:57', '13:37', 'period', null],
  ['8th Period', '13:38', '14:18', 'period', null],
  ['9th Period', '14:19', '14:55', 'period', null],
];

// Create the default period rows once if the grid is empty (also covers upgrades).
function ensureDefaultPeriods() {
  if (!getSetting('schedule_columns')) setSetting('schedule_columns', JSON.stringify(DEFAULT_COLUMNS));
  if (get('SELECT COUNT(*) n FROM periods').n > 0) return;
  let pos = 0;
  for (const [label, s, e, type, color] of DEFAULT_PERIODS) {
    run('INSERT INTO periods (label, start_time, end_time, row_type, color, position) VALUES (?, ?, ?, ?, ?, ?)',
      [label, s, e, type, color, pos++]);
  }
}

// ---- First-run seed (fresh database only) ----------------------------------
function seed() {
  if (getSetting('seeded')) return;
  const today = new Date().toISOString().slice(0, 10);

  const tech = run(`INSERT INTO courses (name, color, position) VALUES (?, ?, 0)`, ['Technology 6', '#0E7C7B']).lastInsertRowid;
  const eng = run(`INSERT INTO courses (name, color, position) VALUES (?, ?, 1)`, ['Engineering', '#B5572C']).lastInsertRowid;

  const u1 = run(`INSERT INTO units (course_id, name, position) VALUES (?, 'Digital Citizenship', 0)`, [tech]).lastInsertRowid;
  run(`INSERT INTO units (course_id, name, position) VALUES (?, 'Google Workspace', 1)`, [tech]);
  run(`INSERT INTO units (course_id, name, position) VALUES (?, 'AI Literacy', 2)`, [tech]);
  run(`INSERT INTO units (course_id, name, position) VALUES (?, 'Arduino Basics', 0)`, [eng]);

  // Example schedule cells matching the uploaded layout.
  const pid = {};
  for (const p of all('SELECT id, label FROM periods')) pid[p.label] = p.id;
  const cell = (label, day, title, note, color, span = {}) => {
    if (!pid[label]) return;
    run(`INSERT INTO cells (period_id, day, title, note, color, col_span, row_span)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(period_id, day) DO UPDATE SET title=excluded.title, note=excluded.note, color=excluded.color`,
      [pid[label], day, title, note || null, color || null, span.col || 1, span.row || 1]);
  };
  cell('Homeroom', 'mon', 'Prep');
  cell('1st Period', 'wed', 'Staff vs Students Basketball game', null, '#F5A623', { row: 4 });
  cell('3rd Period', 'mon', '7th Makerspace', 'Popsicle stick Bridge Challenge');
  cell('3rd Period', 'tue', 'Step 1', '10 sticks');
  cell('4th Period', 'mon', 'IT Helpdesk', null, '#FCE9C8');
  for (const d of ['mon', 'tue', 'wed', 'thu', 'fri']) cell('5th Period', d, '3D Printing', null, '#CFE0F3');
  cell('Lunch', 'mon', 'Lunch', null, '#D8D8D8', { col: 5 });
  cell('6th Period', 'mon', 'Tech Interns', 'setup tablets', '#BFE8C8');
  cell('6th Period', 'tue', 'Tech Interns', null, '#BFE8C8');
  cell('6th Period', 'wed', 'Tech Interns', 'How to install Linux', '#BFE8C8');
  cell('6th Period', 'thu', 'Tech Interns', 'How to install Linux', '#BFE8C8');
  cell('6th Period', 'fri', 'Tech Interns', 'Install Linux on test laptops', '#BFE8C8');
  cell('7th Period', 'mon', 'Prep');
  cell('7th Period', 'tue', '06 Grade Computers', 'Multi color design', '#7DE0E6');
  cell('7th Period', 'wed', 'Prep');
  cell('7th Period', 'thu', '06 Grade Computers', null, '#7DE0E6');
  cell('7th Period', 'fri', '06 Grade Computers', null, '#7DE0E6');
  cell('8th Period', 'mon', 'Study Hall 8th Gr.');
  cell('8th Period', 'tue', 'Prep');
  cell('8th Period', 'wed', 'Study Hall 8th Gr.');
  cell('8th Period', 'thu', 'Prep');
  cell('9th Period', 'mon', 'Study Hall');
  cell('9th Period', 'tue', 'Parent Pickup');
  cell('9th Period', 'thu', 'Parent Pickup');
  cell('9th Period', 'fri', 'Study Hall');

  const p3 = pid['3rd Period'] || null;
  run(`INSERT INTO lessons (course_id, unit_id, period_id, date, title, objectives, essential_question, bell_ringer, instruction, status)
       VALUES (?, ?, ?, ?, 'Intro to Digital Footprints',
       'Students will explain what a digital footprint is and identify examples.',
       'How do our online actions follow us over time?',
       'List three things you did online yesterday.',
       'Mini-lesson on digital footprints, then small-group sorting activity.',
       'planned')`, [tech, u1, p3, today]);

  run(`INSERT INTO tasks (title, due_date, position) VALUES ('Grade Unit 3 quizzes', ?, 0)`, [today]);
  run(`INSERT INTO tasks (title, position) VALUES ('Email parents about field trip', 1)`, []);
  run(`INSERT INTO events (title, type, calendar, date, notes) VALUES ('Faculty meeting', 'meeting', 'school', ?, 'Library, 3:15pm')`, [today]);

  setSetting('seeded', '1');
}

ensureDefaultPeriods();
seed();
