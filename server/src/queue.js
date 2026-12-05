import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { config } from './config.js';

export const QUEUE_NAME = 'grievance-sla';

export function makeConnection() {
  const c = new IORedis(config.redisUrl, { maxRetriesPerRequest: null });
  c.on('error', (e) => console.error('[redis]', e.message));
  return c;
}

let queue;
export function getQueue() {
  if (!queue) queue = new Queue(QUEUE_NAME, { connection: makeConnection() });
  return queue;
}

// Repeatable jobs live in Redis, so they survive a server restart. A fixed scheduler id means
// starting the worker twice (or two servers) never creates a second schedule.
export async function ensureSchedulers(q = getQueue()) {
  await q.upsertJobScheduler('escalation-sweep-every', { every: config.sweepEveryMs }, { name: 'escalation-sweep', data: {} });
  await q.upsertJobScheduler('autoclose-sweep-every', { every: Math.max(config.sweepEveryMs, 60000) }, { name: 'autoclose-sweep', data: {} });
  await q.upsertJobScheduler('outbox-dispatch-every', { every: Math.max(config.sweepEveryMs, 30000) }, { name: 'outbox-dispatch', data: {} });
}

// Used after the test clock moves: do not wait for the next tick.
export async function enqueueSweepNow() {
  try {
    const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('redis timeout')), 1500));
    await Promise.race([getQueue().add('escalation-sweep', {}, { removeOnComplete: true, removeOnFail: 50 }), timeout]);
    await Promise.race([getQueue().add('autoclose-sweep', {}, { removeOnComplete: true, removeOnFail: 50 }), timeout]);
    return true;
  } catch (e) {
    console.error('[queue] could not enqueue sweep:', e.message);
    return false;
  }
}

export async function closeQueue() {
  if (queue) {
    await queue.close().catch(() => {});
    queue = undefined;
  }
}
