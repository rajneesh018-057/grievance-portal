import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../db.js';
import { HttpError, wrap } from '../errors.js';
import { authenticate, signToken } from '../middleware/auth.js';
import { userView } from '../serializers.js';

const router = Router();
const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });
const signupSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().transform((email) => email.toLowerCase()),
  password: z.string().min(8).max(72).refine((password) => Buffer.byteLength(password, 'utf8') <= 72, 'Password must be at most 72 bytes'),
  companyName: z.string().trim().min(2).max(120),
});

router.post('/login', wrap(async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() }, include: { company: true } });
  if (!user || !user.active || !(await bcrypt.compare(password, user.passwordHash))) throw new HttpError(401, 'Wrong email or password');
  res.json({ token: signToken(user), user: userView(user) });
}));

router.post('/signup', wrap(async (req, res) => {
  const { name, email, password, companyName } = signupSchema.parse(req.body);
  const passwordHash = await bcrypt.hash(password, 10);
  let user;
  try {
    user = await prisma.$transaction(async (tx) => {
      if (await tx.user.findUnique({ where: { email }, select: { id: true } })) {
        throw new HttpError(409, 'An account with this email already exists');
      }
      if (await tx.company.findFirst({
        where: { name: { equals: companyName, mode: 'insensitive' } },
        select: { id: true },
      })) {
        throw new HttpError(409, 'This company name is already registered. Contact the administrator to join it.');
      }
      const company = await tx.company.create({ data: { name: companyName } });
      return tx.user.create({
        data: { name, email, passwordHash, role: 'CONTRACTOR', companyId: company.id },
        include: { company: true },
      });
    });
  } catch (error) {
    if (error?.code === 'P2002') {
      throw new HttpError(409, 'An account or company with these details already exists');
    }
    throw error;
  }
  res.status(201).json({ token: signToken(user), user: userView(user) });
}));

router.get('/me', authenticate, (req, res) => res.json({ user: userView(req.user) }));

export default router;
