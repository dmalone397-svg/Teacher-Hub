// routes/api.js — core REST API for TeacherHub.
import { Router } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { db, all, get, run, getSetting, setSetting, DEFAULT_COLUMNS, ftsAvailable, stashUndo, popUndo } from '../db.js';

const r = Router();

// Small helper: build an UPDATE from a whitelist of allowed columns.
function buildUpdate(table, id, body, columns) {
  const sets = [];
  const vals = [];
  for (const col of columns) {
    if (Object.prototype.hasOwnProperty.call(body, col)) {
      sets.push(`${col} = ?`);
      vals.push(body[col]);
    }
  }
  if (!sets.length) return get(`SELECT * FROM ${table} WHERE id = ?`, [id]);
  vals.push(id);
  run(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`, vals);
  return get(`SELECT * FROM ${table} WHERE id = ?`, [id]);
}

// Normalize any ISO date to the Monday of its week (used by weekly overrides).
function mondayOf(iso) {
  const d = new Date(iso + 'T00:00:00');
  if (isNaN(d)) return null;
  const day = d.getDay();
  d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day));
  return d.toISOString().slice(0, 10);
}

// ---- Undo -------------------------------------------------------------------
// Deletes stash the removed rows; POSTing the undo id puts everything back,
// including foreign keys that ON DELETE SET NULL wiped on dependent rows.
r.post('/undo/:id', (req, res) => {
  const payload = popUndo(Number(req.params.id));
  if (!payload) return res.status(404).json({ error: 'Nothing to undo (expired?)' });
  db.exec('BEGIN');
  try {
    for (const group of (payload.rows || [])) {
      for (const row of group.rows) {
        const cols = Object.keys(row);
        run(`INSERT OR IGNORE INTO ${group.table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`,
          cols.map(c => row[c]));
      }
    }
    for (const rl of (payload.relinks || [])) {
      const sets = Object.keys(rl.cols).map(c => `${c} = ?`).join(', ');
      run(`UPDATE ${rl.table} SET ${sets} WHERE id = ?`, [...Object.values(rl.cols), rl.id]);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: 'Undo failed: ' + e.message });
  }
  res.json({ ok: true, label: payload.label });
});

// ---- Backup & export ---------------------------------------------------------
// Streams a consistent snapshot of the database (WAL-safe via VACUUM INTO).
r.get('/backup', (req, res) => {
  const stamp = new Date().toISOString().slice(0, 10);
  const tmp = path.join(os.tmpdir(), `teacherhub-backup-${Date.now()}.db`);
  try {
    db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    res.download(tmp, `teacherhub-backup-${stamp}.db`, () => fs.unlink(tmp, () => {}));
  } catch (e) {
    fs.unlink(tmp, () => {});
    res.status(500).json({ error: 'Backup failed: ' + e.message });
  }
});

// Everything as one JSON file — handy for eyeballing or migrating.
r.get('/export.json', (req, res) => {
  const tables = ['settings', 'courses', 'units', 'classes', 'periods', 'cells',
    'cell_overrides', 'lessons', 'events', 'tasks', 'students'];
  const out = { exported_at: new Date().toISOString(), version: 2 };
  for (const t of tables) out[t] = all(`SELECT * FROM ${t}`);
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Disposition', `attachment; filename="teacherhub-export-${stamp}.json"`);
  res.json(out);
});

// ---- Courses ---------------------------------------------------------------
r.get('/courses', (req, res) => {
  const courses = all('SELECT * FROM courses ORDER BY position, id');
  for (const c of courses) {
    c.units = all('SELECT * FROM units WHERE course_id = ? ORDER BY position, id', [c.id]);
    const total = get('SELECT COUNT(*) n FROM lessons WHERE course_id = ?', [c.id]).n;
    const done = get(`SELECT COUNT(*) n FROM lessons WHERE course_id = ? AND status = 'completed'`, [c.id]).n;
    c.progress = total ? Math.round((done / total) * 100) : 0;
    c.lessonCount = total;
  }
  res.json(courses);
});
r.post('/courses', (req, res) => {
  const { name, color = '#0E7C7B' } = req.body;
  const pos = (get('SELECT MAX(position) m FROM courses').m ?? 0) + 1;
  const id = run('INSERT INTO courses (name, color, position) VALUES (?, ?, ?)', [name, color, pos]).lastInsertRowid;
  res.json(get('SELECT * FROM courses WHERE id = ?', [id]));
});
r.put('/courses/:id', (req, res) => {
  res.json(buildUpdate('courses', req.params.id, req.body, ['name', 'color', 'position']));
});
r.delete('/courses/:id', (req, res) => {
  const id = req.params.id;
  const course = get('SELECT * FROM courses WHERE id = ?', [id]);
  if (!course) return res.status(404).json({ error: 'Course not found' });
  // Capture everything the cascade / SET NULL will touch, so undo restores links too.
  const units = all('SELECT * FROM units WHERE course_id = ?', [id]);
  const students = all('SELECT * FROM students WHERE course_id = ?', [id]);
  const unitIds = units.map(u => u.id);
  const relinks = [];
  for (const l of all(`SELECT id, course_id, unit_id FROM lessons WHERE course_id = ?${unitIds.length ? ` OR unit_id IN (${unitIds.map(() => '?').join(',')})` : ''}`,
    [id, ...unitIds]))
    relinks.push({ table: 'lessons', id: l.id, cols: { course_id: l.course_id, unit_id: l.unit_id } });
  for (const e of all('SELECT id, course_id FROM events WHERE course_id = ?', [id]))
    relinks.push({ table: 'events', id: e.id, cols: { course_id: e.course_id } });
  for (const c of all('SELECT id, course_id FROM cells WHERE course_id = ?', [id]))
    relinks.push({ table: 'cells', id: c.id, cols: { course_id: c.course_id } });
  for (const c of all('SELECT id, course_id FROM cell_overrides WHERE course_id = ?', [id]))
    relinks.push({ table: 'cell_overrides', id: c.id, cols: { course_id: c.course_id } });
  for (const c of all('SELECT id, course_id FROM classes WHERE course_id = ?', [id]))
    relinks.push({ table: 'classes', id: c.id, cols: { course_id: c.course_id } });
  const undo_id = stashUndo(`course "${course.name}"`, {
    label: `course "${course.name}"`,
    rows: [
      { table: 'courses', rows: [course] },
      { table: 'units', rows: units },
      { table: 'students', rows: students },
    ],
    relinks,
  });
  run('DELETE FROM courses WHERE id = ?', [id]);
  res.json({ ok: true, undo_id });
});

// ---- Units -----------------------------------------------------------------
r.post('/units', (req, res) => {
  const { course_id, name } = req.body;
  const pos = (get('SELECT MAX(position) m FROM units WHERE course_id = ?', [course_id]).m ?? 0) + 1;
  const id = run('INSERT INTO units (course_id, name, position) VALUES (?, ?, ?)', [course_id, name, pos]).lastInsertRowid;
  res.json(get('SELECT * FROM units WHERE id = ?', [id]));
});
r.put('/units/:id', (req, res) => {
  res.json(buildUpdate('units', req.params.id, req.body, ['name', 'position']));
});
r.delete('/units/:id', (req, res) => {
  const unit = get('SELECT * FROM units WHERE id = ?', [req.params.id]);
  if (!unit) return res.status(404).json({ error: 'Unit not found' });
  const relinks = all('SELECT id, unit_id FROM lessons WHERE unit_id = ?', [unit.id])
    .map(l => ({ table: 'lessons', id: l.id, cols: { unit_id: l.unit_id } }));
  const undo_id = stashUndo(`unit "${unit.name}"`, {
    label: `unit "${unit.name}"`,
    rows: [{ table: 'units', rows: [unit] }],
    relinks,
  });
  run('DELETE FROM units WHERE id = ?', [req.params.id]);
  res.json({ ok: true, undo_id });
});

// ---- Classes (schedule blocks) --------------------------------------------
r.get('/classes', (req, res) => {
  res.json(all('SELECT * FROM classes ORDER BY day_label, start_time, period, id'));
});
r.post('/classes', (req, res) => {
  const b = req.body;
  const pos = (get('SELECT MAX(position) m FROM classes').m ?? 0) + 1;
  const id = run(`INSERT INTO classes (name, course_id, room, schedule_type, day_label, period, start_time, end_time, position)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [b.name, b.course_id || null, b.room || null, b.schedule_type || 'traditional',
     b.day_label || null, b.period || null, b.start_time || null, b.end_time || null, pos]).lastInsertRowid;
  res.json(get('SELECT * FROM classes WHERE id = ?', [id]));
});
r.put('/classes/:id', (req, res) => {
  res.json(buildUpdate('classes', req.params.id, req.body,
    ['name', 'course_id', 'room', 'schedule_type', 'day_label', 'period', 'start_time', 'end_time', 'position']));
});
r.delete('/classes/:id', (req, res) => {
  run('DELETE FROM classes WHERE id = ?', [req.params.id]);
  res.json({ ok: true });
});

