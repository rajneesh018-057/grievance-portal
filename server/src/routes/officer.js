import { Router } from 'express';
import fs from 'node:fs';
import { z } from 'zod';
import { prisma } from '../db.js';
import { HttpError, wrap } from '../errors.js';
import { authenticate, requireRole, STAFF } from '../middleware/auth.js';
import { internalUpload, uploadPath } from '../uploads.js';
import * as svc from '../services/grievanceService.js';
import { noteView } from '../serializers.js';

// Everything officer-only lives under /api/officer. A contractor token is rejected at the router level (403),
// and the data is in separate tables, so no contractor-facing query can ever reach it.
const router = Router();
router.use(authenticate, requireRole(...STAFF));

router.get('/grievances/:id/notes', wrap(async (req, res) => {
  const g = await prisma.grievance.findUnique({ where: { id: req.params.id } });
  svc.assertAccess(g, req.user);
  const notes = await prisma.internalNote.findMany({ where: { grievanceId: g.id }, include: { attachments: true }, orderBy: { createdAt: 'asc' } });
  res.json({ notes: notes.map(noteView) });
}));

router.post('/grievances/:id/notes', internalUpload.array('files', 5), wrap(async (req, res) => {
  const { body } = z.object({ body: z.string().trim().min(2, 'Write a note').max(5000) }).parse(req.body);
  const note = await svc.addInternalNote(req.user, req.params.id, body, req.files || []);
  res.status(201).json({ note: { id: note.id } });
}));

router.get('/internal-attachments/:attId/download', wrap(async (req, res) => {
  const a = await prisma.internalAttachment.findUnique({ where: { id: req.params.attId } });
  if (!a) throw new HttpError(404, 'File not found');
  const g = await prisma.grievance.findUnique({ where: { id: a.grievanceId } });
  svc.assertAccess(g, req.user);
  const p = uploadPath('internal', a.storedName);
  if (!fs.existsSync(p)) throw new HttpError(404, 'File not found');
  res.download(p, a.fileName);
}));

export default router;
