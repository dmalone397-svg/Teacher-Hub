// router.js
// Express router factory. Mount behind your existing auth middleware, exactly like
// classroom-gen:
//
//   import { createCurriculumRouter } from './curriculum/router.js';
//   app.use('/api/curriculum', requireAuth, createCurriculumRouter({ db, getUserId: (req) => req.user?.id }));
//
//   db        : your node:sqlite DatabaseSync instance (shared with the rest of TeacherHub)
//   getUserId : optional (req) => userId, to scope plans per teacher

import express from 'express';
import { validatePlan, validateTopic } from './schema.js';
import {
  initSchema, createPlan, listPlans, getPlan, updatePlan, deletePlan, duplicatePlan,
  addTopic, updateTopic, deleteTopic, reorderTopics,
} from './store.js';

export function createCurriculumRouter({ db, getUserId = () => null }) {
  initSchema(db);
  const router = express.Router();
  router.use(express.json({ limit: '1mb' }));

  // ---- plans ----
  router.get('/', (req, res) => {
    res.json({ plans: listPlans(db, getUserId(req)) });
  });

  router.post('/', (req, res) => {
    const { ok, errors } = validatePlan(req.body || {});
    if (!ok) return res.status(400).json({ error: 'invalid plan', details: errors });
    const plan = createPlan(db, { userId: getUserId(req), ...req.body });
    res.json({ plan });
  });

  router.get('/:id', (req, res) => {
    const plan = getPlan(db, req.params.id);
    if (!plan) return res.status(404).json({ error: 'not found' });
    res.json({ plan });
  });

  router.put('/:id', (req, res) => {
    const { ok, errors } = validatePlan({ ...getPlan(db, req.params.id), ...req.body });
    if (!ok) return res.status(400).json({ error: 'invalid plan', details: errors });
    const plan = updatePlan(db, req.params.id, req.body || {});
    if (!plan) return res.status(404).json({ error: 'not found' });
    res.json({ plan });
  });

  router.delete('/:id', (req, res) => {
    if (!getPlan(db, req.params.id)) return res.status(404).json({ error: 'not found' });
    res.json(deletePlan(db, req.params.id));
  });

  // Clone a plan into a new section (topics copied, actual-taught data reset).
  router.post('/:id/duplicate', (req, res) => {
    const plan = duplicatePlan(db, req.params.id, {
      userId: getUserId(req),
      sectionName: req.body?.sectionName,
    });
    if (!plan) return res.status(404).json({ error: 'not found' });
    res.json({ plan });
  });

  // ---- topics ----
  router.post('/:id/topics', (req, res) => {
    if (!getPlan(db, req.params.id)) return res.status(404).json({ error: 'plan not found' });
    const { ok, errors } = validateTopic(req.body || {});
    if (!ok) return res.status(400).json({ error: 'invalid topic', details: errors });
    res.json({ topic: addTopic(db, req.params.id, req.body) });
  });

  router.put('/topics/:topicId', (req, res) => {
    const { ok, errors } = validateTopic({ title: 'x', ...req.body }); // title optional on partial update
    if (!ok) return res.status(400).json({ error: 'invalid topic', details: errors });
    const topic = updateTopic(db, req.params.topicId, req.body || {});
    if (!topic) return res.status(404).json({ error: 'not found' });
    res.json({ topic });
  });

  router.delete('/topics/:topicId', (req, res) => {
    res.json(deleteTopic(db, req.params.topicId));
  });

  // Persist a reordering: body { order: [topicId, ...] }
  router.post('/:id/reorder', (req, res) => {
    if (!getPlan(db, req.params.id)) return res.status(404).json({ error: 'plan not found' });
    const plan = reorderTopics(db, req.params.id, req.body?.order || []);
    res.json({ plan });
  });

  return router;
}
