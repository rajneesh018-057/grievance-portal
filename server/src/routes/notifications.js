import { Router } from 'express';
import { prisma } from '../db.js';
import { HttpError, wrap } from '../errors.js';
import { authenticate } from '../middleware/auth.js';
import { now } from '../clock.js';

const router = Router();
router.use(authenticate);

// The outbox. Everyone sees their own messages. Admin can see the whole outbox with ?all=true.
router.get('/', wrap(async (req, res) => {
  const all = req.user.role === 'ADMIN' && req.query.all === 'true';
  const channel = ['EMAIL', 'IN_APP'].includes(req.query.channel) ? req.query.channel : undefined;
  const rows = await prisma.notification.findMany({
    where: { ...(all ? {} : { recipientId: req.user.id }), ...(channel ? { channel } : {}) },
    include: { grievance: { select: { id: true, number: true } }, recipient: { select: { name: true, email: true } } },
    orderBy: { createdAt: 'desc' },
    take: 300,
  });
  res.json({
    notifications: rows.map((n) => ({
      id: n.id, channel: n.channel, subject: n.subject, body: n.body, createdAt: n.createdAt, sentAt: n.sentAt, readAt: n.readAt,
      grievance: n.grievance, ...(all ? { recipient: n.recipient } : {}),
    })),
    unread: rows.filter((n) => n.channel === 'IN_APP' && !n.readAt && n.recipient && !all).length,
  });
}));

router.post('/read-all', wrap(async (req, res) => {
  await prisma.notification.updateMany({ where: { recipientId: req.user.id, readAt: null }, data: { readAt: await now() } });
  res.json({ ok: true });
}));

router.post('/:id/read', wrap(async (req, res) => {
  const n = await prisma.notification.findUnique({ where: { id: req.params.id } });
  if (!n || n.recipientId !== req.user.id) throw new HttpError(404, 'Not found');
  await prisma.notification.update({ where: { id: n.id }, data: { readAt: await now() } });
  res.json({ ok: true });
}));

export default router;
