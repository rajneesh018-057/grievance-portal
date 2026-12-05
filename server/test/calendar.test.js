import test from 'node:test';
import assert from 'node:assert/strict';
import {
  istDateStr, isWorkingDay, isSecondOrFourthSaturday, addWorkingDays, workingDaysBetween,
  effectiveStartDate, deadlineFrom, extendDeadline, pausedWorkingDays, istEndOfDay, nextWorkingDay,
} from '../src/calendar.js';

// December 2026: Fri 11, Sat 12 (2nd Saturday), Sun 13, Mon 14 (holiday), Tue 15 ...
// Sat 19 is the 3rd Saturday (working), Sat 26 is the 4th Saturday (off).
const H = new Set(['2026-12-14', '2026-12-25']);
const ist = (s) => new Date(`${s}+05:30`);

test('Sundays, 2nd/4th Saturdays and holidays are not working days', () => {
  assert.equal(isWorkingDay('2026-12-13', H), false); // Sunday
  assert.equal(isWorkingDay('2026-12-12', H), false); // 2nd Saturday
  assert.equal(isWorkingDay('2026-12-26', H), false); // 4th Saturday
  assert.equal(isWorkingDay('2026-12-14', H), false); // holiday
  assert.equal(isWorkingDay('2026-12-05', H), true); // 1st Saturday works
  assert.equal(isWorkingDay('2026-12-19', H), true); // 3rd Saturday works
  assert.equal(isWorkingDay('2026-12-15', H), true); // normal Tuesday
});

test('2nd and 4th Saturday detection', () => {
  assert.equal(isSecondOrFourthSaturday('2026-12-12'), true);
  assert.equal(isSecondOrFourthSaturday('2026-12-26'), true);
  assert.equal(isSecondOrFourthSaturday('2026-12-05'), false);
  assert.equal(isSecondOrFourthSaturday('2026-12-19'), false);
  assert.equal(isSecondOrFourthSaturday('2026-12-15'), false);
});

test('IST date conversion: 23:00 UTC is already the next IST day', () => {
  assert.equal(istDateStr(new Date('2026-12-10T23:00:00Z')), '2026-12-11');
  assert.equal(istDateStr(new Date('2026-12-11T17:00:00+05:30')), '2026-12-11');
});

test('panel scenario: Friday 17:00, next Monday is a holiday', () => {
  const raised = ist('2026-12-11T17:00:00');
  assert.equal(effectiveStartDate(raised, H), '2026-12-11'); // before 18:00 -> counts today
  const ack = deadlineFrom(raised, 2, H);
  assert.equal(istDateStr(ack.deadline), '2026-12-16'); // Tue 15, Wed 16
  const resolve = deadlineFrom(raised, 7, H);
  // Tue15 Wed16 Thu17 Fri18 Sat19(3rd Sat works) Mon21 Tue22
  assert.equal(istDateStr(resolve.deadline), '2026-12-22');
  assert.equal(resolve.deadline.getTime(), istEndOfDay('2026-12-22').getTime());
});

test('submission after 18:00 counts from the next working day', () => {
  const late = ist('2026-12-11T18:30:00');
  assert.equal(effectiveStartDate(late, H), '2026-12-15'); // Sat off, Sun off, Mon holiday
  const exactly6 = ist('2026-12-11T18:00:00');
  assert.equal(effectiveStartDate(exactly6, H), '2026-12-11'); // 18:00 sharp is not "after"
  const justAfter = ist('2026-12-11T18:00:01');
  assert.equal(effectiveStartDate(justAfter, H), '2026-12-15');
});

test('submission on a non-working day counts from the next working day', () => {
  assert.equal(effectiveStartDate(ist('2026-12-13T11:00:00'), H), '2026-12-15'); // Sunday
  assert.equal(effectiveStartDate(ist('2026-12-14T09:00:00'), H), '2026-12-15'); // holiday
});

test('IST boundary: 23:30 UTC on Thursday is Friday 05:00 IST', () => {
  const t = new Date('2026-12-10T23:30:00Z');
  assert.equal(effectiveStartDate(t, H), '2026-12-11');
});

test('addWorkingDays skips weekends and holidays, 0 returns the same day', () => {
  assert.equal(addWorkingDays('2026-12-11', 0, H), '2026-12-11');
  assert.equal(addWorkingDays('2026-12-11', 1, H), '2026-12-15');
  assert.equal(addWorkingDays('2026-12-24', 1, H), '2026-12-28'); // 25 holiday, 26 4th Sat, 27 Sun
  assert.equal(nextWorkingDay('2026-12-11', H), '2026-12-15');
});

test('workingDaysBetween counts (from, to]', () => {
  assert.equal(workingDaysBetween('2026-12-15', '2026-12-17', H), 2);
  assert.equal(workingDaysBetween('2026-12-15', '2026-12-15', H), 0);
  assert.equal(workingDaysBetween('2026-12-11', '2026-12-15', H), 1); // weekend + holiday between
  assert.equal(workingDaysBetween('2026-12-17', '2026-12-15', H), 0);
});

test('pause: 2 working days paused moves the deadline by exactly 2 working days', () => {
  const original = deadlineFrom(ist('2026-12-11T17:00:00'), 7, H).deadline; // Tue 22 Dec
  const pausedAt = ist('2026-12-15T10:00:00'); // Tue
  const resumedAt = ist('2026-12-17T15:00:00'); // Thu
  const n = pausedWorkingDays(pausedAt, resumedAt, H);
  assert.equal(n, 2);
  const moved = extendDeadline(original, n, H);
  assert.equal(istDateStr(moved), '2026-12-24'); // Wed 23, Thu 24
});

test('pause over a weekend and a holiday only counts working days', () => {
  const n = pausedWorkingDays(ist('2026-12-11T16:00:00'), ist('2026-12-16T10:00:00'), H);
  assert.equal(n, 2); // Tue 15, Wed 16 (Sat off, Sun off, Mon holiday)
  const moved = extendDeadline(istEndOfDay('2026-12-22'), n, H);
  assert.equal(istDateStr(moved), '2026-12-24');
});

test('pause of 0 working days leaves the deadline alone', () => {
  const d = istEndOfDay('2026-12-22');
  assert.equal(extendDeadline(d, 0, H).getTime(), d.getTime());
  assert.equal(pausedWorkingDays(ist('2026-12-15T10:00:00'), ist('2026-12-15T17:00:00'), H), 0);
});

test('extending a deadline across the year-end holiday list still skips holidays', () => {
  const holidays = new Set(['2027-01-01']);
  assert.equal(addWorkingDays('2026-12-30', 2, holidays), '2027-01-02'); // Thu 31, Fri 1 holiday, Sat 2 (1st Sat works)
});

test('too many holidays does not hang: it throws', () => {
  const all = [];
  for (let i = 0; i < 25000; i++) {
    const d = new Date(Date.UTC(2026, 0, 1) + i * 86400000).toISOString().slice(0, 10);
    all.push(d);
  }
  assert.throws(() => addWorkingDays('2026-12-11', 1, new Set(all)));
});