// ---- Schedule grid: periods + cells + columns ------------------------------
function getColumns() {
  try { return JSON.parse(getSetting('schedule_columns')) || DEFAULT_COLUMNS; }
  catch { return DEFAULT_COLUMNS; }
}

// Merge the base grid with one week's overrides. cleared=1 removes the cell.
function cellsForWeek(week) {
  const base = all('SELECT * FROM cells');
  if (!week) return base;
  const overrides = all('SELECT * FROM cell_overrides WHERE week = ?', [week]);
  if (!overrides.length) return base;
  const map = new Map(base.map(c => [c.period_id + ':' + c.day, c]));
  for (const o of overrides) {
    const key = o.period_id + ':' + o.day;
    if (o.cleared) map.delete(key);
    else map.set(key, { ...o, override: 1 });
  }
  return [...map.values()];
}

r.get('/schedule', (req, res) => {
  const week = req.query.week ? mondayOf(req.query.week) : null;
  res.json({
    columns: getColumns(),
    week_of: getSetting('schedule_week_of', null),
    week,
    periods: all('SELECT * FROM periods ORDER BY position, id'),
    cells: cellsForWeek(week),
    override_weeks: all('SELECT week, COUNT(*) n FROM cell_overrides GROUP BY week ORDER BY week'),
  });
});

