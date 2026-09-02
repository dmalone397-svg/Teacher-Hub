# TeacherHub

A personal lesson-planning and teaching-management app. Run it on your own computer, or
host it so you can reach it from home and at school. Your data lives in a SQLite file —
no third-party accounts required.

Screens: Dashboard, Lesson Planner, Curriculum Planner, AI Generator, **Week Planner**
(topics and lesson plans laid over your schedule, with the week's calendar events on
top), Courses, Calendar, **Schedule** (an editable weekly grid), and Settings, plus
optional **Google Classroom sync**. See `CHANGES.md` for what's new and `UPGRADE.md`
for how to move an existing install to this build.

---

## Requirements

- **Node.js 22.13 or newer** (uses Node's built-in SQLite — nothing to compile).
  Check with `node --version`. A `.node-version` file pins 22.13.0 for hosts that read it.

## Run it locally

```bash
npm install
npm start
```

Open **http://localhost:3000**. First launch creates `data/teacherhub.db` and seeds an
example schedule + a couple of courses so the screens aren't empty.

Auto-reload while editing: `npm run dev`. Different port: `PORT=4000 npm start`.

### Or: Desktop app (Windows)

For Windows 11, you can run TeacherHub as a proper desktop application:

```bash
npm install                    # Install dependencies (including Electron)
npm run electron-dev          # Test the desktop app with dev tools
npm run build                 # Create the installer (builds TeacherHub-1.0.0.exe)
```

The installer creates a Start Menu + Desktop shortcut. Double-click to launch silently — 
no terminal window. See `ELECTRON.md` for details.

---

## The Schedule grid

The Schedule screen is a **period × day grid** — periods (with times) down the left, day
columns across the top, and a content cell at each intersection.

- **Edit a cell:** click any cell. Set a title, a note, a color, optionally link a course,
  and merge it **across days** or **down periods** (for full-width banners like "Lunch" or a
  tall block like an assembly). Click **Clear** to empty it.
- **Edit a period:** click the period name on the left to change its label, start/end time,
  mark it as a break vs. a class period, tint the whole row, reorder it up/down, or delete it.
- **Add a period:** the **+ Add period** button (top right).
- **Edit days:** the **Edit days** button lets you rename, reorder, add, or remove columns.
  Use weekday names (Monday…Friday) for a normal week — dates fill in automatically from the
  **Week of** date picker. Use names like *A / B* or *Day 1…Day 4* for block or rotating
  schedules.

Today's row from this grid also drives the Dashboard's "in session / up next" and the day's
schedule.

---

## Access it from home and at school (hosting)

The app is built to deploy to **Render** (a `render.yaml` blueprint is included). Two things
matter for hosting: a **password** (so only you get in) and a **persistent disk** (so your
data survives restarts and deploys).

1. Push this project to a GitHub repo.
2. In Render: **New → Blueprint**, pick the repo. It reads `render.yaml` and proposes a web
   service plus a 1 GB disk mounted at `/var/data`.
   - **A persistent disk requires a paid instance type** (the free tier has no disk and would
     wipe your database on every deploy). Choose a paid plan, or accept that data is temporary.
3. Set environment variables in the Render dashboard:
   - **`APP_PASSWORD`** — the password you'll type to log in. *Required for hosting.*
   - **`SESSION_SECRET`** — click "Generate" for a long random value.
   - `DATA_DIR` is preset to `/var/data` (the disk).
4. Deploy. Visit the Render URL — you'll get a login page; enter your password.

When `APP_PASSWORD` is set, every page and API call requires a valid session cookie (30-day
expiry, HMAC-signed). When it's **not** set, the app is open — which is fine on your own
machine but unsafe on the public internet. There's a **Sign out** button in the sidebar when
auth is on.

> Same idea works on any host (Railway, Fly, a home server, etc.): set `APP_PASSWORD`,
> `SESSION_SECRET`, and point `DATA_DIR` at storage that persists.

---

## Google Classroom sync (optional)

The whole app works without this.

1. **console.cloud.google.com** → create a project.
2. **APIs & Services → Library** → enable **Google Classroom API**.
3. **OAuth consent screen** → *External*, add your Google address as a *Test user*.
4. **Credentials → Create credentials → OAuth client ID** → **Web application**.
5. Add an **Authorized redirect URI** that matches where the app runs:
   - Local: `http://localhost:3000/api/google/callback`
   - Hosted: `https://YOUR-APP.onrender.com/api/google/callback`
6. Put the Client ID/secret (and, when hosted, the matching `GOOGLE_REDIRECT_URI`) into your
   environment — locally that's a `.env` file (copy `.env.example`); on Render that's the
   dashboard. Restart.
7. In TeacherHub: **Settings → Connect Google Classroom → Sync now**.

Sync imports active courses, rosters, and assignments (with due dates → calendar). It only
reads; it never changes anything in Classroom.

---

## Your data & backups

Everything is in **`data/teacherhub.db`** (or your `DATA_DIR`). Back it up by copying that
file. To start fresh, stop the app and delete the `data/` folder. Nothing leaves your machine
except Google calls, and only when you press Sync.

---

## Environment variables

| Variable | Purpose |
|----------|---------|
| `APP_PASSWORD` | Login password. Empty = open (local only). |
| `SESSION_SECRET` | Signs login cookies. Generate a long random value when hosting. |
| `DATA_DIR` | Folder for the SQLite file. Point at a persistent disk when hosting. |
| `PORT` | Port to listen on (default 3000; hosts usually set this). |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth credentials (optional). |
| `GOOGLE_REDIRECT_URI` | Must match your OAuth client's redirect URI exactly. |

## Coming next (roadmap)

- AI planning assistant (drafts objectives, activities, differentiation)
- Substitute-plan PDF export
- Assessment center, resource library, curriculum-standard coverage reports
- Student notes and parent communication log
- Google Calendar / Drive sync
- FACTS / RenWeb roster + grade integration

## Tech notes

- Node + Express, vanilla-JS single-page frontend (no build step).
- Storage via `node:sqlite` (built into Node 22.5+).
- Schedule grid is a `periods` table (rows) + `cells` table (content, with col/row spans);
  day columns are stored as a setting so they're fully reconfigurable.
- Wrappable in Electron later for a double-click desktop app.
