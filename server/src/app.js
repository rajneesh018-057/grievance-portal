import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { ZodError } from 'zod';
import { config } from './config.js';
import { HttpError } from './errors.js';
import authRoutes from './routes/auth.js';
import metaRoutes from './routes/meta.js';
import grievanceRoutes from './routes/grievances.js';
import officerRoutes from './routes/officer.js';
import notificationRoutes from './routes/notifications.js';
import dashboardRoutes from './routes/dashboard.js';
import adminRoutes from './routes/admin.js';

export function createApp() {
  const app = express();
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: config.clientOrigin.split(','), credentials: false }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRoutes);
  app.use('/api/meta', metaRoutes);
  app.use('/api/grievances', grievanceRoutes);
  app.use('/api/officer', officerRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api', dashboardRoutes); // /api/dashboard, /api/export/register.xlsx
  app.use('/api/admin', adminRoutes);

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  // One error shape for the whole API: { error: string, details?: any }
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, details: err.details });
    if (err instanceof ZodError) {
      const first = err.issues[0];
      return res.status(400).json({ error: first ? `${first.path.join('.') || 'input'}: ${first.message}` : 'Invalid input', details: err.issues });
    }
    if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File is too large (10 MB max)' });
    if (err?.name === 'MulterError') return res.status(400).json({ error: err.message });
    if (err?.code === 'P2002') return res.status(409).json({ error: 'That value already exists' });
    if (err?.code === 'P2025') return res.status(404).json({ error: 'Not found' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server' });
  });
  return app;
}
