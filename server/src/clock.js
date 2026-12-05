// The ONLY place in the code base that reads the real system time for business logic.
// The test clock is an offset from the real clock stored in the database, so the API,
// the worker and a second copy of the server all agree. In production the offset is ignored.
import { prisma } from './db.js';
import { config } from './config.js';

export async function getOffsetMs(db = prisma) {
  if (!config.devMode) return 0;
  const row = await db.clockState.findUnique({ where: { id: 1 } });
  return row ? Number(row.offsetMs) : 0;
}

export async function now(db = prisma) {
  return new Date(Date.now() + (await getOffsetMs(db)));
}

async function saveOffset(offsetMs, db) {
  await db.clockState.upsert({
    where: { id: 1 },
    update: { offsetMs: BigInt(Math.round(offsetMs)) },
    create: { id: 1, offsetMs: BigInt(Math.round(offsetMs)) },
  });
}

// Set the server time to `target` (a Date). It keeps ticking forward from there.
export async function setNow(target, db = prisma) {
  await saveOffset(target.getTime() - Date.now(), db);
  return now(db);
}
export async function jumpBy(ms, db = prisma) {
  await saveOffset((await getOffsetMs(db)) + ms, db);
  return now(db);
}
export async function resetClock(db = prisma) {
  await saveOffset(0, db);
  return now(db);
}
