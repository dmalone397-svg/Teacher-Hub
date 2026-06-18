// routes/google.js — Google Classroom OAuth + import. Optional: the app works without it.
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
  const url = oauthClient().generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: SCOPES,
  });
  res.redirect(url);
});

// ---- OAuth callback --------------------------------------------------------
r.get('/callback', async (req, res) => {
  try {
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
r.post('/sync', async (req, res) => {
  if (!isConfigured()) return res.status(400).json({ error: 'Google is not configured.' });
  if (!loadTokens()) return res.status(400).json({ error: 'Not connected to Google. Connect first.' });

  const auth = oauthClient();
  const classroom = google.classroom({ version: 'v1', auth });
  const summary = { courses: 0, students: 0, assignments: 0 };

  try {
    const courseResp = await classroom.courses.list({ courseStates: ['ACTIVE'], pageSize: 50 });
    const gCourses = courseResp.data.courses || [];

    for (const gc of gCourses) {
      // upsert course by google_course_id
      let local = get('SELECT * FROM courses WHERE google_course_id = ?', [gc.id]);
      if (!local) {
        const pos = (get('SELECT MAX(position) m FROM courses').m ?? 0) + 1;
        const id = run('INSERT INTO courses (name, google_course_id, position) VALUES (?, ?, ?)',
          [gc.name || 'Untitled course', gc.id, pos]).lastInsertRowid;
        local = get('SELECT * FROM courses WHERE id = ?', [id]);
        summary.courses++;
      }

      // students
      try {
        const stuResp = await classroom.courses.students.list({ courseId: gc.id, pageSize: 200 });
        for (const s of (stuResp.data.students || [])) {
          const gid = s.userId;
          const name = s.profile?.name?.fullName || 'Student';
          const email = s.profile?.emailAddress || null;
          const exists = get('SELECT id FROM students WHERE google_id = ? AND course_id = ?', [gid, local.id]);
          if (!exists) {
            run('INSERT INTO students (name, email, google_id, course_id) VALUES (?, ?, ?, ?)',
              [name, email, gid, local.id]);
            summary.students++;
          }
        }
      } catch { /* roster scope may be limited; continue */ }

      // coursework -> events (assignments with due dates)
      try {
        const cwResp = await classroom.courses.courseWork.list({ courseId: gc.id, pageSize: 100 });
        for (const cw of (cwResp.data.courseWork || [])) {
          const gKey = `cw:${cw.id}`;
          const exists = get('SELECT id FROM events WHERE google_id = ?', [gKey]);
          if (exists) continue;
          let date = null;
          if (cw.dueDate) {
            const d = cw.dueDate;
            date = `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
          }
          run(`INSERT INTO events (title, type, calendar, date, notes, course_id, google_id)
               VALUES (?, 'assignment', 'teaching', ?, ?, ?, ?)`,
            [cw.title || 'Assignment', date, (cw.description || '').slice(0, 500), local.id, gKey]);
          summary.assignments++;
        }
      } catch { /* coursework scope may be limited; continue */ }
    }

    res.json({ ok: true, summary });
  } catch (e) {
    res.status(500).json({ error: 'Sync failed: ' + (e.message || 'unknown error') });
  }
});

export default r;
