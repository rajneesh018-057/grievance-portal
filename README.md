# Contractor Grievance Portal

Contractors raise grievances against the client. Officers must resolve them on time. Every grievance has a deadline counted in **working days**. If it is missed, it moves up to a senior officer on its own.

**Stack:** React + Vite + Tailwind + React Query (client) · Express + Node.js (server) · Prisma ORM on Supabase Postgres · Redis + BullMQ (background jobs). Plain JavaScript.

The frontend and backend talk through a REST API. Full reference: **`docs/API-Reference.pdf`**. The entry point of the API is **`server/server.js`**; the background worker is **`server/worker.js`**.

## 1. Run it on your laptop

You need Node 20+, a Supabase project, and a Redis.

```bash
npm run install:all                  # installs root, server and client packages
cp server/.env.example server/.env   # then edit server/.env (step 2)
npm run db:setup                     # prisma generate + migrate deploy + seed demo data
npm run dev                          # API :4000, worker, web :5173 in one terminal
```

Open http://localhost:5173

Contractors can create an account from the sign-in page. Public signup creates a new company; it cannot join an existing company. Ask an administrator to create an account for an existing company.

### 2. Fill `server/.env`

| Variable | Where to get it |
|---|---|
| `DATABASE_URL` | Supabase: Project Settings, Database, Connection pooling (port 6543, keep `?pgbouncer=true`) |
| `DIRECT_URL` | Supabase: Database, Direct connection (port 5432). Used only by `prisma migrate deploy` |
| `REDIS_URL` | Local Redis (`redis://127.0.0.1:6379`), or a free Upstash Redis (`rediss://...`) if you do not want to install Redis on Windows |
| `DEV_MODE` | `true` enables the test clock |

Redis on Windows without Docker: use Upstash (free, hosted) or Memurai / WSL. BullMQ needs a real Redis server.

### Demo logins (password `demo1234`)

| Role | Email |
|---|---|
| Contractor (Rajdhani Infra) | contractor.a@portal.test, contractor.a2@portal.test |
| Contractor (Shree Constructions) | contractor.b@portal.test |
| Level 1 package engineer (Package 1 / 2) | l1.pkg1@portal.test / l1.pkg2@portal.test |
| Level 2 project director | l2@portal.test |
| Level 3 chief engineer | l3@portal.test |
| Admin | admin@portal.test |

## 2. The panel scenario, step by step

1. Log in as **admin**, open Admin, Test clock. Set **11 Dec 2026, 17:00** (a Friday; Monday 14 Dec is a seeded holiday, 12 Dec is a 2nd Saturday).
2. Log in as **contractor.a**, raise a grievance. Deadline: acknowledge by **16 Dec**, resolve by **22 Dec**.
3. As **l1.pkg1**: acknowledge, then "Ask contractor for information". Set the clock to Tuesday 15 Dec first so the pause starts there. The clock stops.
4. Set the clock to Thursday 17 Dec, reply as the contractor. The current deadline moves to **24 Dec** (exactly 2 working days). The original stays 22 Dec; both are on screen.
5. As admin, jump past the deadline (Test clock, "+1 week" or set 30 Dec). The worker escalates within seconds. Restart `npm run dev`, jump again: you get exactly one escalation per level (Level 2, then Level 3, then Breached).
6. As a contractor, request another company's grievance (`GET /api/grievances/<id>` returns 404) and an internal note (`GET /api/officer/grievances/<id>/notes` returns 403).

The same scenario runs automatically in `server/test/escalation.test.js`.

## 3. Tests

```bash
npm test      # needs DATABASE_URL + REDIS_URL; calculator tests run without a database
```

Use a **separate, empty Supabase project or schema** for tests: the tests reseed (and wipe) the data tables.

- `calendar.test.js`: working-day calculator (holidays, 2nd/4th Saturdays, Sundays, pauses, after-18:00, IST edges)
- `escalation.test.js`: panel scenario, 4 concurrent sweeps, two server copies, restart, big time jump, routing change
- `api.test.js`: contractor isolation, duplicates, resolve/dispute/auto-close, audit, outbox, PDF/Excel, test clock, dashboard

