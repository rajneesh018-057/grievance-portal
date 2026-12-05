# Contractor Grievance Portal

> Contractors raise grievances against the client. Officers must resolve them on time. Every grievance has a deadline counted in **working days**. If it is missed, the grievance moves up to a senior officer **on its own**.

![React](https://img.shields.io/badge/React-Vite-61DAFB?logo=react&logoColor=white)
![Express](https://img.shields.io/badge/Express-Node.js-339933?logo=node.js&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-ORM-2D3748?logo=prisma&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres-3ECF8E?logo=supabase&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-BullMQ-DC382D?logo=redis&logoColor=white)

Built for **Rodic Assignment 2: Contractor grievance redressal with SLA and escalation**.

On a road project, contractors complain about bills unpaid for 60 days, RFIs nobody inspected, land not handed over, or drawings stuck in review. Today these arrive as letters and emails, get lost, and turn into legal disputes. This portal tracks every grievance to closure, gives each level a fixed time, and escalates automatically.

---

## Contents

- [Features](#features)
- [Tech stack and architecture](#tech-stack-and-architecture)
- [Getting started](#getting-started)
- [Demo accounts](#demo-accounts)
- [The panel scenario, step by step](#the-panel-scenario-step-by-step)
- [Tests](#tests)
- [How the hard requirements are met](#how-the-hard-requirements-are-met)
- [Design decisions](#design-decisions)
- [Project structure](#project-structure)
- [API](#api)
- [Troubleshooting](#troubleshooting)

---

## Features

| | |
|---|---|
| **Routing** | A routing table (category + package) picks the officer at each level. Edits apply only to new grievances. |
| **Working-day SLA** | Level 1: acknowledge in 2 and resolve in 7 working days. Levels 2 and 3: 5 each. Skips Sundays, 2nd and 4th Saturdays and holidays. IST. After 18:00 counts from the next working day. |
| **Clock pause** | While *Awaiting contractor*, the clock stops. The deadline moves forward by the working days paused. Original and current deadline are both shown. |
| **Automatic escalation** | Level 1 → Level 2 → Level 3 → **Breached**, by a background worker. Works with nobody using the app, survives restarts, and never escalates twice, even with two servers. |
| **Test clock** | Dev-mode admin screen to set or jump the server time, so the panel can watch escalation happen. |
| **Private notes** | Officer-only notes and files that a contractor never gets through any screen, API or export. |
| **Duplicate detection** | A similar grievance from the same company, package and category in the last 30 days is shown, and the contractor can link to it instead. |
| **Notifications** | Every status change and escalation writes an email and an in-app message to an outbox. |
| **Dashboard** | Open grievances by level and category, ageing buckets, breach rate per officer, average resolution time in working days. |
| **Audit trail** | Who, what, old value, new value and when, for every change. |
| **Stretch goals** | Acknowledgement letter PDF, satisfaction rating at closure, Excel export of the register. |

**Status flow:** Submitted → Acknowledged → Under review ⇄ Awaiting contractor → Resolved → Closed (contractor accepts) or Reopened (contractor disputes within 10 working days). A resolved grievance with no reply for 10 working days closes on its own.

**Categories:** payment delay, RFI or inspection delay, drawing approval delay, land or site hindrance, utility shifting, extension of time, other.

---

## Tech stack and architecture

| Layer | Technology |
|---|---|
| Frontend | React, Vite, Tailwind CSS, React Query, React Router |
| Backend | Node.js, Express, Zod validation, JWT auth, Multer uploads |
| Database | PostgreSQL on Supabase, Prisma ORM (driver adapter `@prisma/adapter-pg`) |
| Background jobs | Redis + BullMQ (repeatable jobs) |
| Documents | PDFKit (acknowledgement letter), ExcelJS (register export) |
| Tests | `node:test` + Supertest |

```mermaid
flowchart LR
    B[React + Vite<br/>:5173] -- "/api (Vite proxy)" --> A[Express API<br/>server.js :4000]
    A -- Prisma --> DB[(Supabase<br/>Postgres)]
    A -- "queue sweep after clock change" --> R[(Redis)]
    W[BullMQ worker<br/>worker.js] -- "repeatable jobs" --> R
    W -- "escalate, auto-close,<br/>send outbox" --> DB
```

The browser never talks to Supabase directly. Row Level Security is on for every table with no policies, so Supabase's public REST API cannot read the data. Only Express (the database owner) can.

---

## Getting started

### Prerequisites

- Node.js 20 or newer
- A Supabase project (free tier is fine)
- Redis: local, or a free hosted [Upstash](https://upstash.com) Redis (easiest on Windows)

### 1. Install

```bash
git clone <your-repo-url> grievance-portal
cd grievance-portal
npm run install:all          # root, server and client packages
```

### 2. Configure `server/.env`

Create `server/.env` and add the following settings, replacing the placeholders with values from your Supabase and Redis projects.

In Supabase, click **Connect** at the top of the dashboard and copy the **pooler** strings. Both URLs use the pooler host (`aws-X-<region>.pooler.supabase.com`). The user name is `postgres.<project-ref>`.

```env
# Transaction pooler, port 6543 (used by the app)
DATABASE_URL="postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres?pgbouncer=true"
# Session pooler, port 5432 (used by prisma migrate deploy)
DIRECT_URL="postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres"

REDIS_URL="redis://127.0.0.1:6379"      # or rediss://... from Upstash
PORT=4000
CLIENT_ORIGIN="http://localhost:5173"
JWT_SECRET="a-long-random-string"
DEV_MODE=true                           # enables the test clock
SWEEP_EVERY_MS=30000                    # how often the escalation sweep runs
```

> **Do not use** the "Direct connection" host `db.<ref>.supabase.co`. It is IPv6-only and gives `ETIMEDOUT` / `P1001` on most networks. If a password has `@ # / ? %`, URL-encode it (`@` → `%40`).

Check the connection:

```powershell
Test-NetConnection <pooler-host> -Port 6543
Test-NetConnection <pooler-host> -Port 5432
```

Both checks should report `TcpTestSucceeded : True`.

### 3. Create the tables and demo data

```bash
npm run db:setup             # prisma generate + migrate deploy + seed
```

### 4. Run

```bash
npm run dev                  # API on :4000, BullMQ worker, web on :5173
```

Open **http://localhost:5173**.

---

## Demo accounts

All demo passwords are **`demo1234`**. On the sign-in page, click an account in the *Demo accounts* box to fill it in.

| Role | Email |
|---|---|
| Admin | `admin@portal.test` |
| Contractor (Rajdhani Infra) | `contractor.a@portal.test`, `contractor.a2@portal.test` |
| Contractor (Shree Constructions) | `contractor.b@portal.test` |
| Level 1 package engineer (Package 1 / 2) | `l1.pkg1@portal.test` / `l1.pkg2@portal.test` |
| Level 2 project director | `l2@portal.test` |
| Level 3 chief engineer | `l3@portal.test` |

Contractors can create an account from the sign-in page. Public signup creates a new company; it cannot join an existing company. Ask an administrator to create an account for an existing company.

---

## The panel scenario, step by step

1. Log in as **admin**, open *Admin → Test clock*, and set **11 Dec 2026, 17:00**. That's a Friday; Saturday 12 Dec is a 2nd Saturday and Monday 14 Dec is a seeded holiday.
2. Log in as **contractor.a** and raise a grievance. The portal shows *acknowledge by 16 Dec* and *resolve by 22 Dec*.
3. Set the clock to **Tuesday 15 Dec**. As **l1.pkg1**, acknowledge, then *Ask contractor for information*. The clock stops.
4. Set the clock to **Thursday 17 Dec** and reply as the contractor. The current deadline moves to **24 Dec**, exactly 2 working days. The original stays 22 Dec, and both are on screen.
5. As admin, jump past the deadline (*+1 week*, or set 30 Dec). The worker escalates within seconds. Restart `npm run dev` and jump again. You get **exactly one escalation per level**: Level 2, then Level 3, then Breached.
6. As a contractor, call the API directly:
   - `GET /api/grievances/<other company's id>` → **404**
   - `GET /api/officer/grievances/<id>/notes` → **403**

The same scenario runs automatically in `server/test/escalation.test.js`.

---

## Tests

```bash
npm test
```

| File | Covers |
|---|---|
| `calendar.test.js` | Working-day calculator: holidays, 2nd/4th Saturdays, Sundays, pauses, after-18:00, IST edges. Runs without a database. |
| `escalation.test.js` | Panel scenario, 4 concurrent sweeps, two server copies, restart, big time jump, routing change |
| `api.test.js` | Contractor isolation, duplicates, resolve/dispute/auto-close, audit, outbox, PDF/Excel, test clock, dashboard |

> The tests reseed and **wipe** the data tables. Point them at a separate, empty Supabase project.

---

## How the hard requirements are met

| Requirement | How |
|---|---|
| Routing | `RoutingRule` table (category + package). The officer chain is **copied onto the grievance when it is created**, so edits affect only new grievances. |
| Working-day SLA | `server/src/calendar.js`: pure functions, IST. Skips Sundays, 2nd/4th Saturdays and holidays from the database. After 18:00 (or on a non-working day) counts from the next working day. |
| Clock pause | *Awaiting contractor* stores `pausedAt`. On the contractor's reply the deadline moves by the working days elapsed. |
| Escalation | A BullMQ repeatable job; the schedule lives in Redis. Each grievance is escalated in one transaction: `FOR UPDATE SKIP LOCKED`, a deadline re-check, and a **unique key `(grievanceId, fromLevel)`** on the `Escalation` table. This makes it safe across restarts and with two servers. After a long jump it catches up level by level. |
| Test clock | An offset stored in the `ClockState` table. `now()` in `server/src/clock.js` is the only code that reads the system time, and a test enforces this. |
| Private notes | Separate tables (`InternalNote`, `InternalAttachment`) and routes (`/api/officer/...`, 403 for contractors). Internal audit rows are flagged and filtered. Notifications and the Excel export never read them. |
| Duplicates | Same company + package + category within 30 days, subject similarity of 50% or more. |
| Notifications | Outbox table: an `EMAIL` and an `IN_APP` row per recipient for each status change and escalation. The worker marks emails as sent. |
| Dashboard | Open by level and category, ageing (0–7, 8–15, 16–30, 30+ working days), breach rate per officer, average resolution in working days. |
| Audit | `AuditLog`: who, what, field, old value, new value, when. |
| Supabase safety | Migration `0002_rls` enables Row Level Security with no policies on every table. |

---

## Design decisions

- A deadline is the **end of the Nth working day** (23:59:59 IST). The day of submission is day 0.
- A new level's deadline counts from the **missed deadline**, not from when the sweep ran, so the result doesn't depend on timing or on how far the clock jumped.
- Only the **resolve** deadline escalates. The 2-day acknowledge deadline is shown, and flagged when overdue, but doesn't escalate on its own.
- A pause counts the working days after the pause day, up to and including the reply day.
- After a dispute, the SLA restarts at the current level. The 10-day accept/dispute window and auto-close count working days.
- *Breached* is a flag (`breached: true`) set after Level 3; the status keeps its last value.
- Files are stored on local disk in `server/uploads`, with public and internal files in separate folders. Swap in Supabase Storage for production.
- **Variants:** none (A–D) is implemented yet. The calendar is pure and the starting level is decided in one place (`createGrievance`), so Variant A (skip Level 1 above ₹25 lakh) is a few lines. Variant B (working hours) needs a minute-level calculator.

---

## Project structure

```
grievance-portal/
├── server/
│   ├── server.js              # API entry point
│   ├── worker.js              # BullMQ worker: escalation, auto-close, outbox
│   ├── prisma/                # schema.prisma, migrations (tables + RLS), seed.js
│   ├── src/
│   │   ├── calendar.js        # working-day calculator (pure)
│   │   ├── clock.js           # test clock
│   │   ├── services/          # grievance, escalation, dashboard
│   │   ├── routes/            # auth, meta, grievances, officer, notifications, dashboard, admin
│   │   └── middleware/        # auth and roles
│   └── test/                  # node:test + Supertest
├── client/                    # React + Vite app (src/api.js is the only place that calls the API)
└── docs/
    ├── API-Reference.pdf      # every endpoint, request and response
```

---

## API

REST, JSON, `Authorization: Bearer <token>`. Every endpoint with its request, response, roles and error codes is listed in **[`docs/API-Reference.pdf`](docs/API-Reference.pdf)**.

| Area | Main endpoints |
|---|---|
| Auth | `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/auth/me` |
| Grievances | `GET/POST /api/grievances`, `GET /api/grievances/:id`, `GET /api/grievances/duplicates` |
| Actions | `/acknowledge`, `/start-review`, `/request-info`, `/resolve`, `/replies`, `/accept`, `/dispute` |
| Officer only | `GET/POST /api/officer/grievances/:id/notes` |
| Reports | `GET /api/dashboard`, `GET /api/export/register.xlsx`, `GET /api/grievances/:id/acknowledgement.pdf` |
| Admin | users, companies, packages, routing, holidays, `POST /api/admin/clock`, `POST /api/admin/run-sweep` |

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `ETIMEDOUT` or `P1001: Can't reach database server` | Use the Supabase pooler host for both URLs: transaction pooler on port 6543 for `DATABASE_URL`, session pooler on port 5432 for `DIRECT_URL`. Check that the project is active and both ports are reachable. |
| "Tenant or user not found" | The pooler user must be `postgres.<ref>`, and the host must match your project's region. Copy it from Supabase → Connect. |
| Escalation doesn't happen | The worker must be running (`npm run dev` starts it). Check `REDIS_URL`. *Admin → Test clock → Run sweep now* runs the same sweep without Redis. |
| Login fails | All demo passwords are `demo1234`. Run `npm run db:seed --prefix server` to recreate the users. |
| Run the API or the worker on its own | `npm run dev --prefix server`, `npm run worker --prefix server`. Set `START_WORKER=true` to run the worker inside the API process. |

> **Never commit `server/.env`.** It's already in `.gitignore`.