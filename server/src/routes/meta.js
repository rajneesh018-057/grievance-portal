import { Router } from 'express';
import { prisma } from '../db.js';
import { wrap } from '../errors.js';
import { authenticate } from '../middleware/auth.js';
import { now } from '../clock.js';
import { config, SLA, AUTO_CLOSE_WORKING_DAYS } from '../config.js';

const router = Router();
router.use(authenticate);

export const CATEGORY_LABELS = {
  PAYMENT_DELAY: 'Payment delay',
  RFI_INSPECTION_DELAY: 'RFI or inspection delay',
  DRAWING_APPROVAL_DELAY: 'Drawing approval delay',
  LAND_SITE_HINDRANCE: 'Land or site hindrance',
  UTILITY_SHIFTING: 'Utility shifting',
  EXTENSION_OF_TIME: 'Extension of time',
  OTHER: 'Other',
};

router.get('/', wrap(async (_req, res) => {
  const [packages, serverNow] = await Promise.all([prisma.package.findMany({ orderBy: { name: 'asc' } }), now()]);
  res.json({
    packages,
    categories: Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label })),
    sla: { ...SLA, autoCloseWorkingDays: AUTO_CLOSE_WORKING_DAYS },
    devMode: config.devMode,
    serverNow,
  });
}));

export default router;
