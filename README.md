# School Management System

A complete, self-hosted school management platform with a public SEO-ready website, a secure role-based portal, and a parent engagement app — all backed by SQLite.

![stack](https://img.shields.io/badge/stack-Node.js%20%C2%B7%20Express%20%C2%B7%20SQLite%20%C2%B7%20Vanilla%20JS-1e40af)

## Features

| Module | Highlights |
|---|---|
| **Dashboard** | Live stats, attendance trend, class strength, fee collection, admission funnel |
| **Admissions** | Application pipeline (applied → review → interview → approved → enrolled), one-click enrolment that auto-creates the student record **and** a parent portal login |
| **Students** | Directory, profiles with attendance/result history, transport assignment |
| **Staff** | Teaching & non-teaching records, portal accounts, salary, leave status |
| **Attendance** | One-tap daily sheets for students **and** staff, monthly percentage reports |
| **Academics** | Classes, subjects, unit-wise curriculum planner with progress tracking |
| **Exams & Results** | Terms, schedules, marks entry, ranked class results, printable report cards (A+→F grading) |
| **Fees** | Fee heads, bulk invoice generation per class, payments with receipts, defaulter tracking |
| **Transport** | Bus routes, stops with timings & fares, driver/attendant contacts, occupancy |
| **Activities** | Events, sports, clubs, trips — with participants & achievements |
| **WhatsApp** | Template-based messaging to class parents / defaulters / staff via `wa.me` deep links, with full message logging |
| **Parent Portal** | Per-child attendance calendar, report cards, fee dues, transport details, announcements |
| **Branding** | Admin-uploadable logo, colour themes (6 presets + custom pickers), fonts, dark mode, school identity |

## Quick start

```bash
npm install
npm start          # seeds the demo database on first run
# open http://localhost:3000          → public SEO website
# open http://localhost:3000/app      → portal
```

### Demo accounts

| Role | Username | Password |
|---|---|---|
| Admin | `admin` | `admin123` |
| Teacher | `teacher` | `teacher123` |
| Office staff | `staff` | `staff123` |
| Parent (2 children) | `parent` | `parent123` |

## Role-based access

- **Admin** — everything, incl. settings/branding, staff, staff attendance
- **Teacher** — attendance, curriculum, exams/marks, activities, messaging
- **Staff** — admissions, students, fees, transport, messaging
- **Parent** — restricted to the parent portal (enforced server-side via an endpoint allowlist)

All write operations are guarded by per-module RBAC middleware; passwords are bcrypt-hashed; sessions use 12-hour JWTs.

## Project layout

```
server/           Express API + SQLite (better-sqlite3)
  db.js           schema & helpers      routes/     REST endpoints
  seed.js         demo data             auth.js     JWT + RBAC
public/           landing.html (SEO) + SPA (css/js, no build step)
uploads/          school logo uploads
data/             school.db (created on first run)
```

Environment variables: `PORT` (default 3000), `JWT_SECRET`, `DB_PATH`.

## WhatsApp integration

Messages are composed with templates (`{name}` / `{parent}` placeholders), logged to the database, and delivered through WhatsApp `wa.me` deep links. To upgrade to fully automated sending, connect a WhatsApp Business API provider (e.g. Twilio, Gupshup) in `server/routes/messages.js`.
