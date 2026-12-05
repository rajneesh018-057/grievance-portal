// Background worker (BullMQ + Redis). Run it as its own process:  npm run worker
// It runs the escalation sweep, the auto-close sweep and the outbox dispatch on a schedule,
// even if nobody opens the app. The schedules live in Redis, so a restart picks them up again.
import 'dotenv/config';
import { fileURLToPath } from 'node:url';
import { Worker } from 'bullmq';
import { config } from './src/config.js';
import { prisma } from './src/db.js';
import { QUEUE_NAME, ensureSchedulers, getQueue, makeConnection } from './src/queue.js';
import { dispatchOutbox, runAutoClose, runEscalationSweep } from './src/services/escalationService.js';

export async function processJob(job) {
  switch (job.name) {
    case 'escalation-sweep': return runEscalationSweep(prisma);
    case 'autoclose-sweep': return runAutoClose(prisma);
    case 'outbox-dispatch': return dispatchOutbox(prisma);
    default: throw new Error(`Unknown job ${job.name}`);
  }
}

export async function startWorker() {
  await ensureSchedulers(getQueue());
  const worker = new Worker(QUEUE_NAME, processJob, { connection: makeConnection(), concurrency: 1 });
  worker.on('completed', (job, result) => {
    if (result?.escalations || result?.closed) console.log(`[worker] ${job.name}:`, JSON.stringify(result));
  });
  worker.on('failed', (job, err) => console.error(`[worker] ${job?.name} failed:`, err.message));
  console.log(`[worker] running. Sweeping every ${config.sweepEveryMs} ms`);
  return worker;
}

// Start when run directly (node worker.js), not when imported by server.js
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const worker = await startWorker();
  const stop = async () => { await worker.close(); await prisma.$disconnect().catch(() => {}); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
