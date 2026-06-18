// routes/auth.js — optional single-password gate for when TeacherHub is hosted online.
// If APP_PASSWORD is not set, auth is disabled (handy for local use).
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PASSWORD = process.env.APP_PASSWORD || '';
const SECRET = process.env.SESSION_SECRET || ('teacherhub::' + PASSWORD);
const COOKIE = 'th_session';
const MAX_AGE = 60 * 60 * 24 * 30; // 30 days

export const authEnabled = Boolean(PASSWORD);

function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${mac}`;
}
function verify(token) {
  if (!token || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  const expected = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  const a = Buffer.from(mac), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (payload.exp && Date.now() / 1000 > payload.exp) return null;
    return payload;
  } catch { return null; }
}
function readCookie(req) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return v.join('=');
  }
  return null;
}
function isAuthed(req) {
  return !authEnabled || Boolean(verify(readCookie(req)));
}

// Gate middleware: blocks everything except the public auth endpoints + /login.
export function requireAuth(req, res, next) {
  if (!authEnabled) return next();
  const open = req.path === '/login' || req.path === '/api/login' || req.path === '/api/me';
  if (open || isAuthed(req)) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Not signed in' });
  return res.redirect('/login');
}

export function registerAuthRoutes(app) {
  app.get('/api/me', (req, res) => res.json({ authEnabled, authed: isAuthed(req) }));

  app.post('/api/login', (req, res) => {
    if (!authEnabled) return res.json({ ok: true });
    const given = String((req.body && req.body.password) || '');
    const ok = given.length === PASSWORD.length &&
      crypto.timingSafeEqual(Buffer.from(given), Buffer.from(PASSWORD));
    if (!ok) return res.status(401).json({ error: 'Incorrect password' });
    const token = sign({ exp: Math.floor(Date.now() / 1000) + MAX_AGE });
    const secure = req.secure ? '; Secure' : '';
    res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; Path=/; Max-Age=${MAX_AGE}; SameSite=Lax${secure}`);
    res.json({ ok: true });
  });

  app.post('/api/logout', (req, res) => {
    res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`);
    res.json({ ok: true });
  });

  app.get('/login', (req, res) => {
    if (!authEnabled) return res.redirect('/');
    res.sendFile(path.join(__dirname, '..', 'public', 'login.html'));
  });
}
