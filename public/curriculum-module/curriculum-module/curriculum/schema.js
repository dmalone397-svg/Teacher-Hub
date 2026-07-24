// schema.js
// The canonical shapes for the curriculum planner: a PLAN (one per section) that
// owns an ordered list of TOPICS. Topics carry a planned window and an actual
// window so the app can show "what I planned vs. what I actually taught".
//
// Standards are deliberately a single optional free-text field on a topic — not a
// subsystem. You can wire a standards library in later without touching this shape.

export const TOPIC_STATUSES = ['not_started', 'in_progress', 'done'];

// A YYYY-MM-DD string, or null. (Matches an <input type="date"> value.)
function isDateOrNull(v) {
  if (v == null || v === '') return true;
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
}

export function validatePlan(plan) {
  const errors = [];
  if (!plan || typeof plan !== 'object') return { ok: false, errors: ['plan is not an object'] };
  if (!plan.sectionName?.trim()) errors.push('sectionName is required (e.g. "6th Grade Tech — Period 3")');
  if (!plan.gradeLevel?.trim()) errors.push('gradeLevel is required');
  // subject, schoolYear, notes are all optional.
  return { ok: errors.length === 0, errors };
}

export function validateTopic(topic) {
  const errors = [];
  if (!topic || typeof topic !== 'object') return { ok: false, errors: ['topic is not an object'] };
  if (!topic.title?.trim()) errors.push('title is required');
  if (topic.status != null && !TOPIC_STATUSES.includes(topic.status)) {
    errors.push(`status must be one of: ${TOPIC_STATUSES.join(', ')}`);
  }
  for (const f of ['plannedStart', 'plannedEnd', 'actualStart', 'actualEnd']) {
    if (!isDateOrNull(topic[f])) errors.push(`${f} must be a YYYY-MM-DD date or empty`);
  }
  // planned end should not precede planned start when both are set
  if (topic.plannedStart && topic.plannedEnd && topic.plannedEnd < topic.plannedStart) {
    errors.push('plannedEnd is before plannedStart');
  }
  if (topic.actualStart && topic.actualEnd && topic.actualEnd < topic.actualStart) {
    errors.push('actualEnd is before actualStart');
  }
  return { ok: errors.length === 0, errors };
}

// Pure helper (used by the UI too, conceptually): how far actual drifted from plan.
// Returns { label, tone } where tone is 'ok' | 'warn' | 'muted'. Kept dependency-free
// and null-safe so it never throws on partially filled topics.
export function pacingVariance(topic, today = new Date()) {
  const t = (s) => (s ? new Date(s + 'T00:00:00') : null);
  const ps = t(topic.plannedStart), pe = t(topic.plannedEnd);
  const as = t(topic.actualStart), ae = t(topic.actualEnd);
  const day = 24 * 60 * 60 * 1000;
  const days = (a, b) => Math.round((a - b) / day);

  if (topic.status === 'done') {
    if (pe && ae) {
      const d = days(ae, pe);
      if (d > 0) return { label: `finished ${d} day${d === 1 ? '' : 's'} late`, tone: 'warn' };
      if (d < 0) return { label: `finished ${-d} day${d === -1 ? '' : 's'} early`, tone: 'ok' };
      return { label: 'finished on plan', tone: 'ok' };
    }
    return { label: 'done', tone: 'ok' };
  }

  if (topic.status === 'in_progress') {
    if (ps && as) {
      const d = days(as, ps);
      if (d > 0) return { label: `started ${d} day${d === 1 ? '' : 's'} late`, tone: 'warn' };
      if (d < 0) return { label: `started ${-d} day${d === -1 ? '' : 's'} early`, tone: 'ok' };
    }
    return { label: 'in progress', tone: 'muted' };
  }

  // not started: is it already overdue to have begun?
  if (ps && today > ps) {
    const d = days(today, ps);
    return { label: `${d} day${d === 1 ? '' : 's'} behind (not started)`, tone: 'warn' };
  }
  return { label: 'not started', tone: 'muted' };
}
