import { Router } from 'express';
import ExcelJS from 'exceljs';
import { prisma } from '../db.js';
import { wrap } from '../errors.js';
import { authenticate, requireRole, STAFF } from '../middleware/auth.js';
import { dashboard } from '../services/dashboardService.js';
import { CATEGORY_LABELS } from './meta.js';
import { istDateStr } from '../calendar.js';

const router = Router();
router.use(authenticate, requireRole(...STAFF));

router.get('/dashboard', wrap(async (_req, res) => res.json(await dashboard())));

// Register export. Only columns from the grievance row and the public thread: internal notes are not read here at all.
router.get('/export/register.xlsx', wrap(async (_req, res) => {
  const rows = await prisma.grievance.findMany({ include: { company: true, package: true }, orderBy: { seq: 'asc' } });
  const users = await prisma.user.findMany({ select: { id: true, name: true } });
  const name = Object.fromEntries(users.map((u) => [u.id, u.name]));
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Grievance register');
  ws.columns = [
    { header: 'Number', key: 'number', width: 16 }, { header: 'Contractor', key: 'company', width: 28 }, { header: 'Package', key: 'pkg', width: 24 },
    { header: 'Category', key: 'category', width: 24 }, { header: 'Subject', key: 'subject', width: 40 }, { header: 'Amount (INR)', key: 'amount', width: 16 },
    { header: 'Reference', key: 'ref', width: 16 }, { header: 'Status', key: 'status', width: 20 }, { header: 'Level', key: 'level', width: 8 },
    { header: 'Current officer', key: 'officer', width: 22 }, { header: 'Raised (IST date)', key: 'raised', width: 16 },
    { header: 'Original deadline', key: 'orig', width: 16 }, { header: 'Current deadline', key: 'curr', width: 16 }, { header: 'Breached', key: 'breached', width: 10 },
    { header: 'Reopened', key: 'reopened', width: 10 }, { header: 'Rating', key: 'rating', width: 8 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const g of rows) {
    ws.addRow({
      number: g.number, company: g.company.name, pkg: g.package.name, category: CATEGORY_LABELS[g.category], subject: g.subject,
      amount: g.amount ? Number(g.amount) : null, ref: g.refNumber, status: g.status, level: g.level, officer: name[g.currentOfficerId],
      raised: istDateStr(g.raisedAt), orig: istDateStr(g.originalDeadline), curr: istDateStr(g.currentDeadline), breached: g.breached ? 'Yes' : 'No',
      reopened: g.reopenCount, rating: g.rating,
    });
  }
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="grievance-register.xlsx"');
  await wb.xlsx.write(res);
  res.end();
}));

export default router;
