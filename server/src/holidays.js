import { prisma } from './db.js';

// Set of 'YYYY-MM-DD' strings from the holiday table.
export async function loadHolidays(db = prisma) {
  const rows = await db.holiday.findMany({ select: { date: true } });
  return new Set(rows.map((r) => r.date.toISOString().slice(0, 10)));
}
