import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../db.js';
import { HttpError, wrap } from '../errors.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../audit.js';
import { config } from '../config.js';
import { getOffsetMs, jumpBy, now, resetClock, setNow } from '../clock.js';
import { enqueueSweepNow } from '../queue.js';
import { dispatchOutbox, runAutoClose, runEscalationSweep } from '../services/escalationService.js';
import { userView } from '../serializers.js';
import { CATEGORY_LABELS } from './meta.js';

const router = Router();
router.use(authenticate, requireRole('ADMIN'));
const CATEGORIES = Object.keys(CATEGORY_LABELS);
const need = (cond, msg, status = 422) => { if (!cond) throw new HttpError(status, msg); };

// ---- users, companies, packages ----
router.get('/users', wrap(async (_req, res) => {
  const users = await prisma.user.findMany({ include: { company: true }, orderBy: [{ role: 'asc' }, { name: 'asc' }] });
  res.json({ users: users.map(userView) });
}));

router.post('/users', wrap(async (req, res) => {
  const d = z.object({
    name: z.string().trim().min(2), email: z.string().email(), password: z.string().min(6),
    role: z.enum(['CONTRACTOR', 'L1', 'L2', 'L3', 'ADMIN']), designation: z.string().trim().optional(), companyId: z.string().optional(),
  }).parse(req.body);
  need(d.role !== 'CONTRACTOR' || d.companyId, 'A contractor user needs a company');
  const at = await now();
  const user = await prisma.$transaction(async (tx) => {
    const u = await tx.user.create({ data: { name: d.name, email: d.email.toLowerCase(), passwordHash: await bcrypt.hash(d.password, 10), role: d.role, designation: d.designation || null, companyId: d.role === 'CONTRACTOR' ? d.companyId : null }, include: { company: true } });
    await audit(tx, { entity: 'User', entityId: u.id, actor: req.user, action: 'user_created', newValue: `${u.email} (${u.role})`, at, internal: true });
    return u;
  });
  res.status(201).json({ user: userView(user) });
}));

router.patch('/users/:id', wrap(async (req, res) => {
  const d = z.object({ active: z.boolean().optional(), name: z.string().trim().min(2).optional(), designation: z.string().trim().optional(), password: z.string().min(6).optional() }).parse(req.body);
  const before = await prisma.user.findUnique({ where: { id: req.params.id } });
  need(before, 'User not found', 404);
  const at = await now();
  const data = { ...(d.active !== undefined && { active: d.active }), ...(d.name && { name: d.name }), ...(d.designation !== undefined && { designation: d.designation }), ...(d.password && { passwordHash: await bcrypt.hash(d.password, 10) }) };
  const u = await prisma.$transaction(async (tx) => {
    const updated = await tx.user.update({ where: { id: before.id }, data, include: { company: true } });
    for (const k of ['active', 'name', 'designation']) if (d[k] !== undefined && d[k] !== before[k]) await audit(tx, { entity: 'User', entityId: before.id, actor: req.user, action: 'user_updated', field: k, oldValue: before[k], newValue: d[k], at, internal: true });
    if (d.password) await audit(tx, { entity: 'User', entityId: before.id, actor: req.user, action: 'password_reset', at, internal: true });
    return updated;
  });
  res.json({ user: userView(u) });
}));

router.get('/companies', wrap(async (_req, res) => res.json({ companies: await prisma.company.findMany({ orderBy: { name: 'asc' } }) })));
router.post('/companies', wrap(async (req, res) => {
  const { name } = z.object({ name: z.string().trim().min(2) }).parse(req.body);
  res.status(201).json({ company: await prisma.company.create({ data: { name } }) });
}));
router.get('/packages', wrap(async (_req, res) => res.json({ packages: await prisma.package.findMany({ orderBy: { name: 'asc' } }) })));
router.post('/packages', wrap(async (req, res) => {
  const { name } = z.object({ name: z.string().trim().min(2) }).parse(req.body);
  res.status(201).json({ package: await prisma.package.create({ data: { name } }) });
}));

// ---- routing table ----
router.get('/routing', wrap(async (_req, res) => {
  const [rules, officers, packages] = await Promise.all([
    prisma.routingRule.findMany({ include: { package: true }, orderBy: [{ packageId: 'asc' }, { category: 'asc' }] }),
    prisma.user.findMany({ where: { role: { in: ['L1', 'L2', 'L3'] }, active: true }, select: { id: true, name: true, role: true, designation: true } }),
    prisma.package.findMany({ orderBy: { name: 'asc' } }),
  ]);
  res.json({ rules, officers, packages, categories: CATEGORIES });
}));

