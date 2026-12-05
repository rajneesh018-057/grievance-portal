import { Router } from 'express';
import fs from 'node:fs';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import { prisma } from '../db.js';
import { HttpError, wrap } from '../errors.js';
import { authenticate, STAFF } from '../middleware/auth.js';
import { now } from '../clock.js';
import { publicUpload, uploadPath } from '../uploads.js';
import * as svc from '../services/grievanceService.js';
import { grievanceView, replyView, attachmentView, auditView } from '../serializers.js';
import { CATEGORY_LABELS } from './meta.js';
import { istDateStr } from '../calendar.js';

const router = Router();
router.use(authenticate);

const CATEGORIES = Object.keys(CATEGORY_LABELS);
const optionalNumber = z.preprocess((v) => (v === '' || v == null ? undefined : v), z.coerce.number().nonnegative().max(1e12).optional());
const optionalText = z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().max(200).optional());

const createSchema = z.object({
  packageId: z.string().min(1),
  category: z.enum(CATEGORIES),
  subject: z.string().trim().min(5, 'Subject needs at least 5 characters').max(200),
  description: z.string().trim().min(10, 'Please describe the grievance (at least 10 characters)').max(5000),
  amount: optionalNumber,
  refNumber: optionalText,
  linkedGrievanceId: optionalText,
});
const messageSchema = z.object({ message: z.string().trim().min(2, 'Write a message').max(5000) });

const scopeFor = (user) => {
  if (user.role === 'CONTRACTOR') return { companyId: user.companyId };
  if (user.role === 'ADMIN') return {};
  return { OR: [{ l1OfficerId: user.id }, { l2OfficerId: user.id }, { l3OfficerId: user.id }] };
};

async function nameMap(ids) {
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(ids.filter(Boolean))] } }, select: { id: true, name: true, designation: true } });
  return Object.fromEntries(users.map((u) => [u.id, u]));
}

router.get('/', wrap(async (req, res) => {
  const q = z.object({
    status: z.string().optional(),
    category: z.string().optional(),
    level: z.coerce.number().int().min(1).max(3).optional(),
    breached: z.enum(['true', 'false']).optional(),
    q: z.string().optional(),
  }).parse(req.query);
  const where = { AND: [scopeFor(req.user)] };
  if (q.status) where.AND.push({ status: q.status });
  if (q.category) where.AND.push({ category: q.category });
  if (q.level) where.AND.push({ level: q.level });
  if (q.breached) where.AND.push({ breached: q.breached === 'true' });
  if (q.q) where.AND.push({ OR: [{ subject: { contains: q.q, mode: 'insensitive' } }, { number: { contains: q.q, mode: 'insensitive' } }] });
  const [rows, at] = await Promise.all([
    prisma.grievance.findMany({ where, include: { company: true, package: true }, orderBy: { raisedAt: 'desc' }, take: 500 }),
    now(),
  ]);
  const names = await nameMap(rows.map((g) => g.currentOfficerId));
  const staff = STAFF.includes(req.user.role);
  res.json({ serverNow: at, grievances: rows.map((g) => grievanceView(g, { names, staff, now: at })) });
}));

router.get('/duplicates', wrap(async (req, res) => {
  if (req.user.role !== 'CONTRACTOR') throw new HttpError(403, 'Only contractors raise grievances');
  const { packageId, category, subject } = z.object({ packageId: z.string().min(1), category: z.enum(CATEGORIES), subject: z.string().min(3) }).parse(req.query);
  res.json({ duplicates: await svc.findDuplicates(req.user, { packageId, category, subject }) });
}));

router.post('/', publicUpload.array('files', 5), wrap(async (req, res) => {
  const input = createSchema.parse(req.body);
  const g = await svc.createGrievance(req.user, input, req.files || []);
  res.status(201).json({ grievance: { id: g.id, number: g.number, status: g.status, currentDeadline: g.currentDeadline, originalDeadline: g.originalDeadline, ackDueAt: g.ackDueAt } });
}));

