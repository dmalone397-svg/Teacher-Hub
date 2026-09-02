# TeacherHub — Week Planner upgrade (September 2026)

## Week Planner rebuilt (`#/week`)
- **Schedule overlay.** Every cell shows the schedule block behind it (title,
  note, color, merged cells), honoring that week's overrides (★ marks a
  changed cell). Break rows (lunch) are shown instead of hidden.
- **Topics.** Click "+ add" in any cell → *Add topic*. A topic is free text
  with optional notes, course, and color. Check the box to mark it done.
- **Lesson plans from topics.** On a topic: *+ lesson* → link an existing
  lesson (same-day lessons suggested first, or search everything) or
  *Create lesson from this topic* (pre-fills title, course, date, period,
  and the curriculum activity's description if linked, then opens the editor).
  Linked topics show the lesson title; click it to open the plan.
- **Curriculum link.** A topic can be tied to a Curriculum Planner activity
  (dropdown filtered by course). Linking a topic to an activity and then
  creating a lesson also records that lesson on the activity.
- **Drag and drop.** Drag a topic to another cell to move it; a linked lesson
  moves its date/period with it.
- **Calendar strip.** Events for the week sit above the grid, one card per
  day, clickable to edit; "+" adds one. Days with an event titled
  "No school", "Holiday", "In-service", etc. are hatched in the grid.
- Also in a cell: *New lesson plan here* and *Place an existing lesson*
  (move or duplicate) without creating a topic.
- Week picker in the top bar; the URL remembers the week (`#/week?date=`).

## Curriculum Planner fixes
- **Render bug fixed.** The curriculum views used CSS variables that didn't
  exist in `styles.css` (`--text-secondary`, `--fill-brand`, `--border`…), so
  progress bars, borders and colors were invisible. They are now aliased to
  the real palette; `.btn.xs` was added.
- **Real dates.** Curriculums have a `start_date` (Monday of week 1) instead
  of counting weeks from the moment you created the plan. Existing plans are
  backfilled with their creation date — **edit each one and set the real
  week-1 Monday**. "This Week" now has ← → week navigation, a link to the
  Week Planner, and an honest pace message.
- The Curriculum nav item no longer hardcodes `course_id=1`; it shows a course
  picker. Curriculum sub-views highlight the Curriculum nav item.

## Other corrections
- Server-side `mondayOf()` used UTC (`toISOString`) while the client used
  local dates — an off-by-one-day risk in the evening. Now local-safe.
  Client-side `toISOString()` date stamps replaced with `todayISO()`.
- AI lesson generator now uses tool-use structured output, so the response is
  guaranteed JSON (no more `JSON.parse` 500s on a stray sentence). Model can
  be overridden with `ANTHROPIC_MODEL`; a missing key returns a clear error.
- Deleting a lesson now restores its links to week topics / curriculum
  activities on Undo. Deleting a course restores week-topic course links.
- `/api/export.json` includes the curriculum and week-topic tables.
- `h()` helper flattens nested child arrays (`items.map(...)` inline is safe).
- Removed leftovers: `packageold.json`, `public/curriculum-module/`,
  `public/curriculum.html`, and the committed `data/` folder.

## New API
- `GET  /api/week?week=YYYY-MM-DD` — everything the planner needs in one call
- `POST /api/week-topics`, `PUT /api/week-topics/:id`, `DELETE /api/week-topics/:id`
- `POST /api/week-topics/:id/move`, `POST /api/week-topics/:id/create-lesson`
- `GET  /api/curriculum-activities?course_id=`
- `GET  /api/curriculum/:id/this-week?date=` (date optional)

## Database
- New table `week_topics`; new column `curriculums.start_date`. Both are
  created/backfilled automatically on first start. No manual migration.

---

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
