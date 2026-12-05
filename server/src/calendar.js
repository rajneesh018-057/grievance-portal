// Working-day calculator. PURE: no database, no clock. Everything is in IST (UTC+05:30, no DST).
// Dates are 'YYYY-MM-DD' strings in IST; instants are JS Dates.
//
// Rules
//  - Non-working: Sundays, 2nd and 4th Saturdays, and the holidays passed in.
//  - A grievance raised after 18:00 IST, or on a non-working day, counts from the next working day.
//  - addWorkingDays(D0, N) steps N working days AFTER D0 (D0 is day 0). A deadline is the END of that day (23:59:59.999 IST).
//  - workingDaysBetween(a, b) counts working days in (a, b]: after a, up to and including b.

export const IST_OFFSET_MS = 330 * 60 * 1000;
export const DAY_END_HOUR_SECONDS = 18 * 3600; // 18:00 IST cut-off
const DAY_MS = 86400000;
const GUARD = 20000;

const asSet = (h) => (h instanceof Set ? h : new Set(h || []));
const toMs = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const fromMs = (ms) => new Date(ms).toISOString().slice(0, 10);

export function istDateStr(date) {
  return new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}
export function istSecondsOfDay(date) {
  const d = new Date(date.getTime() + IST_OFFSET_MS);
  return d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds() + d.getUTCMilliseconds() / 1000;
}
export const istEndOfDay = (dateStr) => new Date(`${dateStr}T23:59:59.999+05:30`);
export const istStartOfDay = (dateStr) => new Date(`${dateStr}T00:00:00.000+05:30`);
export const addCalendarDays = (dateStr, n) => fromMs(toMs(dateStr) + n * DAY_MS);
export const dayOfWeek = (dateStr) => new Date(toMs(dateStr)).getUTCDay(); // 0 = Sunday

export function isSecondOrFourthSaturday(dateStr) {
  if (dayOfWeek(dateStr) !== 6) return false;
  const dom = Number(dateStr.slice(8, 10));
  return (dom >= 8 && dom <= 14) || (dom >= 22 && dom <= 28);
}

export function isWorkingDay(dateStr, holidays) {
  if (dayOfWeek(dateStr) === 0) return false;
  if (isSecondOrFourthSaturday(dateStr)) return false;
  return !asSet(holidays).has(dateStr);
}

export function nextWorkingDay(dateStr, holidays) {
  const h = asSet(holidays);
  let d = dateStr;
  for (let i = 0; i < GUARD; i++) {
    d = addCalendarDays(d, 1);
    if (isWorkingDay(d, h)) return d;
  }
  throw new Error('No working day found: check the holiday list');
}

export function addWorkingDays(dateStr, n, holidays) {
  const h = asSet(holidays);
  let d = dateStr;
  let count = 0;
  for (let i = 0; count < n; i++) {
    if (i > GUARD) throw new Error('No working day found: check the holiday list');
    d = addCalendarDays(d, 1);
    if (isWorkingDay(d, h)) count++;
  }
  return d;
}

export function workingDaysBetween(fromStr, toStr, holidays) {
  if (toMs(toStr) <= toMs(fromStr)) return 0;
  const h = asSet(holidays);
  let count = 0;
  for (let d = addCalendarDays(fromStr, 1); toMs(d) <= toMs(toStr); d = addCalendarDays(d, 1)) {
    if (isWorkingDay(d, h)) count++;
  }
  return count;
}

// The IST date the SLA counts from for something raised at `instant`.
export function effectiveStartDate(instant, holidays) {
  const h = asSet(holidays);
  const d = istDateStr(instant);
  const afterHours = istSecondsOfDay(instant) > DAY_END_HOUR_SECONDS;
  if (!isWorkingDay(d, h) || afterHours) return nextWorkingDay(d, h);
  return d;
}

// Deadline (end of day, IST) that is `n` working days after the effective start of `instant`.
export function deadlineFrom(instant, n, holidays) {
  const start = effectiveStartDate(instant, holidays);
  return { startDate: start, deadline: istEndOfDay(addWorkingDays(start, n, holidays)) };
}

// Move a deadline forward by `n` working days (used when a pause ends).
export function extendDeadline(deadline, n, holidays) {
  if (!n) return deadline;
  return istEndOfDay(addWorkingDays(istDateStr(deadline), n, holidays));
}

// Working days a grievance was paused, from the IST day it was paused to the IST day the contractor replied.
export function pausedWorkingDays(pausedAt, resumedAt, holidays) {
  return workingDaysBetween(istDateStr(pausedAt), istDateStr(resumedAt), holidays);
}