## 4. How the hard requirements are met

| Requirement | How |
|---|---|
| Routing | `RoutingRule` table (category + package). The officer chain is **copied onto the grievance when it is created**, so edits only affect new grievances. |
| Working-day SLA | `server/src/calendar.js`: pure functions. Skips Sundays, 2nd/4th Saturdays and holidays from the database. IST. After 18:00 (or on a non-working day) counts from the next working day. |
| Clock pause | Awaiting contractor stores `pausedAt`. On the contractor's reply the deadline moves by the working days elapsed. Screen shows original and current deadline. |
| Escalation | BullMQ repeating job (schedule lives in Redis). One transaction per grievance: `FOR UPDATE SKIP LOCKED`, deadline re-check, and a **unique key (grievanceId, fromLevel)** on the `Escalation` table. Survives restarts and two servers. After a long jump it catches up level by level. |
| Test clock | Offset stored in the `ClockState` table. `now()` in `server/src/clock.js` is the only code that reads the system time (a test enforces this). |
| Private notes | Separate tables (`InternalNote`, `InternalAttachment`) and separate routes (`/api/officer/...`, 403 for contractors). Internal audit rows are flagged and filtered. Notifications and the Excel export never read them. |
| Duplicates | Same company + package + category within 30 days, subject similarity (bigram Dice / word overlap) of 50% or more. The contractor can link instead. |
| Notifications | Outbox table: an EMAIL row and an IN_APP row per recipient for every status change and escalation. The worker marks emails as sent. |
| Dashboard | Open by level and category, ageing buckets (0-7, 8-15, 16-30, 30+ working days), breach rate per officer, average resolution in working days. |
| Audit | `AuditLog`: who, what, field, old value, new value, when. |
| Stretch | Acknowledgement letter PDF, rating at closure, Excel export of the register. |
| Supabase safety | Migration `0002_rls` turns on Row Level Security (no policies) on every table so the Supabase REST/anon key cannot read your data. Express connects as the owner and is unaffected. |

## 5. Decisions you may be asked about

- A deadline is the **end of the Nth working day** (23:59:59 IST). The day of submission is day 0.
- Escalation counts the new level's deadline from the **missed deadline**, not from when the sweep ran, so results do not depend on timing or on how far the clock jumped.
- Only the **resolve** deadline escalates. The 2-day acknowledge deadline is shown (and flagged overdue) but does not escalate by itself.
- Pause counts working days after the pause day up to and including the reply day.
- After a dispute, the SLA restarts at the current level (7 days at Level 1, 5 at Levels 2 and 3). The 10-day window to accept or dispute, and the auto-close, count working days.
- "Breached" is a flag (`breached: true`) set after Level 3; the status keeps its last value.
- Files are stored on local disk in `server/uploads` (public and internal in different folders). Swap for Supabase Storage if you deploy.
- No variant (A to D) is implemented. The calendar is pure and the level start is decided in one place (`createGrievance`), so A (skip Level 1 above 25 lakh) is a few lines; B (working hours) needs a minute-level calculator.

## 6. Project layout

```
server/
  server.js            API entry point
  worker.js            BullMQ worker (escalation, auto-close, outbox)
  prisma/              schema.prisma, migrations (tables + RLS), seed.js
  src/
    calendar.js        working-day calculator (pure)
    clock.js           test clock
    services/          grievanceService, escalationService, dashboardService
    routes/            auth, meta, grievances, officer, notifications, dashboard, admin
  test/                node:test + Supertest
client/                React + Vite app (src/api.js is the only place that calls the API)
docs/API-Reference.pdf API reference for frontend <-> backend
```

## 7. Troubleshooting

- **Escalation does not happen:** the worker must be running (`npm run dev` starts it). Check the Redis URL. Admin, Test clock, "Run sweep now" runs the same sweep without Redis.
- **`prisma migrate deploy` hangs:** use the direct (port 5432) URL in `DIRECT_URL`, not the pooler.
- **Login fails after reseeding:** all demo passwords are `demo1234`.
- **Run only the API or only the worker:** `npm run dev --prefix server`, `npm run worker --prefix server`. Set `START_WORKER=true` to run the worker inside the API process.