r.put('/schedule/columns', (req, res) => {
  const cols = Array.isArray(req.body.columns) ? req.body.columns : [];
  setSetting('schedule_columns', JSON.stringify(cols));
  if ('week_of' in req.body) setSetting('schedule_week_of', req.body.week_of || '');
  res.json({ ok: true, columns: cols });
});

// Wipe all overrides for one week — the grid falls back to the base template.
r.post('/schedule/reset-week', (req, res) => {
  const week = mondayOf(req.body.week || '');
  if (!week) return res.status(400).json({ error: 'week is required (any date in the week)' });
  const n = run('DELETE FROM cell_overrides WHERE week = ?', [week]).changes;
  res.json({ ok: true, removed: n });
});

// Periods — NOTE: /periods/reorder must be registered before /periods/:id,
// otherwise Express matches "reorder" as an :id (this was a live bug).
r.post('/periods', (req, res) => {
  const b = req.body;
  const pos = (get('SELECT MAX(position) m FROM periods').m ?? -1) + 1;
  const id = run(`INSERT INTO periods (label, start_time, end_time, row_type, color, position)
                  VALUES (?, ?, ?, ?, ?, ?)`,
    [b.label || 'New period', b.start_time || null, b.end_time || null,
     b.row_type || 'period', b.color || null, pos]).lastInsertRowid;
  res.json(get('SELECT * FROM periods WHERE id = ?', [id]));
});
r.put('/periods/reorder', (req, res) => {
  const order = req.body.order || [];
  order.forEach((id, i) => run('UPDATE periods SET position = ? WHERE id = ?', [i, id]));
  res.json({ ok: true });
});
r.put('/periods/:id', (req, res) => {
  res.json(buildUpdate('periods', req.params.id, req.body, ['label', 'start_time', 'end_time', 'row_type', 'color', 'position']));
});
r.delete('/periods/:id', (req, res) => {
  const p = get('SELECT * FROM periods WHERE id = ?', [req.params.id]);
  if (!p) return res.status(404).json({ error: 'Period not found' });
  const cells = all('SELECT * FROM cells WHERE period_id = ?', [p.id]);
  const overrides = all('SELECT * FROM cell_overrides WHERE period_id = ?', [p.id]);
  const undo_id = stashUndo(`period "${p.label}"`, {
    label: `period "${p.label}"`,
    rows: [
      { table: 'periods', rows: [p] },
      { table: 'cells', rows: cells },
      { table: 'cell_overrides', rows: overrides },
    ],
  });
  run('DELETE FROM periods WHERE id = ?', [req.params.id]);
  res.json({ ok: true, undo_id });
});

