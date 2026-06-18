// routes/api.js — core REST API for TeacherHub.
import { Router } from 'express';
import { all, get, run, getSetting, setSetting, DEFAULT_COLUMNS } from '../db.js';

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
  run('DELETE FROM courses WHERE id = ?', [req.params.id]);
  res.json({ ok: true });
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
  run('DELETE FROM units WHERE id = ?', [req.params.id]);
  res.json({ ok: true });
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

r.get('/schedule', (req, res) => {
  res.json({
    columns: getColumns(),
    week_of: getSetting('schedule_week_of', null),
    periods: all('SELECT * FROM periods ORDER BY position, id'),
    cells: all('SELECT * FROM cells'),
  });
});

r.put('/schedule/columns', (req, res) => {
  const cols = Array.isArray(req.body.columns) ? req.body.columns : [];
  setSetting('schedule_columns', JSON.stringify(cols));
  if ('week_of' in req.body) setSetting('schedule_week_of', req.body.week_of || '');
  res.json({ ok: true, columns: cols });
});

// Periods
r.post('/periods', (req, res) => {
  const b = req.body;
  const pos = (get('SELECT MAX(position) m FROM periods').m ?? -1) + 1;
  const id = run(`INSERT INTO periods (label, start_time, end_time, row_type, color, position)
                  VALUES (?, ?, ?, ?, ?, ?)`,
    [b.label || 'New period', b.start_time || null, b.end_time || null,
     b.row_type || 'period', b.color || null, pos]).lastInsertRowid;
  res.json(get('SELECT * FROM periods WHERE id = ?', [id]));
});
r.put('/periods/:id', (req, res) => {
  res.json(buildUpdate('periods', req.params.id, req.body, ['label', 'start_time', 'end_time', 'row_type', 'color', 'position']));
});
r.put('/periods/reorder', (req, res) => {
  const order = req.body.order || [];
  order.forEach((id, i) => run('UPDATE periods SET position = ? WHERE id = ?', [i, id]));
  res.json({ ok: true });
});
r.delete('/periods/:id', (req, res) => {
  run('DELETE FROM periods WHERE id = ?', [req.params.id]);
  res.json({ ok: true });
});

// Cells — upsert by (period_id, day); empty content clears the cell.
r.put('/cells', (req, res) => {
  const b = req.body;
  if (!b.period_id || !b.day) return res.status(400).json({ error: 'period_id and day are required' });
  const empty = !b.title && !b.note && !b.color && !b.course_id && (!b.col_span || b.col_span <= 1) && (!b.row_span || b.row_span <= 1);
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
  'status', 'is_substitute', 'position'];

r.get('/lessons', (req, res) => {
  const { date, course_id, unit_id } = req.query;
  let sql = 'SELECT * FROM lessons WHERE 1=1';
  const p = [];
  if (date)      { sql += ' AND date = ?'; p.push(date); }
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
  run('DELETE FROM lessons WHERE id = ?', [req.params.id]);
  res.json({ ok: true });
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
  run('DELETE FROM events WHERE id = ?', [req.params.id]);
  res.json({ ok: true });
});

// ---- Tasks -----------------------------------------------------------------
r.get('/tasks', (req, res) => {
  res.json(all('SELECT * FROM tasks ORDER BY done, position, id'));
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
  run('DELETE FROM tasks WHERE id = ?', [req.params.id]);
  res.json({ ok: true });
});

// ---- Students --------------------------------------------------------------
r.get('/students', (req, res) => {
  const { course_id } = req.query;
  if (course_id) return res.json(all('SELECT * FROM students WHERE course_id = ? ORDER BY name', [course_id]));
  res.json(all('SELECT * FROM students ORDER BY name'));
});

// ---- Settings --------------------------------------------------------------
r.get('/settings', (req, res) => {
  const rows = all('SELECT key, value FROM settings');
  const out = {};
  for (const row of rows) out[row.key] = row.value;
  res.json(out);
});
r.put('/settings', (req, res) => {
  for (const [k, v] of Object.entries(req.body)) setSetting(k, v);
  res.json({ ok: true });
});

// ---- Dashboard -------------------------------------------------------------
r.get('/dashboard', (req, res) => {
  const today = req.query.date || new Date().toISOString().slice(0, 10);
  const jsDay = new Date(today + 'T00:00:00').getDay();
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][jsDay];
  const dayKey = req.query.day || ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][jsDay];

  // Today's classes come from the schedule grid (cells for today's column).
  const classes = all(
    `SELECT p.label AS period_label, p.start_time, p.end_time,
            c.title AS name, c.note AS room,
            COALESCE(c.color, co.color, '#0E7C7B') AS course_color
     FROM cells c
     JOIN periods p ON p.id = c.period_id
     LEFT JOIN courses co ON co.id = c.course_id
     WHERE c.day = ? AND c.title IS NOT NULL AND c.title <> ''
     ORDER BY p.position, p.id`, [dayKey]);

  const lessons = all(
    `SELECT l.*, co.name AS course_name, co.color AS course_color FROM lessons l
     LEFT JOIN courses co ON co.id = l.course_id
     WHERE l.date = ? ORDER BY l.position, l.id`, [today]);

  const tasks = all('SELECT * FROM tasks WHERE done = 0 ORDER BY position, id LIMIT 8');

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

  // "current" / "next" class relative to wall-clock time, when viewing today
  const now = new Date();
  const nowStr = now.toTimeString().slice(0, 5);
  const isToday = today === new Date().toISOString().slice(0, 10);
  let current = null, next = null;
  if (isToday) {
    for (const c of classes) {
      if (c.start_time && c.end_time && c.start_time <= nowStr && nowStr < c.end_time) current = c;
      if (c.start_time && c.start_time > nowStr && !next) next = c;
    }
  }

  res.json({ today, dayKey, weekday, classes, lessons, tasks, upcoming, courses, current, next });
});

export default r;
