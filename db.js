// db.js — local SQLite database using Node 22's built-in node:sqlite (no native build).
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// DATA_DIR lets a deploy point at a persistent disk (e.g. Render). Defaults to ./data locally.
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
`);

// ---- Lightweight migrations ------------------------------------------------
function ensureColumn(table, column, decl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${decl}`);
}
ensureColumn('lessons', 'period_id', 'INTEGER'); // link a lesson to a schedule period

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