// Cells — upsert by (period_id, day); empty content clears the cell.
// Pass "week" (any ISO date in that week) to edit that week only; pass
// "reset_to_base": true with a week to drop the override for that cell.
r.put('/cells', (req, res) => {
  const b = req.body;
  if (!b.period_id || !b.day) return res.status(400).json({ error: 'period_id and day are required' });
  const week = b.week ? mondayOf(b.week) : null;
  const empty = !b.title && !b.note && !b.color && !b.course_id && (!b.col_span || b.col_span <= 1) && (!b.row_span || b.row_span <= 1);

  if (week) {
    if (b.reset_to_base) {
      run('DELETE FROM cell_overrides WHERE week = ? AND period_id = ? AND day = ?', [week, b.period_id, b.day]);
      return res.json({ ok: true, reset: true });
    }
    const baseExists = get('SELECT id FROM cells WHERE period_id = ? AND day = ?', [b.period_id, b.day]);
    if (empty && !baseExists) {
      // Nothing in the base and nothing entered — no override needed.
      run('DELETE FROM cell_overrides WHERE week = ? AND period_id = ? AND day = ?', [week, b.period_id, b.day]);
      return res.json({ ok: true, cleared: true });
    }
    run(`INSERT INTO cell_overrides (week, period_id, day, title, note, color, course_id, col_span, row_span, cleared)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(week, period_id, day) DO UPDATE SET
           title=excluded.title, note=excluded.note, color=excluded.color,
           course_id=excluded.course_id, col_span=excluded.col_span, row_span=excluded.row_span,
           cleared=excluded.cleared`,
      [week, b.period_id, b.day, b.title || null, b.note || null, b.color || null,
       b.course_id || null, b.col_span || 1, b.row_span || 1, empty ? 1 : 0]);
    return res.json(get('SELECT *, 1 AS override FROM cell_overrides WHERE week = ? AND period_id = ? AND day = ?',
      [week, b.period_id, b.day]));
  }

  if (empty) {
    run('DELETE FROM cells WHERE period_id = ? AND day = ?', [b.period_id, b.day]);
    return res.json({ ok: true, cleared: true });
  }
  run(`INSERT INTO cells (period_id, day, title, note, color, course_id, col_span, row_span)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(period_id, day) DO UPDATE SET
         title=excluded.title, note=excluded.note, color=excluded.color,
         course_id=excluded.course_id, col_span=excluded.col_span, row_span=excluded.row_span`,
    [b.period_id, b.day, b.title || null, b.note || null, b.color || null,
     b.course_id || null, b.col_span || 1, b.row_span || 1]);
  res.json(get('SELECT * FROM cells WHERE period_id = ? AND day = ?', [b.period_id, b.day]));
});
r.delete('/cells/:id', (req, res) => {
  run('DELETE FROM cells WHERE id = ?', [req.params.id]);
  res.json({ ok: true });
});

// ---- Lessons ---------------------------------------------------------------
const LESSON_COLS = ['course_id', 'unit_id', 'class_id', 'period_id', 'date', 'title', 'objectives',
  'essential_question', 'standards', 'materials', 'bell_ringer', 'instruction',
  'guided_practice', 'independent_work', 'assessment', 'homework', 'reflection',
  'links', 'status', 'is_substitute', 'position'];