router.get('/:id', wrap(async (req, res) => {
  const g = await prisma.grievance.findUnique({ where: { id: req.params.id }, include: { company: true, package: true } });
  svc.assertAccess(g, req.user);
  const staff = STAFF.includes(req.user.role);
  const at = await now();
  const [replies, initialAttachments, timeline, escalations, linked] = await Promise.all([
    prisma.reply.findMany({ where: { grievanceId: g.id }, include: { attachments: true }, orderBy: { createdAt: 'asc' } }),
    prisma.attachment.findMany({ where: { grievanceId: g.id, replyId: null } }),
    // Contractors never see internal audit rows.
    prisma.auditLog.findMany({ where: { grievanceId: g.id, ...(staff ? {} : { internal: false }) }, orderBy: { at: 'asc' } }),
    prisma.escalation.findMany({ where: { grievanceId: g.id }, orderBy: { fromLevel: 'asc' } }),
    g.linkedGrievanceId ? prisma.grievance.findFirst({ where: { id: g.linkedGrievanceId, ...(staff ? {} : { companyId: req.user.companyId }) }, select: { id: true, number: true, subject: true, status: true } }) : null,
  ]);
  // Show officer names, not ids, in the history
  const idFields = timeline.filter((t) => t.field === 'currentOfficerId').flatMap((t) => [t.oldValue, t.newValue]);
  const names = await nameMap([g.currentOfficerId, g.l1OfficerId, g.l2OfficerId, g.l3OfficerId, ...idFields]);
  const nameOf = (v) => (v && names[v] ? names[v].name : v);
  res.json({
    grievance: grievanceView(g, { names, staff, now: at }),
    initialAttachments: initialAttachments.map(attachmentView),
    replies: replies.map(replyView),
    timeline: timeline.map((t) => auditView(t.field === 'currentOfficerId' ? { ...t, oldValue: nameOf(t.oldValue), newValue: nameOf(t.newValue) } : t)),
    escalations: escalations.map((e) => ({ fromLevel: e.fromLevel, toLevel: e.toLevel, missedDeadline: e.missedDeadline, at: e.clockAt })),
    linkedGrievance: linked,
    actions: svc.availableActions(g, req.user, at),
    serverNow: at,
  });
}));

// ---- actions ----
const act = (fn) => wrap(async (req, res) => {
  const g = await fn(req);
  res.json({ ok: true, status: g.status, currentDeadline: g.currentDeadline, originalDeadline: g.originalDeadline });
});

router.post('/:id/acknowledge', act((req) => svc.acknowledge(req.user, req.params.id)));
router.post('/:id/start-review', act((req) => svc.startReview(req.user, req.params.id)));
router.post('/:id/request-info', publicUpload.array('files', 5), act((req) => svc.requestInfo(req.user, req.params.id, messageSchema.parse(req.body).message, req.files || [])));
router.post('/:id/resolve', publicUpload.array('files', 5), act((req) => svc.resolve(req.user, req.params.id, messageSchema.parse(req.body).message, req.files || [])));
router.post('/:id/replies', publicUpload.array('files', 5), act((req) => svc.postReply(req.user, req.params.id, messageSchema.parse(req.body).message, req.files || [])));
router.post('/:id/accept', act((req) => svc.accept(req.user, req.params.id, z.object({ rating: z.coerce.number().int().min(1).max(5).optional(), comment: z.string().max(1000).optional() }).parse(req.body || {}))));
router.post('/:id/dispute', act((req) => svc.dispute(req.user, req.params.id, messageSchema.parse({ message: req.body?.reason ?? req.body?.message }).message)));

// ---- downloads ----
router.get('/:id/acknowledgement.pdf', wrap(async (req, res) => {
  const g = await prisma.grievance.findUnique({ where: { id: req.params.id }, include: { company: true, package: true } });
  svc.assertAccess(g, req.user);
  const doc = new PDFDocument({ size: 'A4', margin: 56 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="Acknowledgement-${g.number}.pdf"`);
  doc.pipe(res);
  doc.fontSize(18).text('Acknowledgement of Grievance', { align: 'center' }).moveDown(1.5);
  doc.fontSize(11);
  const line = (k, v) => doc.font('Helvetica-Bold').text(`${k}: `, { continued: true }).font('Helvetica').text(String(v ?? '-'));
  line('Grievance number', g.number);
  line('Contractor', g.company.name);
  line('Package', g.package.name);
  line('Category', CATEGORY_LABELS[g.category]);
  line('Subject', g.subject);
  line('Raised on (IST)', istDateStr(g.raisedAt));
  if (g.amount) line('Amount involved (INR)', g.amount);
  if (g.refNumber) line('Reference', g.refNumber);
  doc.moveDown().text('Your grievance has been registered and routed to the Level 1 officer. It will be tracked to closure with the following timeline:');
  doc.moveDown(0.5);
  line('Acknowledge by', g.ackDueAt ? istDateStr(g.ackDueAt) : '-');
  line('Resolve by (Level 1)', istDateStr(g.originalDeadline));
  doc.moveDown().text('If a deadline is missed, the grievance moves up to the next level automatically. Please quote the grievance number in all further correspondence.');
  doc.end();
}));

router.get('/attachments/:attId/download', wrap(async (req, res) => {
  const a = await prisma.attachment.findUnique({ where: { id: req.params.attId } });
  if (!a) throw new HttpError(404, 'File not found');
  const g = await prisma.grievance.findUnique({ where: { id: a.grievanceId } });
  svc.assertAccess(g, req.user);
  const p = uploadPath('public', a.storedName);
  if (!fs.existsSync(p)) throw new HttpError(404, 'File not found');
  res.download(p, a.fileName);
}));

export default router;
