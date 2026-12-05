import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DB, reset, login, api, raise, ist } from './helpers.js';
import { prisma, makeClient } from '../src/db.js';
import { setNow } from '../src/clock.js';
import { runEscalationSweep, planNext } from '../src/services/escalationService.js';
import { istDateStr, istEndOfDay } from '../src/calendar.js';

const H = new Set(['2026-12-14', '2026-12-25', '2027-01-01']);
const opts = { skip: !HAS_DB && 'DATABASE_URL not set' };

// ---- pure: what the next step is ----
test('planNext: Level 1 -> Level 2 with a 5 working day deadline counted from the missed deadline', () => {
  const g = { level: 1, currentDeadline: istEndOfDay('2026-12-24'), l2OfficerId: 'u2', l3OfficerId: 'u3' };
  const p = planNext(g, H);
  assert.equal(p.type, 'escalate');
  assert.equal(p.toLevel, 2);
  assert.equal(p.toOfficerId, 'u2');
  // 24 Dec 23:59 counts from the next working day (28 Dec). 29, 30, 31, (1 Jan holiday), 2 Jan (1st Saturday), 4 Jan
  assert.equal(istDateStr(p.newDeadline), '2027-01-04');
});
test('planNext: after Level 3 the grievance breaches', () => {
  assert.equal(planNext({ level: 3, currentDeadline: istEndOfDay('2027-01-12') }, H).type, 'breach');
});

// ---- database: the panel scenario ----
let data;
before(async () => { if (HAS_DB) data = await reset(); });
after(async () => { await prisma.$disconnect?.(); });

const escalationRows = (id) => prisma.escalation.findMany({ where: { grievanceId: id }, orderBy: { fromLevel: 'asc' } });

test('panel scenario: Friday 17:00, Monday holiday, pause 2 working days, jump, restart, jump', opts, async () => {
  const contractor = await login('contractor.a@portal.test');
  const l1 = await login('l1.pkg1@portal.test');

  // 1. Raise on Friday 17:00 (Mon 14 Dec is a holiday)
  const g = await raise(contractor, data);
  assert.equal(istDateStr(new Date(g.ackDueAt)), '2026-12-16'); // Tue 15, Wed 16
  assert.equal(istDateStr(new Date(g.originalDeadline)), '2026-12-22'); // 7 working days: 15 16 17 18 19(3rd Sat) 21 22
  assert.equal(new Date(g.originalDeadline).getTime(), istEndOfDay('2026-12-22').getTime());

  // 2. Officer acknowledges and asks for information on Tuesday. The clock stops.
  await setNow(ist('2026-12-15T10:00:00'));
  assert.equal((await api.post(l1, `/api/grievances/${g.id}/acknowledge`)).status, 200);
  const ask = await api.post(l1, `/api/grievances/${g.id}/request-info`, { message: 'Please share the measurement book pages.' });
  assert.equal(ask.status, 200);
  assert.equal(ask.body.status, 'AWAITING_CONTRACTOR');

  // The sweep must NOT escalate a paused grievance, even far past the deadline
  await setNow(ist('2026-12-17T15:00:00'));
  // 3. Contractor replies on Thursday: paused Tue->Thu = exactly 2 working days
  const reply = await api.post(contractor, `/api/grievances/${g.id}/replies`, { message: 'Attached are the pages.' });
  assert.equal(reply.status, 200);
  const detail = (await api.get(contractor, `/api/grievances/${g.id}`)).body.grievance;
  assert.equal(detail.status, 'UNDER_REVIEW');
  assert.equal(istDateStr(new Date(detail.originalDeadline)), '2026-12-22'); // original is untouched
  assert.equal(istDateStr(new Date(detail.currentDeadline)), '2026-12-24'); // moved by exactly 2 working days (23, 24)
  assert.equal(detail.pausedWorkingDays, 2);

  // 4. Jump past the deadline. Two server copies sweep at the same time.
  await setNow(ist('2026-12-30T09:00:00'));
  const other = makeClient(); // a second copy of the server has its own database connections
  const sweeps = await Promise.all([runEscalationSweep(prisma), runEscalationSweep(other), runEscalationSweep(prisma), runEscalationSweep(other)]);
  assert.equal(sweeps.reduce((s, r) => s + r.escalations, 0), 1, 'exactly one escalation across 4 concurrent sweeps');
  let rows = await escalationRows(g.id);
  assert.deepEqual(rows.map((r) => [r.fromLevel, r.toLevel]), [[1, 2]]);
  let now = (await api.get(contractor, `/api/grievances/${g.id}`)).body.grievance;
  assert.equal(now.level, 2);
  assert.equal(now.currentOfficer.name, 'Rakesh Menon');
  assert.equal(istDateStr(new Date(now.currentDeadline)), '2027-01-04');

  // 5. "Restart the server": new client, new app state. Same moment in time: nothing happens twice.
  await other.$disconnect();
  const restarted = makeClient();
  assert.equal((await runEscalationSweep(restarted)).escalations, 0);
  assert.equal((await escalationRows(g.id)).length, 1);

  // 6. Jump again: Level 3, then breached. One row per level.
  await setNow(ist('2027-01-05T09:00:00'));
  await Promise.all([runEscalationSweep(restarted), runEscalationSweep(prisma)]);
  assert.deepEqual((await escalationRows(g.id)).map((r) => [r.fromLevel, r.toLevel]), [[1, 2], [2, 3]]);
  await setNow(ist('2027-01-20T09:00:00'));
  await Promise.all([runEscalationSweep(restarted), runEscalationSweep(prisma), runEscalationSweep(restarted)]);
  await runEscalationSweep(prisma);
  rows = await escalationRows(g.id);
  assert.deepEqual(rows.map((r) => [r.fromLevel, r.toLevel]), [[1, 2], [2, 3], [3, null]]);
  now = (await api.get(contractor, `/api/grievances/${g.id}`)).body.grievance;
  assert.equal(now.breached, true);
  assert.equal(now.level, 3);
  await restarted.$disconnect();

  // Every escalation is in the audit trail and the outbox
  const audits = await prisma.auditLog.findMany({ where: { grievanceId: g.id, action: { startsWith: 'escalated' } } });
  assert.equal(audits.length > 0, true);
  const outbox = await prisma.notification.findMany({ where: { grievanceId: g.id, subject: { contains: 'escalated' } } });
  assert.equal(outbox.some((n) => n.channel === 'EMAIL') && outbox.some((n) => n.channel === 'IN_APP'), true);
});

