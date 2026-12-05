import { prisma } from '../db.js';
import { now } from '../clock.js';
import { SLA, ESCALATABLE_STATUSES } from '../config.js';
import { loadHolidays } from '../holidays.js';
import { audit, updateGrievance, SYSTEM } from '../audit.js';
import { notify, companyUserIds } from '../notify.js';
import { deadlineFrom, istDateStr } from '../calendar.js';

// PURE: what happens next to a grievance whose deadline has passed.
// The new deadline counts from the MISSED deadline, not from "now", so the result does not depend on
// how often the sweep runs or how far the test clock jumped.
export function planNext(g, holidays) {
  if (g.level < 3) {
    const toLevel = g.level + 1;
    const { startDate, deadline } = deadlineFrom(g.currentDeadline, SLA[toLevel].resolve, holidays);
    return { type: 'escalate', fromLevel: g.level, toLevel, toOfficerId: g[`l${toLevel}OfficerId`], startDate, newDeadline: deadline };
  }
  return { type: 'breach', fromLevel: 3 };
}

// Escalate one grievance as far as the clock requires, in ONE transaction.
// Safe against: a restart in the middle, a second server, the sweep running twice.
//  1. SELECT ... FOR UPDATE SKIP LOCKED  -> only one process works on the row at a time
//  2. WHERE re-checks the deadline       -> a copy that arrives late finds nothing to do
//  3. UNIQUE (grievanceId, fromLevel)    -> even if 1 and 2 failed, the second insert is ignored
export async function escalateOne(db, id, at, holidays) {
  return db.$transaction(async (tx) => {
    const locked = await tx.$queryRaw`
      SELECT id FROM "Grievance"
      WHERE id = ${id}
        AND "breached" = false
        AND "status"::text IN ('SUBMITTED','ACKNOWLEDGED','UNDER_REVIEW','REOPENED')
        AND "currentDeadline" < ${at}
      FOR UPDATE SKIP LOCKED`;
    if (!locked.length) return 0;

    let g = await tx.grievance.findUnique({ where: { id } });
    let steps = 0;
    while (g.currentDeadline < at && !g.breached && ESCALATABLE_STATUSES.includes(g.status)) {
      const plan = planNext(g, holidays);
      const inserted = await tx.escalation.createMany({
        data: [{
          grievanceId: g.id,
          fromLevel: plan.fromLevel,
          toLevel: plan.type === 'escalate' ? plan.toLevel : null,
          fromOfficerId: g.currentOfficerId,
          toOfficerId: plan.type === 'escalate' ? plan.toOfficerId : null,
          missedDeadline: g.currentDeadline,
          clockAt: at,
        }],
        skipDuplicates: true,
      });
      if (inserted.count === 0) break; // this level was already escalated by someone else

      const companyIds = await companyUserIds(tx, g.companyId);
      if (plan.type === 'escalate') {
        const next = await updateGrievance(
          tx,
          g,
          {
            level: plan.toLevel,
            currentOfficerId: plan.toOfficerId,
            levelStartedAt: g.currentDeadline,
            slaStartDate: plan.startDate,
            originalDeadline: plan.newDeadline,
            currentDeadline: plan.newDeadline,
            pausedWorkingDays: 0,
          },
          { actor: SYSTEM, action: `escalated_to_level_${plan.toLevel}`, at },
        );
        await notify(tx, {
          grievanceId: g.id,
          recipientIds: [...companyIds, plan.toOfficerId, g.currentOfficerId],
          at,
          subject: `Grievance ${g.number} escalated to Level ${plan.toLevel}`,
          body: `The deadline for ${g.number} (${istDateStr(g.currentDeadline)}) was missed. It moved to Level ${plan.toLevel}. New deadline: ${istDateStr(plan.newDeadline)}.`,
        });
        g = next;
      } else {
        const next = await updateGrievance(tx, g, { breached: true, breachedAt: at }, { actor: SYSTEM, action: 'breached', at });
        await notify(tx, {
          grievanceId: g.id,
          recipientIds: [...companyIds, g.currentOfficerId],
          at,
          subject: `Grievance ${g.number} BREACHED`,
          body: `${g.number} missed the Level 3 deadline (${istDateStr(g.currentDeadline)}) and is marked Breached.`,
        });
        g = next;
      }
      steps++;
    }
    return steps;
  }, { timeout: 20000 });
}

export async function runEscalationSweep(db = prisma, atOverride) {
  const at = atOverride ?? (await now(db));
  const holidays = await loadHolidays(db);
  const due = await db.grievance.findMany({
    where: { breached: false, status: { in: ESCALATABLE_STATUSES }, currentDeadline: { lt: at } },
    select: { id: true },
    orderBy: { currentDeadline: 'asc' },
  });
  let escalations = 0;
  for (const { id } of due) escalations += await escalateOne(db, id, at, holidays);
  return { checked: due.length, escalations, at };
}

// Resolved with no reply for 10 working days -> closes on its own.
export async function runAutoClose(db = prisma, atOverride) {
  const at = atOverride ?? (await now(db));
  const due = await db.grievance.findMany({ where: { status: 'RESOLVED', autoCloseAt: { lt: at } }, select: { id: true } });
  let closed = 0;
  for (const { id } of due) {
    closed += await db.$transaction(async (tx) => {
      const locked = await tx.$queryRaw`
        SELECT id FROM "Grievance" WHERE id = ${id} AND "status"::text = 'RESOLVED' AND "autoCloseAt" < ${at} FOR UPDATE SKIP LOCKED`;
      if (!locked.length) return 0;
      const g = await tx.grievance.findUnique({ where: { id } });
      await updateGrievance(tx, g, { status: 'CLOSED', closedAt: at }, { actor: SYSTEM, action: 'auto_closed', at });
      await notify(tx, { grievanceId: g.id, recipientIds: [...(await companyUserIds(tx, g.companyId)), g.currentOfficerId], at, subject: `Grievance ${g.number} closed`, body: `${g.number} closed on its own: no reply for 10 working days after resolution.` });
      return 1;
    });
  }
  return { closed, at };
}

// "Sends" the pending emails (no real email is needed: the outbox row is marked sent).
export async function dispatchOutbox(db = prisma, atOverride) {
  const at = atOverride ?? (await now(db));
  const res = await db.notification.updateMany({ where: { channel: 'EMAIL', sentAt: null }, data: { sentAt: at } });
  return { sent: res.count };
}
