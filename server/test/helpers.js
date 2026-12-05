import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { seed, DEMO_PASSWORD } from '../prisma/seed.js';
import { setNow } from '../src/clock.js';

export const HAS_DB = !!process.env.DATABASE_URL;
export const app = HAS_DB ? createApp() : null;
export const ist = (s) => new Date(`${s}+05:30`);

export async function reset() {
  const data = await seed(prisma);
  await setNow(ist('2026-12-11T17:00:00')); // Friday 17:00, next Monday (14 Dec) is a holiday
  return data;
}

export async function login(email) {
  const res = await request(app).post('/api/auth/login').send({ email, password: DEMO_PASSWORD });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  return { Authorization: `Bearer ${res.body.token}`, user: res.body.user };
}

export const api = {
  get: (h, url) => request(app).get(url).set('Authorization', h.Authorization),
  post: (h, url, body) => request(app).post(url).set('Authorization', h.Authorization).send(body ?? {}),
  put: (h, url, body) => request(app).put(url).set('Authorization', h.Authorization).send(body ?? {}),
};

export async function raise(h, data, extra = {}) {
  const res = await api.post(h, '/api/grievances', {
    packageId: data.p1.id, category: 'PAYMENT_DELAY', subject: 'Running bill 14 unpaid for 60 days',
    description: 'Running bill number RB-14 has not been paid for more than sixty days.', amount: 3500000, refNumber: 'RB-14', ...extra,
  });
  if (res.status !== 201) throw new Error(`raise failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.grievance;
}
