# Upgrading to the Week Planner build

Nothing here touches your data. The database migrates itself on first start
(one new table, one new column). Still: back up first.

## 0. Back up
Open TeacherHub → Settings → **Download backup** (or hit `/api/backup`).
Or just copy `data\teacherhub.db` somewhere safe.

## 1. Find the copy that's actually running
You have several TeacherHub folders on the Desktop. Upgrade the one your
server runs from. In the Command Prompt window where the server is running,
the first line printed on start shows the folder; or check the shortcut /
`start-teacherhub.bat` you launch it with.

## 2. Stop the server
`Ctrl+C` in its Command Prompt window (or close the Electron app).

## 3. Copy the new files over the old ones
Unzip `Teacher-Hub-main.zip` somewhere temporary, then copy these into your
running folder, replacing what's there:

```
db.js
routes\api.js
public\index.html
public\css\styles.css
public\js\app.js
public\js\util.js
public\js\views\week.js
public\js\views\curriculum-index.js
public\js\views\curriculum-builder.js
public\js\views\curriculum-weekly.js
public\js\views\generator.js
CHANGES.md
UPGRADE.md
```

Or replace the whole folder contents and keep only your `data\` folder and
`.env`. **Do not copy a `data\` folder from the zip — there isn't one.**

Delete these if they exist in your folder (they were dead copies):
```
packageold.json
public\curriculum.html
public\curriculum-module\        (whole folder)
```

Quick check from Command Prompt inside the folder:
```
findstr /C:"week_topics" db.js
findstr /C:"/week-topics" routes\api.js
findstr /C:"--fill-brand" public\css\styles.css
```
Each should print at least one line.

## 4. Dependencies
No new packages. `npm install` is only needed if `node_modules` is missing.

## 5. Start
```
npm start
```
Watch the first lines of output: no `lessons_fts unavailable` or SQL errors.
Open http://localhost:3000/#/week.

## 6. One-time follow-ups
- **Curriculum start dates.** Curriculum → pick course → *Edit* each plan →
  set **Week 1 starts** to the real Monday. Until you do, week numbers count
  from the day you created the plan.
- Optional: in `.env` (or Render's dashboard) add `ANTHROPIC_MODEL=...` if you
  want the generator on a different model than `claude-opus-4-1`.

## Render
Push to GitHub as usual; Render redeploys. The new column/table are created
on boot against the persistent disk. Set `ANTHROPIC_MODEL` in the Render
dashboard only if you want to override the default.

## Rolling back
Stop the server, put the old files back, restart. The extra table and column
are ignored by the old code and cause no harm.
