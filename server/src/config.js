import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const config = {
  port: Number(process.env.PORT || 4000),
  jwtSecret: process.env.JWT_SECRET || 'dev-secret-change-me',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  redisUrl: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
  // The test clock only works in dev mode. In production the offset is ignored.
  devMode: (process.env.DEV_MODE ?? (process.env.NODE_ENV === 'production' ? 'false' : 'true')) === 'true',
  sweepEveryMs: Number(process.env.SWEEP_EVERY_MS || 30000),
  uploadDir: process.env.UPLOAD_DIR || path.join(serverRoot, 'uploads'),
};

// SLA rules (working days)
export const SLA = {
  1: { ack: 2, resolve: 7 },
  2: { resolve: 5 },
  3: { resolve: 5 },
};
export const AUTO_CLOSE_WORKING_DAYS = 10; // resolved, no reply -> closes on its own
export const DUPLICATE_WINDOW_DAYS = 30;
export const DUPLICATE_THRESHOLD = 0.5;
export const OPEN_STATUSES = ['SUBMITTED', 'ACKNOWLEDGED', 'UNDER_REVIEW', 'AWAITING_CONTRACTOR', 'REOPENED'];
// Statuses where the SLA clock is running and escalation can happen
export const ESCALATABLE_STATUSES = ['SUBMITTED', 'ACKNOWLEDGED', 'UNDER_REVIEW', 'REOPENED'];
