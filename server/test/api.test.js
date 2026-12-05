import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { HAS_DB, app, reset, login, api, raise, ist } from './helpers.js';
import { prisma } from '../src/db.js';
import { setNow } from '../src/clock.js';
import { runAutoClose } from '../src/services/escalationService.js';
import { buildDashboard } from '../src/services/dashboardService.js';
import { similarity } from '../src/similarity.js';
import { istDateStr } from '../src/calendar.js';

const opts = { skip: !HAS_DB && 'DATABASE_URL not set' };
let data;
before(async () => { if (HAS_DB) data = await reset(); });
after(async () => { await prisma.$disconnect?.(); });

const SECRET_NOTE = 'INTERNAL-ONLY: we plan to pay after audit, do not tell the contractor';

test('contractor isolation: other company, internal notes, internal files, all through the API', opts, async () => {
  const a = await login('contractor.a@portal.test');
  const a2 = await login('contractor.a2@portal.test'); // same company as a
  const b = await login('contractor.b@portal.test'); // different company
  const l1 = await login('l1.pkg1@portal.test');
  const g = await raise(a, data);

  // officer adds an internal note with an internal attachment
  const noteRes = await request(app).post(`/api/officer/grievances/${g.id}/notes`).set('Authorization', l1.Authorization)
    .field('body', SECRET_NOTE).attach('files', Buffer.from('secret file'), 'secret.txt');
  assert.equal(noteRes.status, 201);
  const notes = (await api.get(l1, `/api/officer/grievances/${g.id}/notes`)).body.notes;
  assert.equal(notes.length, 1);
  assert.equal(notes[0].body, SECRET_NOTE);
  const internalFileId = notes[0].attachments[0].id;
  assert.equal((await api.get(l1, `/api/officer/internal-attachments/${internalFileId}/download`)).status, 200);

  // another company asks for this grievance directly -> 404 (not even 403, so existence is not revealed)
  assert.equal((await api.get(b, `/api/grievances/${g.id}`)).status, 404);
  assert.equal((await api.post(b, `/api/grievances/${g.id}/replies`, { message: 'hello there' })).status, 404);
  assert.equal((await api.get(b, `/api/grievances/${g.id}/acknowledgement.pdf`)).status, 404);
  assert.equal((await api.get(b, '/api/grievances')).body.grievances.length, 0);

  // contractor of the SAME company asks for the internal note and file -> 403
  for (const who of [a, a2, b]) {
    assert.equal((await api.get(who, `/api/officer/grievances/${g.id}/notes`)).status, 403);
    assert.equal((await api.post(who, `/api/officer/grievances/${g.id}/notes`, { body: 'hack attempt' })).status, 403);
    assert.equal((await api.get(who, `/api/officer/internal-attachments/${internalFileId}/download`)).status, 403);
    assert.equal((await api.get(who, '/api/dashboard')).status, 403);
    assert.equal((await api.get(who, '/api/export/register.xlsx')).status, 403);
    assert.equal((await api.get(who, '/api/admin/users')).status, 403);
  }
  // no token at all
  assert.equal((await request(app).get(`/api/grievances/${g.id}`)).status, 401);

  // the note text never appears anywhere a contractor can read
  const seen = [];
  seen.push(JSON.stringify((await api.get(a, `/api/grievances/${g.id}`)).body));
  seen.push(JSON.stringify((await api.get(a, '/api/grievances')).body));
  seen.push(JSON.stringify((await api.get(a, '/api/notifications')).body));
  seen.push(JSON.stringify((await api.get(a2, `/api/grievances/${g.id}`)).body));
  for (const text of seen) {
    assert.equal(text.includes('INTERNAL-ONLY'), false);
    assert.equal(text.includes('secret.txt'), false);
    assert.equal(text.includes('internal_note_added'), false);
  }
  // but the officer's own timeline does show the audit row
  const staffTimeline = (await api.get(l1, `/api/grievances/${g.id}`)).body.timeline;
  assert.equal(staffTimeline.some((t) => t.action === 'internal_note_added'), true);
  // and nothing in the whole notification outbox contains the note
  const all = await prisma.notification.findMany();
  assert.equal(all.some((n) => n.body.includes('INTERNAL-ONLY') || n.subject.includes('INTERNAL-ONLY')), false);
});

test('officers only see grievances in their chain, and only the current officer can act', opts, async () => {
  const d = await reset();
  const a = await login('contractor.a@portal.test');
  const l1p1 = await login('l1.pkg1@portal.test');
  const l1p2 = await login('l1.pkg2@portal.test');
  const l2 = await login('l2@portal.test');
  const g = await raise(a, d);
  assert.equal((await api.get(l1p2, `/api/grievances/${g.id}`)).status, 404); // other package engineer
  assert.equal((await api.get(l1p1, `/api/grievances/${g.id}`)).status, 200);
  assert.equal((await api.get(l2, `/api/grievances/${g.id}`)).status, 200); // in the chain, but not current yet
  assert.equal((await api.post(l2, `/api/grievances/${g.id}/acknowledge`)).status, 403);
  assert.equal((await api.post(a, `/api/grievances/${g.id}/acknowledge`)).status, 403);
  assert.equal((await api.post(l1p1, `/api/grievances/${g.id}/resolve`, { message: 'x' })).status, 400); // validation
  assert.equal((await api.post(l1p1, `/api/grievances/${g.id}/request-info`, { message: 'need info' })).status, 409); // not acknowledged yet
});