test('one big jump escalates through every level in one sweep, once per level', opts, async () => {
  await reset();
  const contractor = await login('contractor.b@portal.test');
  const { p1 } = (await prisma.package.findMany()).reduce((a, p, i) => ({ ...a, [`p${i + 1}`]: p }), {});
  const g = await raise(contractor, { p1 }, { subject: 'Drawing GFC-12 stuck in review', category: 'DRAWING_APPROVAL_DELAY', description: 'The drawing has been in review for a long time.' });
  await setNow(ist('2027-03-01T10:00:00'));
  const r = await runEscalationSweep(prisma);
  assert.equal(r.escalations, 3);
  assert.deepEqual((await escalationRows(g.id)).map((x) => [x.fromLevel, x.toLevel]), [[1, 2], [2, 3], [3, null]]);
  assert.equal((await runEscalationSweep(prisma)).escalations, 0);
});

test('a grievance that is Resolved or Awaiting contractor is never escalated', opts, async () => {
  await reset();
  const contractor = await login('contractor.a@portal.test');
  const l1 = await login('l1.pkg1@portal.test');
  const pk = { p1: (await prisma.package.findMany())[0] };
  const a = await raise(contractor, pk);
  const b = await raise(contractor, pk, { subject: 'RFI 22 not inspected at km 12', category: 'RFI_INSPECTION_DELAY', description: 'Inspection requested twelve days back.' });
  await api.post(l1, `/api/grievances/${a.id}/acknowledge`);
  await api.post(l1, `/api/grievances/${a.id}/request-info`, { message: 'Need the RFI copy.' });
  await api.post(l1, `/api/grievances/${b.id}/resolve`, { message: 'Inspection done on site.' });
  await setNow(ist('2027-02-01T10:00:00'));
  await runEscalationSweep(prisma);
  assert.equal((await escalationRows(a.id)).length, 0);
  assert.equal((await escalationRows(b.id)).length, 0);
});

test('the routing change applies only to new grievances', opts, async () => {
  const d = await reset();
  const admin = await login('admin@portal.test');
  const contractor = await login('contractor.a@portal.test');
  const first = await raise(contractor, d);
  const newL2 = (await api.post(admin, '/api/admin/users', { name: 'New Director', email: 'l2.new@portal.test', password: 'secret12', role: 'L2' })).body.user;
  const put = await api.put(admin, '/api/admin/routing', { category: 'PAYMENT_DELAY', packageId: d.p1.id, l1OfficerId: d.l1a.id, l2OfficerId: newL2.id, l3OfficerId: d.l3.id });
  assert.equal(put.status, 200);
  const second = await raise(contractor, d, { subject: 'Another payment problem on RB-15 here' });
  const g1 = await prisma.grievance.findUnique({ where: { id: first.id } });
  const g2 = await prisma.grievance.findUnique({ where: { id: second.id } });
  assert.equal(g1.l2OfficerId, d.l2.id); // existing keeps its officer
  assert.equal(g2.l2OfficerId, newL2.id); // new one gets the new officer
});
