# TeacherHub — Curriculum Planner

A drop-in module, wired the same way as `classroom-gen`. One **plan per section**;
each plan owns an ordered list of **topics**; each topic carries a *planned* window
and an *actual* window so you can see, at a glance, what you planned versus what you
actually taught.

```
curriculum/
  schema.js    plan/topic validators + the planned-vs-actual variance helper
  store.js     node:sqlite persistence (plans, topics, clone, reorder)
  router.js    Express router factory
public/
  curriculum.html   the teacher-facing page (matches classroom-gen.html styling)
```

Zero dependencies beyond Express and Node 22 globals (`node:sqlite`, `crypto`).
It shares TeacherHub's existing SQLite database — no new DB, no migrations you run by hand.

---

## What it does

- **Plans per section.** Because your Period 2 and Period 5 of the same grade drift
  apart, each section gets its own plan. "Duplicate into another section" clones the
  topics and planned dates into a new section and **resets the actual-taught data**,
  so you start the new period from the plan, not from the other period's history.
- **Topics are the spine.** Add, rename, reorder (drag the ⠿ handle), delete. Each
  topic has a description/plan, a planned start+end, the dates it *actually* started
  and finished, a status, and a free-text log for "what actually happened."
- **Planned vs. actual tracking.** Every topic shows a variance line — "started 3 days
  late", "finished 5 days late", "6 days behind (not started)", "finished on plan".
  The Progress panel rolls this up: topics done, in progress, and how many are behind
  your own plan.
- **Autosave.** Edits save automatically (debounced) as you type; no Save button per topic.
- **Standards are optional and out of the way.** Each topic has an optional `standards`
  free-text field in the data model (not surfaced prominently in the UI). If you later
  want a real standards library, it slots onto that field without reshaping anything.

---

## Wire it in (server.js)

Mount it behind your existing auth middleware, exactly like classroom-gen:

```js
import { createCurriculumRouter } from './curriculum/router.js';

// db          = your existing node:sqlite DatabaseSync instance
// requireAuth = your existing cookie-auth middleware

app.use('/api/curriculum', requireAuth, createCurriculumRouter({
  db,
  getUserId: (req) => req.user?.id,   // optional — scopes plans per teacher
}));
```

Serve `public/curriculum.html` however TeacherHub serves its other static pages, and
add a nav link to `/curriculum.html`. The page talks only to `/api/curriculum/*`, so
if you fold its markup into an SPA later, the JS keeps working unchanged.

If you omit `getUserId`, all plans are shared (fine for a single-teacher install).

---

## API surface

```
GET    /api/curriculum/                 list this teacher's plans (+ topic counts)
POST   /api/curriculum/                 create a plan   { sectionName, gradeLevel, subject?, schoolYear?, notes? }
GET    /api/curriculum/:id              a plan with its topics (ordered)
PUT    /api/curriculum/:id              update plan meta
DELETE /api/curriculum/:id              delete a plan (topics cascade)
POST   /api/curriculum/:id/duplicate    clone into a new section { sectionName }
POST   /api/curriculum/:id/topics       add a topic     { title, ...optional fields }
PUT    /api/curriculum/topics/:topicId  update a topic  (partial — only sends changed fields)
DELETE /api/curriculum/topics/:topicId  delete a topic
POST   /api/curriculum/:id/reorder      persist order   { order: [topicId, ...] }
```

Dates are `YYYY-MM-DD` strings (straight from `<input type="date">`), or null.
Topic status is one of `not_started`, `in_progress`, `done`.

---

## Data model (two tables, created automatically)

`curriculum_plans` — id, user_id, section_name, grade_level, subject, school_year, notes, created_at
`curriculum_topics` — id, plan_id, title, description, standards, sort_order,
planned_start, planned_end, actual_start, actual_end, status, log, created_at

Both are created by `initSchema` on first mount; safe to call repeatedly.

---

## How it connects to classroom-gen

They share the same database and the same mounting pattern, so they sit side by side
cleanly. The natural next step (not built yet) is a small link from a topic to the
assignment generator — "generate assignments for this topic" — which would pre-fill
classroom-gen's subject/grade/topic from the plan. That's a one-way, additive hook;
nothing in either module has to change to add it later.