test('duplicate detection: same company, package and category, similar subject, last 30 days', opts, async () => {
  const d = await reset();
  const a = await login('contractor.a@portal.test');
  const b = await login('contractor.b@portal.test');
  const first = await raise(a, d, { subject: 'Running bill 14 unpaid for 60 days' });
  const q = (h, extra = {}) => api.get(h, `/api/grievances/duplicates?${new URLSearchParams({ packageId: d.p1.id, category: 'PAYMENT_DELAY', subject: 'Running bill no 14 not paid for 60 days', ...extra })}`);
  const hit = (await q(a)).body.duplicates;
  assert.equal(hit.length, 1);
  assert.equal(hit[0].id, first.id);
  assert.equal((await q(b)).body.duplicates.length, 0); // other company
  assert.equal((await q(a, { category: 'OTHER' })).body.duplicates.length, 0); // other category
  assert.equal((await q(a, { packageId: d.p2.id })).body.duplicates.length, 0); // other package
  assert.equal((await q(a, { subject: 'Land not handed over at chainage 14' })).body.duplicates.length, 0); // different subject
  // link instead of duplicating
  const linked = await raise(a, d, { subject: 'Running bill no 14 not paid for 60 days', linkedGrievanceId: first.id });
  const detail = (await api.get(a, `/api/grievances/${linked.id}`)).body;
  assert.equal(detail.linkedGrievance.id, first.id);
  // after 30 days it is no longer a duplicate
  await setNow(ist('2027-02-15T10:00:00'));
  assert.equal((await q(a)).body.duplicates.length, 0);
  assert.equal(similarity('Running bill 14 unpaid', 'Land handover pending') < 0.5, true);
});

test('resolve, dispute within the window, accept with a rating; auto-close after 10 working days', opts, async () => {
  const d = await reset();
  const a = await login('contractor.a@portal.test');
  const l1 = await login('l1.pkg1@portal.test');
  const g1 = await raise(a, d);
  const g2 = await raise(a, d, { subject: 'RFI 31 not inspected for two weeks', category: 'RFI_INSPECTION_DELAY', description: 'RFI 31 is waiting for inspection.' });
  const g3 = await raise(a, d, { subject: 'Drawing GFC-9 stuck in review office', category: 'DRAWING_APPROVAL_DELAY', description: 'Drawing GFC-9 has been in review.' });
  for (const g of [g1, g2, g3]) {
    await api.post(l1, `/api/grievances/${g.id}/acknowledge`);
    assert.equal((await api.post(l1, `/api/grievances/${g.id}/resolve`, { message: 'Done: please check.' })).status, 200);
  }
  // accept with rating
  assert.equal((await api.post(a, `/api/grievances/${g1.id}/accept`, { rating: 5, comment: 'Quick' })).status, 200);
  const accepted = (await api.get(a, `/api/grievances/${g1.id}`)).body.grievance;
  assert.equal(accepted.status, 'CLOSED');
  assert.equal(accepted.rating, 5);
  // dispute -> reopened with a fresh deadline
  const dis = await api.post(a, `/api/grievances/${g2.id}/dispute`, { reason: 'Inspection was not actually done.' });
  assert.equal(dis.status, 200);
  assert.equal(dis.body.status, 'REOPENED');
  assert.equal((await api.get(a, `/api/grievances/${g2.id}`)).body.grievance.reopenCount, 1);
  // 10 working days after Fri 11 Dec with the holiday: clock jump just before and just after the window
  await setNow(ist('2026-12-24T10:00:00'));
  assert.equal((await runAutoClose(prisma)).closed, 0);
  await setNow(ist('2026-12-31T10:00:00')); // 10 working days is up by then (15 16 17 18 19 21 22 23 24 28)
  assert.equal((await runAutoClose(prisma)).closed, 1);
  assert.equal((await api.get(a, `/api/grievances/${g3.id}`)).body.grievance.status, 'CLOSED');
  // a closed grievance cannot be disputed
  assert.equal((await api.post(a, `/api/grievances/${g3.id}/dispute`, { reason: 'too late now' })).status, 409);
  // auto-close was audited
  assert.equal((await prisma.auditLog.findMany({ where: { grievanceId: g3.id, action: 'auto_closed', field: 'status' } })).length, 1);
});

