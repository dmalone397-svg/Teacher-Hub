// routes/google.js — Google Classroom OAuth + import. Optional: the app works without it.
import crypto from 'node:crypto';
import { Router } from 'express';
import { google } from 'googleapis';
import { all, get, run } from '../db.js';

const r = Router();

const SCOPES = [
  'https://www.googleapis.com/auth/classroom.courses.readonly',
  'https://www.googleapis.com/auth/classroom.rosters.readonly',
  'https://www.googleapis.com/auth/classroom.coursework.students.readonly',
  'https://www.googleapis.com/auth/userinfo.email',
];

const PORT = process.env.PORT || 3000;
const STATE_COOKIE = 'th_oauth_state';

function config() {
  return {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    redirectUri: process.env.GOOGLE_REDIRECT_URI || `http://localhost:${PORT}/api/google/callback`,
  };
}
function isConfigured() {
  const c = config();
  return Boolean(c.clientId && c.clientSecret);
}
function loadTokens() {
  const row = get('SELECT tokens FROM google_tokens WHERE id = 1');
  return row ? JSON.parse(row.tokens) : null;
}
function saveTokens(tokens) {
  run(`INSERT INTO google_tokens (id, tokens, updated_at) VALUES (1, ?, datetime('now'))
       ON CONFLICT(id) DO UPDATE SET tokens = excluded.tokens, updated_at = datetime('now')`,
    [JSON.stringify(tokens)]);
}

function oauthClient() {
  const c = config();
  const client = new google.auth.OAuth2(c.clientId, c.clientSecret, c.redirectUri);
  const tokens = loadTokens();
  if (tokens) client.setCredentials(tokens);
  // persist refreshed tokens automatically
  client.on('tokens', (t) => {
    const merged = { ...(loadTokens() || {}), ...t };
    saveTokens(merged);
  });
  return client;
}

function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

// Follow nextPageToken until a Classroom list endpoint runs dry.
async function listAll(fn, params, key) {
  const out = [];
  let pageToken;
  do {
    const resp = await fn({ ...params, pageToken });
    out.push(...(resp.data[key] || []));
    pageToken = resp.data.nextPageToken;
  } while (pageToken);
  return out;
}

// ---- Status ----------------------------------------------------------------
r.get('/status', (req, res) => {
  res.json({
    configured: isConfigured(),
    connected: Boolean(loadTokens()),
    redirectUri: config().redirectUri,
    email: get('SELECT value FROM settings WHERE key = ?', ['google_email'])?.value || null,
  });
});

// ---- Start OAuth -----------------------------------------------------------
r.get('/auth', (req, res) => {
  if (!isConfigured()) return res.status(400).send('Google is not configured. Add credentials first.');
  // CSRF protection: random state, echoed back by Google, checked in the callback.
  const state = crypto.randomBytes(16).toString('hex');
  const secure = req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${STATE_COOKIE}=${state}; HttpOnly; Path=/; Max-Age=600; SameSite=Lax${secure}`);
  const url = oauthClient().generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: SCOPES,
    state,
  });
  res.redirect(url);
});

// ---- OAuth callback --------------------------------------------------------
r.get('/callback', async (req, res) => {
  try {
    const expected = readCookie(req, STATE_COOKIE);
    if (!expected || req.query.state !== expected) throw new Error('OAuth state mismatch');
    res.setHeader('Set-Cookie', `${STATE_COOKIE}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`);
    const client = oauthClient();
    const { tokens } = await client.getToken(req.query.code);
    saveTokens(tokens);
    client.setCredentials(tokens);
    try {
      const oauth2 = google.oauth2({ version: 'v2', auth: client });
      const me = await oauth2.userinfo.get();
      run(`INSERT INTO settings (key, value) VALUES ('google_email', ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [me.data.email || '']);
    } catch { /* email is optional */ }
    res.redirect('/#/settings?google=connected');
  } catch (e) {
    res.redirect('/#/settings?google=error');
  }
});

// ---- Disconnect ------------------------------------------------------------
r.post('/disconnect', (req, res) => {
  run('DELETE FROM google_tokens WHERE id = 1');
  run(`DELETE FROM settings WHERE key = 'google_email'`);
  res.json({ ok: true });
});