// A change applies only to NEW grievances: a grievance copies its officers when it is created.
router.put('/routing', wrap(async (req, res) => {
  const d = z.object({ category: z.enum(CATEGORIES), packageId: z.string().min(1), l1OfficerId: z.string(), l2OfficerId: z.string(), l3OfficerId: z.string() }).parse(req.body);
  const officers = await prisma.user.findMany({ where: { id: { in: [d.l1OfficerId, d.l2OfficerId, d.l3OfficerId] } } });
  const byId = Object.fromEntries(officers.map((o) => [o.id, o]));
  need(byId[d.l1OfficerId]?.role === 'L1', 'Level 1 must be a Level 1 officer');
  need(byId[d.l2OfficerId]?.role === 'L2', 'Level 2 must be a Level 2 officer');
  need(byId[d.l3OfficerId]?.role === 'L3', 'Level 3 must be a Level 3 officer');
  const at = await now();
  const rule = await prisma.$transaction(async (tx) => {
    const before = await tx.routingRule.findUnique({ where: { category_packageId: { category: d.category, packageId: d.packageId } } });
    const r = await tx.routingRule.upsert({
      where: { category_packageId: { category: d.category, packageId: d.packageId } },
      update: { l1OfficerId: d.l1OfficerId, l2OfficerId: d.l2OfficerId, l3OfficerId: d.l3OfficerId },
      create: d,
    });
    for (const k of ['l1OfficerId', 'l2OfficerId', 'l3OfficerId']) {
      if (before?.[k] !== r[k]) await audit(tx, { entity: 'RoutingRule', entityId: r.id, actor: req.user, action: 'routing_changed', field: `${d.category}/${d.packageId}/${k}`, oldValue: before?.[k] ?? null, newValue: r[k], at, internal: true });
    }
    return r;
  });
  res.json({ rule });
}));

// ---- holidays ----
router.get('/holidays', wrap(async (_req, res) => {
  const rows = await prisma.holiday.findMany({ orderBy: { date: 'asc' } });
  res.json({ holidays: rows.map((h) => ({ id: h.id, date: h.date.toISOString().slice(0, 10), name: h.name })) });
}));
router.post('/holidays', wrap(async (req, res) => {
  const d = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'), name: z.string().trim().min(2) }).parse(req.body);
  const at = await now();
  const h = await prisma.$transaction(async (tx) => {
    const created = await tx.holiday.create({ data: { date: new Date(`${d.date}T00:00:00Z`), name: d.name } });
    await audit(tx, { entity: 'Holiday', entityId: created.id, actor: req.user, action: 'holiday_added', newValue: `${d.date} ${d.name}`, at, internal: true });
    return created;
  });
  res.status(201).json({ holiday: { id: h.id, date: d.date, name: h.name } });
}));
router.delete('/holidays/:id', wrap(async (req, res) => {
  const at = await now();
  await prisma.$transaction(async (tx) => {
    const h = await tx.holiday.delete({ where: { id: req.params.id } });
    await audit(tx, { entity: 'Holiday', entityId: h.id, actor: req.user, action: 'holiday_removed', oldValue: `${h.date.toISOString().slice(0, 10)} ${h.name}`, at, internal: true });
  });
  res.json({ ok: true });
}));

// ---- test clock (dev mode only) ----
const devOnly = (_req, _res, next) => (config.devMode ? next() : next(new HttpError(403, 'The test clock is only available in dev mode')));

router.get('/clock', wrap(async (_req, res) => {
  res.json({ devMode: config.devMode, now: await now(), offsetMs: await getOffsetMs() });
}));

router.post('/clock', devOnly, wrap(async (req, res) => {
  const d = z.discriminatedUnion('mode', [
    z.object({ mode: z.literal('set'), at: z.string().min(10) }),
    z.object({ mode: z.literal('jump'), days: z.number().optional(), hours: z.number().optional() }),
    z.object({ mode: z.literal('reset') }),
  ]).parse(req.body);
  const before = await now();
  let after;
  if (d.mode === 'set') {
    const t = new Date(d.at);
    need(!Number.isNaN(t.getTime()), 'Invalid date/time. Use an ISO value such as 2026-12-11T17:00:00+05:30');
    after = await setNow(t);
  } else if (d.mode === 'jump') {
    after = await jumpBy((d.days ?? 0) * 86400000 + (d.hours ?? 0) * 3600000);
  } else {
    after = await resetClock();
  }
  await audit(prisma, { entity: 'Clock', actor: req.user, action: 'test_clock_changed', field: 'now', oldValue: before, newValue: after, at: after, internal: true });
  const queued = await enqueueSweepNow();
  res.json({ now: after, sweepQueued: queued });
}));

// Run the sweeps right now in this process (same code the worker runs; safe to run twice).
router.post('/run-sweep', wrap(async (_req, res) => {
  const escalation = await runEscalationSweep();
  const autoClose = await runAutoClose();
  const outbox = await dispatchOutbox();
  res.json({ escalation, autoClose, outbox });
}));

export default router;