test('every change is audited, every status change writes outbox rows, pdf and excel export work', opts, async () => {
  const d = await reset();
  const a = await login('contractor.a@portal.test');
  const l1 = await login('l1.pkg1@portal.test');
  const admin = await login('admin@portal.test');
  const g = await raise(a, d);
  await api.post(l1, `/api/grievances/${g.id}/acknowledge`);
  const trail = (await api.get(l1, `/api/grievances/${g.id}`)).body.timeline;
  const ack = trail.find((t) => t.action === 'acknowledged' && t.field === 'status');
  assert.equal(ack.oldValue, 'SUBMITTED');
  assert.equal(ack.newValue, 'ACKNOWLEDGED');
  assert.equal(ack.actorName, 'Anil Verma');
  assert.ok(ack.at);
  const mine = (await api.get(a, '/api/notifications')).body.notifications;
  assert.equal(mine.some((n) => n.channel === 'IN_APP' && n.subject.includes('acknowledged')), true);
  assert.equal(mine.some((n) => n.channel === 'EMAIL' && n.subject.includes('acknowledged')), true);
  const pdf = await api.get(a, `/api/grievances/${g.id}/acknowledgement.pdf`).buffer().parse((res, cb) => { const c = []; res.on('data', (x) => c.push(x)); res.on('end', () => cb(null, Buffer.concat(c))); });
  assert.equal(pdf.status, 200);
  assert.equal(pdf.body.subarray(0, 4).toString(), '%PDF');
  const xlsx = await api.get(admin, '/api/export/register.xlsx').buffer().parse((res, cb) => { const c = []; res.on('data', (x) => c.push(x)); res.on('end', () => cb(null, Buffer.concat(c))); });
  assert.equal(xlsx.status, 200);
  assert.equal(xlsx.body.subarray(0, 2).toString(), 'PK');
});

test('test clock is admin only and sets the time the whole app uses', opts, async () => {
  await reset();
  const admin = await login('admin@portal.test');
  const a = await login('contractor.a@portal.test');
  assert.equal((await api.post(a, '/api/admin/clock', { mode: 'reset' })).status, 403);
  const set = await api.post(admin, '/api/admin/clock', { mode: 'set', at: '2026-12-11T17:00:00+05:30' });
  assert.equal(set.status, 200);
  const jump = await api.post(admin, '/api/admin/clock', { mode: 'jump', days: 7 });
  assert.equal(istDateStr(new Date(jump.body.now)), '2026-12-18');
  const meta = (await api.get(a, '/api/meta')).body;
  assert.equal(istDateStr(new Date(meta.serverNow)), '2026-12-18');
  assert.equal(meta.devMode, true);
});

test('dashboard numbers', () => {
  const at = ist('2026-12-20T10:00:00');
  const mk = (o) => ({ level: 1, category: 'PAYMENT_DELAY', status: 'UNDER_REVIEW', raisedAt: ist('2026-12-11T10:00:00'), resolvedAt: null, closedAt: null, breached: false, l1OfficerId: 'o1', l2OfficerId: 'o2', l3OfficerId: 'o3', ...o });
  const rows = [mk({}), mk({ level: 2, category: 'OTHER' }), mk({ raisedAt: ist('2026-11-01T10:00:00') }), mk({ status: 'CLOSED', resolvedAt: ist('2026-12-16T10:00:00') })];
  const out = buildDashboard({
    rows, at, holidays: new Set(['2026-12-14']),
    escalations: [{ fromOfficerId: 'o1' }],
    officers: { o1: { name: 'One', role: 'L1' }, o2: { name: 'Two', role: 'L2' }, o3: { name: 'Three', role: 'L3' } },
  });
  assert.equal(out.totals.open, 3);
  assert.deepEqual(out.openByLevel.map((x) => x.count), [2, 1, 0]);
  assert.equal(out.ageing.find((b) => b.bucket === '0-7').count, 2); // 11 Dec -> 20 Dec = 15, 16, 17, 18, 19 = 5 working days
  assert.equal(out.ageing.find((b) => b.bucket === '30+').count, 1); // 1 Nov -> 20 Dec is more than 30 working days
  assert.equal(out.ageing.find((b) => b.bucket === '16-30').count, 0);
  assert.equal(out.avgResolutionWorkingDays, 2); // 11 -> 16 Dec: Tue 15 and Wed 16 (Sat off, Sun off, Mon holiday)
  const one = out.breachRatePerOfficer.find((o) => o.name === 'One');
  assert.deepEqual([one.handled, one.missed, one.rate], [4, 1, 0.25]); // all 4 rows reached Level 1, one escalation left it
});

test('business logic never reads the system clock outside clock.js', () => {
  const root = path.resolve('src');
  const bad = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith('.js') && f.name !== 'clock.js') {
        const src = fs.readFileSync(p, 'utf8');
        if (/Date\.now\(\)|new Date\(\s*\)/.test(src)) bad.push(p);
      }
    }
  };
  walk(root);
  assert.deepEqual(bad, []);
});
