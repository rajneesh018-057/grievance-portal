import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

// Prisma (Rust-free client) talks to Postgres through the `pg` driver adapter.
// The Supabase pooler URL carries Prisma-only params (pgbouncer=true) that `pg` does not know, so strip them.
export function makeClient(urlStr = process.env.DATABASE_URL) {
  if (!urlStr) throw new Error('DATABASE_URL is not set. Copy server/.env.example to server/.env and fill it in.');
  const url = new URL(urlStr);
  for (const p of ['pgbouncer', 'connection_limit', 'pool_timeout', 'schema', 'sslmode']) url.searchParams.delete(p);
  const local = ['localhost', '127.0.0.1', '::1'].includes(url.hostname) || url.hostname.startsWith('/');
  const adapter = new PrismaPg({
    connectionString: url.toString(),
    ssl: local ? false : { rejectUnauthorized: false },
    max: Number(process.env.DB_POOL_MAX || 10),
  });
  return new PrismaClient({ adapter });
}

let _prisma;
export const prisma = new Proxy(
  {},
  {
    get(_t, prop) {
      if (!_prisma) _prisma = makeClient();
      return _prisma[prop];
    },
  },
);
