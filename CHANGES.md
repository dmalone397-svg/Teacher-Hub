# TeacherHub — audit fixes & improvements

This release fixes seven confirmed bugs, hardens security, and adds several
teaching-workflow features. Nothing changes how existing data is stored; the
database migrates itself on first launch (new columns, indexes, and tables are
added automatically).

## Confirmed bugs fixed
1. **Period reordering worked at last.** `/periods/reorder` was being swallowed
   by the `/periods/:id` route (Express matched "reorder" as an id). Reorder is
   now registered first. The ↑/↓ buttons in the period editor now save.
2. **Electron dev tools** — `webDevTools` → `webContents.openDevTools()`.
3. **ESM `require` removed** — autostart and the tray's "Open in Browser" used
   `require()` inside an ES module and silently failed. Autostart now uses
   Electron's `setLoginItemSettings` (no `winreg`), and `shell` is imported.
4. **Packaged server boots reliably** — the server is spawned with Electron's
   own binary via `ELECTRON_RUN_AS_NODE`, so end users don't need Node
   installed, and server files are `asarUnpack`ed so they're readable.
   Windows shutdown uses `taskkill` instead of a Unix negative-PID kill.
5. **`npm run electron-dev`** no longer hangs on Windows (removed the `&`
   chaining; run `npm run dev` separately for server logs).
6. **Dashboard "current/next class"** is correct in every timezone. The client
   sends its local time; `render.yaml` also sets `TZ=America/New_York`.
7. **Unknown `/api/...` routes** return JSON 404s instead of the SPA HTML shell.

## Security & data safety
- **Login rate limiting**: 5 failed attempts locks that IP for 15 minutes.
- **OAuth `state`** parameter added (CSRF protection on the Google callback).
- **Constant-time password check** that no longer leaks the password length.
- **Session secret** is a persisted random value (or `SESSION_SECRET`), never
  derived from the password. It's excluded from the settings API.
- **Backup & export**: `GET /api/backup` streams a WAL-safe `.db` snapshot;
  `GET /api/export.json` dumps everything as JSON. Both are in Settings.

## Google sync
- Follows `nextPageToken` (courses, students, coursework) — no silent truncation.
- Idempotent upsert: course renames and due-date changes propagate on re-sync;
  coursework deleted in Classroom is pruned from imported events.

## New features
- **Print / sub plans** (`#/print`): assembles a day's schedule + full lesson
  plans into a clean printable sheet (browser "Save as PDF" works). Teacher
  name and room come from Settings.
- **Week planner** (`#/week`): periods × days grid showing lessons where they'll
  be taught; click an empty slot to plan one.
- **Full-text search** across all lessons (SQLite FTS5, with a LIKE fallback).
- **Autosave** in the lesson editor (debounced) with a saved indicator and an
  unsaved-changes guard; `prompt()` dialogs replaced with proper modals.
- **Resource links** on lessons (Drive docs, videos, Classroom posts).
- **End-of-day review** (`#/review`): mark lessons complete and jot reflections.
- **Per-week schedule overrides**: edit one week without touching the template;
  "Reset week to template" reverts. Base grid stays the default.
- **Undo** for deletes (courses, units, lessons, events, tasks, periods) via an
  8-second toast — restores rows and re-links dependents.
- Task due dates surface on the dashboard, overdue ones flagged.
- Dashboard day-picker appears for A/B or rotating (custom-column) schedules.
- Calendar fetches only the visible month's lessons (date-range query).
- Added indexes on hot columns.

## Environment
- Dropped the `dotenv` dependency; scripts use `--env-file-if-exists=.env`
  (Node 22.9+). Only `express` and `googleapis` remain.
- Node floor raised to 22.13 (unflagged `node:sqlite` + env-file flag).
