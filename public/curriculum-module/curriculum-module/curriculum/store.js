// store.js
// Persists curriculum plans and their topics. Same node:sqlite style as the rest of
// TeacherHub: pass in your existing DatabaseSync instance and call initSchema once.

import { randomUUID } from 'node:crypto';

export function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS curriculum_plans (
      id           TEXT PRIMARY KEY,
      user_id      TEXT,
      section_name TEXT NOT NULL,
      grade_level  TEXT NOT NULL,
      subject      TEXT,
      school_year  TEXT,
      notes        TEXT,
      created_at   TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS curriculum_topics (
      id            TEXT PRIMARY KEY,
      plan_id       TEXT NOT NULL,
      title         TEXT NOT NULL,
      description   TEXT,
      standards     TEXT,
      sort_order    INTEGER NOT NULL DEFAULT 0,
      planned_start TEXT,
      planned_end   TEXT,
      actual_start  TEXT,
      actual_end    TEXT,
      status        TEXT NOT NULL DEFAULT 'not_started',
      log           TEXT,
      created_at    TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_topics_plan ON curriculum_topics(plan_id, sort_order);
  `);
}

const now = () => new Date().toISOString();

// ---- plans ----
export function createPlan(db, { userId = null, sectionName, gradeLevel, subject = null, schoolYear = null, notes = null }) {
  const id = randomUUID();
  db.prepare(
    `INSERT INTO curriculum_plans (id, user_id, section_name, grade_level, subject, school_year, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, userId, sectionName, gradeLevel, subject, schoolYear, notes, now());
  return getPlan(db, id);
}

export function listPlans(db, userId = null) {
  const sql = userId
    ? `SELECT p.*, (SELECT COUNT(*) FROM curriculum_topics t WHERE t.plan_id = p.id) AS topic_count
         FROM curriculum_plans p WHERE p.user_id = ? ORDER BY p.created_at DESC`
    : `SELECT p.*, (SELECT COUNT(*) FROM curriculum_topics t WHERE t.plan_id = p.id) AS topic_count
         FROM curriculum_plans p ORDER BY p.created_at DESC`;
  const stmt = db.prepare(sql);
  const rows = userId ? stmt.all(userId) : stmt.all();
  return rows.map(planRow);
}

export function getPlan(db, id) {
  const row = db.prepare(`SELECT * FROM curriculum_plans WHERE id = ?`).get(id);
  if (!row) return null;
  const plan = planRow(row);
  plan.topics = db.prepare(`SELECT * FROM curriculum_topics WHERE plan_id = ? ORDER BY sort_order, created_at`)
    .all(id).map(topicRow);
  return plan;
}

export function updatePlan(db, id, { sectionName, gradeLevel, subject, schoolYear, notes }) {
  const p = db.prepare(`SELECT * FROM curriculum_plans WHERE id = ?`).get(id);
  if (!p) return null;
  db.prepare(
    `UPDATE curriculum_plans SET section_name = ?, grade_level = ?, subject = ?, school_year = ?, notes = ? WHERE id = ?`
  ).run(
    sectionName ?? p.section_name, gradeLevel ?? p.grade_level,
    subject ?? p.subject, schoolYear ?? p.school_year, notes ?? p.notes, id
  );
  return getPlan(db, id);
}

export function deletePlan(db, id) {
  db.prepare(`DELETE FROM curriculum_topics WHERE plan_id = ?`).run(id);
  db.prepare(`DELETE FROM curriculum_plans WHERE id = ?`).run(id);
  return { deleted: true };
}

// Clone a whole plan (and its topics) into a NEW section. Actual-taught data is
// intentionally NOT copied — a fresh section starts with the plan, not the history.
export function duplicatePlan(db, id, { userId = null, sectionName }) {
  const src = getPlan(db, id);
  if (!src) return null;
  const newPlan = createPlan(db, {
    userId,
    sectionName: sectionName || `${src.sectionName} (copy)`,
    gradeLevel: src.gradeLevel,
    subject: src.subject,
    schoolYear: src.schoolYear,
    notes: src.notes,
  });
  for (const t of src.topics) {
    addTopic(db, newPlan.id, {
      title: t.title, description: t.description, standards: t.standards,
      plannedStart: t.plannedStart, plannedEnd: t.plannedEnd,
      // reset actuals + status for the new section
      actualStart: null, actualEnd: null, status: 'not_started', log: null,
      sortOrder: t.sortOrder,
    });
  }
  return getPlan(db, newPlan.id);
}

// ---- topics ----
export function addTopic(db, planId, t = {}) {
  const id = randomUUID();
  let order = t.sortOrder;
  if (order == null) {
    const max = db.prepare(`SELECT MAX(sort_order) AS m FROM curriculum_topics WHERE plan_id = ?`).get(planId);
    order = (max?.m ?? -1) + 1;
  }
  db.prepare(
    `INSERT INTO curriculum_topics
       (id, plan_id, title, description, standards, sort_order, planned_start, planned_end, actual_start, actual_end, status, log, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id, planId, t.title, t.description ?? null, t.standards ?? null, order,
    t.plannedStart ?? null, t.plannedEnd ?? null, t.actualStart ?? null, t.actualEnd ?? null,
    t.status ?? 'not_started', t.log ?? null, now()
  );
  return getTopic(db, id);
}

export function getTopic(db, id) {
  const row = db.prepare(`SELECT * FROM curriculum_topics WHERE id = ?`).get(id);
  return row ? topicRow(row) : null;
}

export function updateTopic(db, id, t) {
  const cur = db.prepare(`SELECT * FROM curriculum_topics WHERE id = ?`).get(id);
  if (!cur) return null;
  const pick = (val, col) => (val === undefined ? cur[col] : val);
  db.prepare(
    `UPDATE curriculum_topics SET
       title = ?, description = ?, standards = ?, sort_order = ?,
       planned_start = ?, planned_end = ?, actual_start = ?, actual_end = ?,
       status = ?, log = ?
     WHERE id = ?`
  ).run(
    pick(t.title, 'title'), pick(t.description, 'description'), pick(t.standards, 'standards'),
    pick(t.sortOrder, 'sort_order'),
    pick(t.plannedStart, 'planned_start'), pick(t.plannedEnd, 'planned_end'),
    pick(t.actualStart, 'actual_start'), pick(t.actualEnd, 'actual_end'),
    pick(t.status, 'status'), pick(t.log, 'log'), id
  );
  return getTopic(db, id);
}

export function deleteTopic(db, id) {
  db.prepare(`DELETE FROM curriculum_topics WHERE id = ?`).run(id);
  return { deleted: true };
}

// Persist a new ordering. `order` is an array of topic ids in the desired sequence.
export function reorderTopics(db, planId, order = []) {
  const upd = db.prepare(`UPDATE curriculum_topics SET sort_order = ? WHERE id = ? AND plan_id = ?`);
  order.forEach((topicId, i) => upd.run(i, topicId, planId));
  return getPlan(db, planId);
}

// ---- row mappers (snake_case DB -> camelCase API) ----
function planRow(r) {
  return {
    id: r.id, userId: r.user_id, sectionName: r.section_name, gradeLevel: r.grade_level,
    subject: r.subject, schoolYear: r.school_year, notes: r.notes,
    topicCount: r.topic_count, createdAt: r.created_at,
  };
}
function topicRow(r) {
  return {
    id: r.id, planId: r.plan_id, title: r.title, description: r.description, standards: r.standards,
    sortOrder: r.sort_order, plannedStart: r.planned_start, plannedEnd: r.planned_end,
    actualStart: r.actual_start, actualEnd: r.actual_end, status: r.status, log: r.log,
    createdAt: r.created_at,
  };
}
