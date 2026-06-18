// server.js — TeacherHub server (local or hosted).
import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import apiRoutes from './routes/api.js';
import googleRoutes from './routes/google.js';
import { requireAuth, registerAuthRoutes, authEnabled } from './routes/auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;

const app = express();
app.set('trust proxy', 1);            // respect X-Forwarded-Proto behind Render's proxy
app.use(express.json({ limit: '2mb' }));

// Public auth endpoints + login page (must be reachable before the gate).
registerAuthRoutes(app);

// Everything below requires a session when APP_PASSWORD is set.
app.use(requireAuth);

app.use('/api/google', googleRoutes);
app.use('/api', apiRoutes);

app.use(express.static(path.join(__dirname, 'public')));

// SPA fallback: send index.html for any non-API GET route.
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'Server error' });
});

app.listen(PORT, () => {
  console.log(`\n  TeacherHub is running.`);
  console.log(`  Open  http://localhost:${PORT}  in your browser.`);
  console.log(`  Auth: ${authEnabled ? 'password protected' : 'open (set APP_PASSWORD to lock it down)'}\n`);
});
