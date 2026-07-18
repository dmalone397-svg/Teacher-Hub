// routes/auth.js — optional single-password gate for when TeacherHub is hosted online.
// If APP_PASSWORD is not set, auth is disabled (handy for local use).
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSessionSecret } from '../db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PASSWORD = process.env.APP_PASSWORD || '';
const SECRET = getSessionSecret();
const COOKIE = 'th_session';
const MAX_AGE = 60 * 60 * 24 * 30; // 30 days

export const authEnabled = Boolean(PASSWORD);

// Constant-time password check that doesn't leak length: HMAC both sides to a
// fixed-size digest first, then compare.
function passwordMatches(given) {
  const a = crypto.createHmac('sha256', SECRET).update(String(given)).digest();
  const b = crypto.createHmac('sha256', SECRET).update(PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}

// ---- Login rate limiting (in-memory, per IP) --------------------------------
// 5 failed attempts locks that IP out for 15 minutes. State resets on restart,
// which is fine — this only needs to make brute force impractical.
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
const fails = new Map(); // ip -> { count, lockedUntil }
function clientIp(req) { return req.ip || req.socket.remoteAddress || 'unknown'; }
function checkLock(ip) {
  const f = fails.get(ip);
  if (!f) return 0;
  if (f.lockedUntil && Date.now() < f.lockedUntil) return Math.ceil((f.lockedUntil - Date.now()) / 60000);
  if (f.lockedUntil && Date.now() >= f.lockedUntil) fails.delete(ip);
  return 0;
}
function recordFail(ip) {
  const f = fails.get(ip) || { count: 0, lockedUntil: 0 };
  f.count += 1;
  if (f.count >= MAX_FAILS) { f.lockedUntil = Date.now() + LOCK_MS; f.count = 0; }
  fails.set(ip, f);
}
setInterval(() => { // don't let the map grow forever
  const now = Date.now();
  for (const [ip, f] of fails) if (f.lockedUntil && now >= f.lockedUntil) fails.delete(ip);
}, LOCK_MS).unref();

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
    const ip = clientIp(req);
    const lockedMin = checkLock(ip);
    if (lockedMin) return res.status(429).json({ error: `Too many attempts. Try again in ${lockedMin} min.` });
    const given = String((req.body && req.body.password) || '');
    if (!passwordMatches(given)) {
      recordFail(ip);
      return res.status(401).json({ error: 'Incorrect password' });
    }
    fails.delete(ip);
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
