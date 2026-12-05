import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';

const app = createApp();
const opts = { skip: !process.env.DATABASE_URL && 'DATABASE_URL not set' };

test('signup creates only a contractor and rejects duplicate email or company names', opts, async () => {
  const suffix = randomUUID();
  const email = `signup-${suffix}@example.test`;
  const companyName = `Signup Test ${suffix}`;

  try {
    const created = await request(app).post('/api/auth/signup').send({
      name: 'Signup User',
      email: email.toUpperCase(),
      password: 'secure-password-123',
      companyName,
      role: 'ADMIN',
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.user.role, 'CONTRACTOR');
    assert.equal(created.body.user.email, email);
    assert.equal(created.body.user.company.name, companyName);
    assert.ok(created.body.token);

    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${created.body.token}`);
    assert.equal(me.status, 200);
    assert.equal(me.body.user.role, 'CONTRACTOR');

    const duplicateEmail = await request(app).post('/api/auth/signup').send({
      name: 'Another User',
      email,
      password: 'secure-password-123',
      companyName: `${companyName} Two`,
    });
    assert.equal(duplicateEmail.status, 409);

    const duplicateCompany = await request(app).post('/api/auth/signup').send({
      name: 'Another User',
      email: `signup-other-${suffix}@example.test`,
      password: 'secure-password-123',
      companyName: companyName.toLowerCase(),
    });
    assert.equal(duplicateCompany.status, 409);
  } finally {
    await prisma.user.deleteMany({ where: { email } });
    await prisma.company.deleteMany({ where: { name: companyName } });
  }
});
