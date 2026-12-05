// Entry point of the API server:  npm run dev   (or: node server.js)
// The background worker (BullMQ) is a separate process:  npm run worker
// Set START_WORKER=true to run the worker inside this process too (handy for a quick demo).
import 'dotenv/config';
import { createApp } from './src/app.js';
import { config } from './src/config.js';
import { prisma } from './src/db.js';

const app = createApp();
const server = app.listen(config.port, () => {
  console.log(`API listening on http://localhost:${config.port}  (dev mode: ${config.devMode})`);
});

if (process.env.START_WORKER === 'true') {
  const { startWorker } = await import('./worker.js');
  await startWorker();
}

const shutdown = async () => {
  server.close();
  await prisma.$disconnect().catch(() => {});
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
