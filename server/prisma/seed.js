// Demo data. Safe to run again: it wipes the data tables first (users, grievances, rules, holidays...).
// Every demo user has the password:  demo1234
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { makeClient } from '../src/db.js';
import { fileURLToPath } from 'node:url';

export const CATEGORIES = ['PAYMENT_DELAY', 'RFI_INSPECTION_DELAY', 'DRAWING_APPROVAL_DELAY', 'LAND_SITE_HINDRANCE', 'UTILITY_SHIFTING', 'EXTENSION_OF_TIME', 'OTHER'];
export const DEMO_PASSWORD = 'demo1234';

export async function seed(prisma) {
  // Child tables first
  for (const m of ['notification', 'auditLog', 'internalAttachment', 'internalNote', 'attachment', 'reply', 'escalation', 'grievance', 'routingRule', 'holiday', 'package', 'user', 'company', 'clockState']) {
    await prisma[m].deleteMany();
  }
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const [coA, coB] = await Promise.all([
    prisma.company.create({ data: { name: 'Rajdhani Infra Pvt Ltd' } }),
    prisma.company.create({ data: { name: 'Shree Constructions Ltd' } }),
  ]);
  const u = (name, email, role, extra = {}) => prisma.user.create({ data: { name, email, role, passwordHash, ...extra } });
  const admin = await u('Admin User', 'admin@portal.test', 'ADMIN', { designation: 'Administrator' });
  const l1a = await u('Anil Verma', 'l1.pkg1@portal.test', 'L1', { designation: 'Package Engineer, Package 1' });
  const l1b = await u('Neha Kapoor', 'l1.pkg2@portal.test', 'L1', { designation: 'Package Engineer, Package 2' });
  const l2 = await u('Rakesh Menon', 'l2@portal.test', 'L2', { designation: 'Project Director' });
  const l3 = await u('Dr. S. Iyer', 'l3@portal.test', 'L3', { designation: 'Chief Engineer, Head Office' });
  const cA1 = await u('Karan Malhotra', 'contractor.a@portal.test', 'CONTRACTOR', { companyId: coA.id, designation: 'Project Manager' });
  const cA2 = await u('Pooja Nair', 'contractor.a2@portal.test', 'CONTRACTOR', { companyId: coA.id, designation: 'Billing Lead' });
  const cB1 = await u('Vikram Shah', 'contractor.b@portal.test', 'CONTRACTOR', { companyId: coB.id, designation: 'Site Manager' });

  const [p1, p2] = await Promise.all([
    prisma.package.create({ data: { name: 'Package 1: NH-44 km 0 to 25' } }),
    prisma.package.create({ data: { name: 'Package 2: NH-44 km 25 to 50' } }),
  ]);
  for (const [pkg, l1] of [[p1, l1a], [p2, l1b]]) {
    for (const category of CATEGORIES) {
      await prisma.routingRule.create({ data: { category, packageId: pkg.id, l1OfficerId: l1.id, l2OfficerId: l2.id, l3OfficerId: l3.id } });
    }
  }
  const holidays = [
    ['2026-12-14', 'Local holiday (demo: Monday after a Friday)'], ['2026-12-25', 'Christmas'],
    ['2027-01-01', 'New Year'], ['2027-01-26', 'Republic Day'], ['2027-03-04', 'Holi'], ['2027-08-15', 'Independence Day'], ['2027-10-02', 'Gandhi Jayanti'],
  ];
  for (const [date, name] of holidays) await prisma.holiday.create({ data: { date: new Date(`${date}T00:00:00Z`), name } });
  await prisma.clockState.create({ data: { id: 1, offsetMs: 0n } });
  return { admin, l1a, l1b, l2, l3, cA1, cA2, cB1, coA, coB, p1, p2 };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const prisma = makeClient();
  await seed(prisma);
  console.log('Seeded. Log in with any of these (password: demo1234):');
  console.log('  admin@portal.test, l1.pkg1@portal.test, l1.pkg2@portal.test, l2@portal.test, l3@portal.test');
  console.log('  contractor.a@portal.test, contractor.a2@portal.test (Rajdhani Infra), contractor.b@portal.test (Shree Constructions)');
  await prisma.$disconnect();
}
