import { prisma } from '../db.js';
import { now } from '../clock.js';
import { loadHolidays } from '../holidays.js';
import { OPEN_STATUSES } from '../config.js';
import { istDateStr, workingDaysBetween } from '../calendar.js';

const BUCKETS = [
  { key: '0-7', min: 0, max: 7 },
  { key: '8-15', min: 8, max: 15 },
  { key: '16-30', min: 16, max: 30 },
  { key: '30+', min: 31, max: Infinity },
];

// Pure part: easy to test. `rows` are grievances, `escalations` are Escalation rows, `officers` map id -> {name, role}.
export function buildDashboard({ rows, escalations, officers, at, holidays }) {
  const open = rows.filter((g) => OPEN_STATUSES.includes(g.status));
  const todayIst = istDateStr(at);

  const byLevelCategory = {};
  for (const g of open) {
    byLevelCategory[g.level] ??= {};
    byLevelCategory[g.level][g.category] = (byLevelCategory[g.level][g.category] || 0) + 1;
  }
  const byLevel = [1, 2, 3].map((level) => ({ level, count: open.filter((g) => g.level === level).length }));
  const byCategory = {};
  for (const g of open) byCategory[g.category] = (byCategory[g.category] || 0) + 1;

  const ageing = BUCKETS.map((b) => ({ bucket: b.key, count: 0 }));
  for (const g of open) {
    const age = workingDaysBetween(istDateStr(g.raisedAt), todayIst, holidays);
    const idx = BUCKETS.findIndex((b) => age >= b.min && age <= b.max);
    ageing[idx].count++;
  }

  // Breach rate per officer = levels they missed / grievances that reached their level.
  const stats = {};
  const touch = (id) => (stats[id] ??= { officerId: id, handled: 0, missed: 0 });
  for (const g of rows) {
    for (let level = 1; level <= g.level; level++) touch(g[`l${level}OfficerId`]).handled++;
  }
  for (const e of escalations) touch(e.fromOfficerId).missed++;
  const breachRate = Object.values(stats).map((s) => ({
    ...s,
    name: officers[s.officerId]?.name ?? 'Unknown',
    role: officers[s.officerId]?.role ?? null,
    rate: s.handled ? Number((s.missed / s.handled).toFixed(3)) : 0,
  })).sort((a, b) => b.rate - a.rate);

  const resolved = rows.filter((g) => g.resolvedAt || g.closedAt);
  const days = resolved.map((g) => workingDaysBetween(istDateStr(g.raisedAt), istDateStr(g.resolvedAt ?? g.closedAt), holidays));
  const avgResolutionWorkingDays = days.length ? Number((days.reduce((s, d) => s + d, 0) / days.length).toFixed(2)) : null;

  return {
    asOf: at,
    totals: { all: rows.length, open: open.length, breached: rows.filter((g) => g.breached).length, resolvedOrClosed: resolved.length },
    openByLevel: byLevel,
    openByCategory: Object.entries(byCategory).map(([category, count]) => ({ category, count })),
    openByLevelAndCategory: byLevelCategory,
    ageing,
    breachRatePerOfficer: breachRate,
    avgResolutionWorkingDays,
  };
}

export async function dashboard(db = prisma) {
  const [at, holidays] = await Promise.all([now(db), loadHolidays(db)]);
  const [rows, escalations, users] = await Promise.all([
    db.grievance.findMany({
      select: { id: true, level: true, category: true, status: true, raisedAt: true, resolvedAt: true, closedAt: true, breached: true, l1OfficerId: true, l2OfficerId: true, l3OfficerId: true },
    }),
    db.escalation.findMany({ select: { fromOfficerId: true } }),
    db.user.findMany({ where: { role: { in: ['L1', 'L2', 'L3'] } }, select: { id: true, name: true, role: true } }),
  ]);
  const officers = Object.fromEntries(users.map((u) => [u.id, u]));
  return buildDashboard({ rows, escalations, officers, at, holidays });
}