// ---- Sync ------------------------------------------------------------------
// Idempotent upsert sync: renames and due-date changes propagate on re-sync;
// coursework removed in Classroom is pruned from imported events.
r.post('/sync', async (req, res) => {
  if (!isConfigured()) return res.status(400).json({ error: 'Google is not configured.' });
  if (!loadTokens()) return res.status(400).json({ error: 'Not connected to Google. Connect first.' });

  const auth = oauthClient();
  const classroom = google.classroom({ version: 'v1', auth });
  const summary = { courses: 0, updated: 0, students: 0, assignments: 0, removed: 0 };

  try {
    const gCourses = await listAll(
      classroom.courses.list.bind(classroom.courses),
      { courseStates: ['ACTIVE'], pageSize: 50 }, 'courses');

    for (const gc of gCourses) {
      // upsert course by google_course_id (name changes propagate)
      let local = get('SELECT * FROM courses WHERE google_course_id = ?', [gc.id]);
      if (!local) {
        const pos = (get('SELECT MAX(position) m FROM courses').m ?? 0) + 1;
        const id = run('INSERT INTO courses (name, google_course_id, position) VALUES (?, ?, ?)',
          [gc.name || 'Untitled course', gc.id, pos]).lastInsertRowid;
        local = get('SELECT * FROM courses WHERE id = ?', [id]);
        summary.courses++;
      } else if (gc.name && gc.name !== local.name) {
        run('UPDATE courses SET name = ? WHERE id = ?', [gc.name, local.id]);
        summary.updated++;
      }

      // students — upsert by (google_id, course); names/emails refresh
      try {
        const students = await listAll(
          classroom.courses.students.list.bind(classroom.courses.students),
          { courseId: gc.id, pageSize: 200 }, 'students');
        for (const s of students) {
          const gid = s.userId;
          const name = s.profile?.name?.fullName || 'Student';
          const email = s.profile?.emailAddress || null;
          const exists = get('SELECT id FROM students WHERE google_id = ? AND course_id = ?', [gid, local.id]);
          if (!exists) {
            run('INSERT INTO students (name, email, google_id, course_id) VALUES (?, ?, ?, ?)',
              [name, email, gid, local.id]);
            summary.students++;
          } else {
            run('UPDATE students SET name = ?, email = ? WHERE id = ?', [name, email, exists.id]);
          }
        }
      } catch { /* roster scope may be limited; continue */ }

      // coursework -> events (assignments with due dates) — upsert + prune
      try {
        const courseWork = await listAll(
          classroom.courses.courseWork.list.bind(classroom.courses.courseWork),
          { courseId: gc.id, pageSize: 100 }, 'courseWork');
        const seen = new Set();
        for (const cw of courseWork) {
          const gKey = `cw:${cw.id}`;
          seen.add(gKey);
          let date = null;
          if (cw.dueDate) {
            const d = cw.dueDate;
            date = `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
          }
          const title = cw.title || 'Assignment';
          const notes = (cw.description || '').slice(0, 500);
          const exists = get('SELECT id FROM events WHERE google_id = ?', [gKey]);
          if (exists) {
            run('UPDATE events SET title = ?, date = ?, notes = ?, course_id = ? WHERE id = ?',
              [title, date, notes, local.id, exists.id]);
          } else {
            run(`INSERT INTO events (title, type, calendar, date, notes, course_id, google_id)
                 VALUES (?, 'assignment', 'teaching', ?, ?, ?, ?)`,
              [title, date, notes, local.id, gKey]);
            summary.assignments++;
          }
        }
        // prune imported events whose coursework no longer exists in this course
        for (const e of all(`SELECT id, google_id FROM events WHERE course_id = ? AND google_id LIKE 'cw:%'`, [local.id])) {
          if (!seen.has(e.google_id)) { run('DELETE FROM events WHERE id = ?', [e.id]); summary.removed++; }
        }
      } catch { /* coursework scope may be limited; continue */ }
    }

    res.json({ ok: true, summary });
  } catch (e) {
    res.status(500).json({ error: 'Sync failed: ' + (e.message || 'unknown error') });
  }
});

export default r;