// Full-text search (FTS5 with a LIKE fallback). Registered before /lessons/:id.
r.get('/lessons/search', (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json([]);
  if (ftsAvailable) {
    // Quote each token so user input can't break FTS query syntax.
    const match = q.split(/\s+/).map(t => '"' + t.replace(/"/g, '""') + '"*').join(' ');
    try {
      const rows = all(
        `SELECT l.*, snippet(lessons_fts, -1, '[', ']', ' … ', 12) AS snippet
         FROM lessons_fts f JOIN lessons l ON l.id = f.rowid
         WHERE lessons_fts MATCH ? ORDER BY rank LIMIT 50`, [match]);
      return res.json(rows);
    } catch { /* fall through to LIKE */ }
  }
  const like = '%' + q + '%';
  res.json(all(
    `SELECT * FROM lessons WHERE title LIKE ? OR objectives LIKE ? OR instruction LIKE ?
       OR materials LIKE ? OR reflection LIKE ? ORDER BY date DESC LIMIT 50`,
    [like, like, like, like, like]));
});

r.get('/lessons', (req, res) => {
  const { date, from, to, course_id, unit_id } = req.query;
  let sql = 'SELECT * FROM lessons WHERE 1=1';
  const p = [];
  if (date)      { sql += ' AND date = ?'; p.push(date); }
  if (from)      { sql += ' AND date >= ?'; p.push(from); }
  if (to)        { sql += ' AND date <= ?'; p.push(to); }
  if (course_id) { sql += ' AND course_id = ?'; p.push(course_id); }
  if (unit_id)   { sql += ' AND unit_id = ?'; p.push(unit_id); }
  sql += ' ORDER BY date, position, id';
  res.json(all(sql, p));
});
r.get('/lessons/:id', (req, res) => {
  const row = get('SELECT * FROM lessons WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Lesson not found' });
  res.json(row);
});
r.post('/lessons', (req, res) => {
  const b = req.body;
  const id = run(`INSERT INTO lessons (course_id, unit_id, class_id, date, title)
                  VALUES (?, ?, ?, ?, ?)`,
    [b.course_id || null, b.unit_id || null, b.class_id || null, b.date || null,
     b.title || 'Untitled lesson']).lastInsertRowid;
  // apply any extra fields
  buildUpdate('lessons', id, b, LESSON_COLS);
  res.json(get('SELECT * FROM lessons WHERE id = ?', [id]));
});
r.put('/lessons/:id', (req, res) => {
  const body = { ...req.body };
  run(`UPDATE lessons SET updated_at = datetime('now') WHERE id = ?`, [req.params.id]);
  res.json(buildUpdate('lessons', req.params.id, body, LESSON_COLS));
});
r.post('/lessons/:id/duplicate', (req, res) => {
  const src = get('SELECT * FROM lessons WHERE id = ?', [req.params.id]);
  if (!src) return res.status(404).json({ error: 'Lesson not found' });
  const date = req.body.date || src.date;
  const cols = LESSON_COLS.filter(c => c !== 'position');
  const id = run(`INSERT INTO lessons (${cols.join(',')})
    SELECT ${cols.join(',')} FROM lessons WHERE id = ?`, [req.params.id]).lastInsertRowid;
  run('UPDATE lessons SET date = ?, status = ?, title = ? WHERE id = ?',
    [date, 'planned', src.title + ' (copy)', id]);
  res.json(get('SELECT * FROM lessons WHERE id = ?', [id]));
});
r.post('/lessons/:id/make-substitute', (req, res) => {
  run('UPDATE lessons SET is_substitute = 1 WHERE id = ?', [req.params.id]);
  res.json(get('SELECT * FROM lessons WHERE id = ?', [req.params.id]));
});
r.delete('/lessons/:id', (req, res) => {
  const l = get('SELECT * FROM lessons WHERE id = ?', [req.params.id]);
  if (!l) return res.status(404).json({ error: 'Lesson not found' });
  const undo_id = stashUndo(`lesson "${l.title}"`, {
    label: `lesson "${l.title}"`,
    rows: [{ table: 'lessons', rows: [l] }],
  });
  run('DELETE FROM lessons WHERE id = ?', [req.params.id]);
  res.json({ ok: true, undo_id });
});

// ---- Events ----------------------------------------------------------------
r.get('/events', (req, res) => {
  const { from, to } = req.query;
  let sql = 'SELECT * FROM events WHERE 1=1';
  const p = [];
  if (from) { sql += ' AND date >= ?'; p.push(from); }
  if (to)   { sql += ' AND date <= ?'; p.push(to); }
  sql += ' ORDER BY date, start_time, id';
  res.json(all(sql, p));
});
r.post('/events', (req, res) => {
  const b = req.body;
  const id = run(`INSERT INTO events (title, type, calendar, date, start_time, end_time, notes, course_id)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [b.title, b.type || 'reminder', b.calendar || 'personal', b.date || null,
     b.start_time || null, b.end_time || null, b.notes || null, b.course_id || null]).lastInsertRowid;
  res.json(get('SELECT * FROM events WHERE id = ?', [id]));
});
r.put('/events/:id', (req, res) => {
  res.json(buildUpdate('events', req.params.id, req.body,
    ['title', 'type', 'calendar', 'date', 'start_time', 'end_time', 'notes', 'course_id']));
});
r.delete('/events/:id', (req, res) => {
  const e = get('SELECT * FROM events WHERE id = ?', [req.params.id]);
  if (!e) return res.status(404).json({ error: 'Event not found' });
  const undo_id = stashUndo(`event "${e.title}"`, {
    label: `event "${e.title}"`,
    rows: [{ table: 'events', rows: [e] }],
  });
  run('DELETE FROM events WHERE id = ?', [req.params.id]);
  res.json({ ok: true, undo_id });
});

// ---- Tasks -----------------------------------------------------------------
r.get('/tasks', (req, res) => {
  res.json(all('SELECT * FROM tasks ORDER BY done, (due_date IS NULL), due_date, position, id'));
});
r.post('/tasks', (req, res) => {
  const { title, due_date } = req.body;
  const pos = (get('SELECT MAX(position) m FROM tasks').m ?? 0) + 1;
  const id = run('INSERT INTO tasks (title, due_date, position) VALUES (?, ?, ?)', [title, due_date || null, pos]).lastInsertRowid;
  res.json(get('SELECT * FROM tasks WHERE id = ?', [id]));
});
r.put('/tasks/:id', (req, res) => {
  res.json(buildUpdate('tasks', req.params.id, req.body, ['title', 'done', 'due_date', 'position']));
});
r.delete('/tasks/:id', (req, res) => {
  const t = get('SELECT * FROM tasks WHERE id = ?', [req.params.id]);
  if (!t) return res.status(404).json({ error: 'Task not found' });
  const undo_id = stashUndo(`task "${t.title}"`, {
    label: `task "${t.title}"`,
    rows: [{ table: 'tasks', rows: [t] }],
  });
  run('DELETE FROM tasks WHERE id = ?', [req.params.id]);
  res.json({ ok: true, undo_id });
});

// ---- Students --------------------------------------------------------------
r.get('/students', (req, res) => {
  const { course_id } = req.query;
  if (course_id) return res.json(all('SELECT * FROM students WHERE course_id = ? ORDER BY name', [course_id]));
  res.json(all('SELECT * FROM students ORDER BY name'));
});

// ---- Settings --------------------------------------------------------------
const HIDDEN_SETTINGS = new Set(['session_secret']);
r.get('/settings', (req, res) => {
  const rows = all('SELECT key, value FROM settings');
  const out = {};
  for (const row of rows) if (!HIDDEN_SETTINGS.has(row.key)) out[row.key] = row.value;
  res.json(out);
});
r.put('/settings', (req, res) => {
  for (const [k, v] of Object.entries(req.body)) {
    if (!HIDDEN_SETTINGS.has(k)) setSetting(k, v);
  }
  res.json({ ok: true });
});

// ---- Dashboard -------------------------------------------------------------
// The client sends its own date/time (?date, ?now=HH:MM) so "current class"
// works when the server runs in another timezone (e.g. UTC on Render).
r.get('/dashboard', (req, res) => {
  const today = req.query.date || new Date().toISOString().slice(0, 10);
  const jsDay = new Date(today + 'T00:00:00').getDay();
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][jsDay];
  const dayKey = req.query.day || ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][jsDay];
  const columns = getColumns();

  // Today's classes come from the schedule grid, honoring this week's overrides.
  const week = mondayOf(today);
  const weekCells = cellsForWeek(week).filter(c => c.day === dayKey && c.title);
  const periodById = Object.fromEntries(all('SELECT * FROM periods').map(p => [p.id, p]));
  const classes = weekCells
    .map(c => {
      const p = periodById[c.period_id] || {};
      const course = c.course_id ? get('SELECT color FROM courses WHERE id = ?', [c.course_id]) : null;
      return {
        period_label: p.label, start_time: p.start_time, end_time: p.end_time,
        position: p.position ?? 0, pid: p.id,
        name: c.title, room: c.note,
        course_color: c.color || (course && course.color) || '#0E7C7B',
      };
    })
    .sort((a, b) => (a.position - b.position) || (a.pid - b.pid));

  const lessons = all(
    `SELECT l.*, co.name AS course_name, co.color AS course_color FROM lessons l
     LEFT JOIN courses co ON co.id = l.course_id
     WHERE l.date = ? ORDER BY l.position, l.id`, [today]);

  const tasks = all('SELECT * FROM tasks WHERE done = 0 ORDER BY (due_date IS NULL), due_date, position, id LIMIT 8');

  const upcoming = all(
    `SELECT e.*, co.name AS course_name FROM events e
     LEFT JOIN courses co ON co.id = e.course_id
     WHERE e.date >= ? ORDER BY e.date, e.start_time LIMIT 8`, [today]);

  const courses = all('SELECT * FROM courses ORDER BY position, id');
  for (const c of courses) {
    const total = get('SELECT COUNT(*) n FROM lessons WHERE course_id = ?', [c.id]).n;
    const done = get(`SELECT COUNT(*) n FROM lessons WHERE course_id = ? AND status='completed'`, [c.id]).n;
    c.progress = total ? Math.round((done / total) * 100) : 0;
  }

  // "current" / "next" class relative to the CLIENT's clock when provided,
  // falling back to server wall time for local use.
  const nowStr = /^\d{2}:\d{2}$/.test(req.query.now || '') ? req.query.now
    : new Date().toTimeString().slice(0, 5);
  const isToday = req.query.now ? true : today === new Date().toISOString().slice(0, 10);
  let current = null, next = null;
  if (isToday) {
    for (const c of classes) {
      if (c.start_time && c.end_time && c.start_time <= nowStr && nowStr < c.end_time) current = c;
      if (c.start_time && c.start_time > nowStr && !next) next = c;
    }
  }

  res.json({ today, dayKey, weekday, columns, classes, lessons, tasks, upcoming, courses, current, next });
});

// ---- AI Lesson Generator ---------------------------------------------------
r.post('/generate-lesson', async (req, res) => {
  const { topic, grade, course, time, objectives } = req.body;

  if (!topic || !grade || !course || !time) {
    return res.status(400).json({ error: 'Missing required fields: topic, grade, course, time' });
  }

  try {
    const Anthropic = (await import('@anthropic-ai/sdk')).default;
    const client = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY,
    });

    const prompt = `Generate a complete differentiated lesson plan.

Topic: ${topic}
Grade: ${grade}
Course: ${course}
Time: ${time}
${objectives ? `Objectives: ${objectives}` : ''}

Return ONLY valid JSON (no markdown, no code blocks) with this exact structure, and NOTHING else:
{
  "title": "...",
  "objectives": "...",
  "essential_question": "...",
  "standards": "...",
  "materials": "...",
  "bell_ringer": "...",
  "instruction": "...",
  "guided_practice": "...",
  "independent_work": "...",
  "assessment": "...",
  "homework": "...",
  "reflection": "...",
  "differentiation": {
    "below_grade_level": "...",
    "on_grade_level": "...",
    "above_grade_level": "..."
  }
}`;

    const response = await client.messages.create({
      model: 'claude-opus-4-1',
      max_tokens: 2000,
      messages: [
        {
          role: 'user',
          content: prompt,
        },
      ],
    });

    const text = response.content[0].type === 'text' ? response.content[0].text : '';
    const lesson = JSON.parse(text);

    res.json(lesson);
  } catch (error) {
    console.error('Lesson generation error:', error);
    res.status(500).json({ error: 'Failed to generate lesson: ' + error.message });
  }
});









export default r;
