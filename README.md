# School Management System

A self-hosted school management platform with a public SEO landing page, a role-based staff/teacher portal, and a parent portal — backed by SQLite with enforced foreign keys and versioned migrations.

**Stack:** Node.js ≥ 22 · Express 5 · better-sqlite3 · bcryptjs · jsonwebtoken · multer · express-rate-limit · vanilla JS SPA (no build step)

## Features

| Module | Highlights |
|---|---|
| **Dashboard** | Role-filtered stats, attendance trend (late = 0.5), class strength, fee collection (admin/staff), admission funnel (admin/staff) |
| **Admissions** | `applied → under_review → interview → approved → enrolled` (+ `rejected`). Only `approved` applications can be enrolled via `/enroll`, which atomically creates the student and links/creates a parent login |
| **Students** | Directory, profiles with attendance & results, monotonic `GFYYYY####` admission numbers, class capacity enforcement |
| **Staff** | Teaching & non-teaching directory, optional portal accounts with random temporary passwords, admin-only salary & phone |
| **Attendance** | Explicit daily marking (no implicit "present" pre-fill), monthly reports; staff attendance is admin-only HR data |
| **Academics** | Classes, class-scoped subjects, unit-wise curriculum planner with progress bars |
| **Exams & Results** | Terms, class-matched subject scheduling, validated marks entry with clearing, competition ranking (`1, 1, 3`), printable report cards |
| **Fees** | Fee heads, idempotent bulk invoice generation, partial payments, unique sequential `RCPYYYY######` receipts, dynamic overdue detection, paginated invoice list |
| **Transport** | Bus routes, stops with timings & fares, driver/attendant contacts, batched student occupancy |
| **Activities** | Events, sports, clubs, trips — with participants & achievements |
| **WhatsApp** | Template-based messaging (`{name}` / `{parent}`) via `wa.me` deep links, deduplicated normalized phone numbers, true overdue defaulters |
| **Parent Portal** | Own-children-only attendance calendar, report cards, fee dues, transport details, announcements |
| **Branding** | Raster logo upload (PNG/JPEG/WebP/GIF ≤ 2 MB), color presets & custom theme, dark mode, optional public website stats |

## Requirements

- **Node.js 22 or newer** (tested on 22 and 24 in CI). Node 22+ provides prebuilt `better-sqlite3@13` binaries and built-in `.env` loading via `process.loadEnvFile()`.

## Quick start

### 1. Real (empty) install — recommended default

```bash
npm ci
cp .env.example .env   # optional; environment variables also work directly
npm start
```

- Public website: `http://localhost:3000/`
- Portal: `http://localhost:3000/app`

On a fresh database with **no users**, first boot creates a single admin account:
- If `ADMIN_INITIAL_PASSWORD` (≥ 8 chars) is set, that password is used.
- Otherwise a random temporary password is printed **once** to the server log.
- The admin must change the temporary password on first sign-in (`must_change_password = 1`); all other API routes return `403 PASSWORD_CHANGE_REQUIRED` until then.
- No demo students, fake contact details, or fabricated stats are created. Configure school identity under **Settings & Branding**.

### 2. Demo mode (local evaluation only)

```bash
npm run seed     # explicitly sets SEED_DEMO=true on a fresh DB
npm start
```

Demo mode enables the demo-credential hint on the login screen (`demo_mode = 1`):

| Role | Username | Password |
|---|---|---|
| Admin | `admin` | `admin123` |
| Teacher (Grade 6 class teacher, Mathematics) | `teacher` | `teacher123` |
| Teacher (Grade 7 class teacher, English) | `teacher2` | `teacher123` |
| Teacher (Grade 8 class teacher, Science) | `teacher3` | `teacher123` |
| Office staff | `staff` | `staff123` |
| Parent (2 children) | `parent` | `parent123` |

Seeding only runs when the `users` table is empty. **Never set `SEED_DEMO=true` in production.**

## Configuration

Copy `.env.example` to `.env` or export variables in your process manager. Existing environment variables always take precedence over `.env`. Set `ENV_FILE` to load an alternate env file path.

| Variable | Default | Description |
|---|---|---|
| `NODE_ENV` | — | When `production`, boot **fails** unless `JWT_SECRET` is ≥ 32 chars and not a placeholder |
| `JWT_SECRET` | dev-only file | Signs 12-hour JWTs. Outside production, a random per-install secret is generated at `<DB_PATH dir>/.jwt-secret` (`0600`). Generate one: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `PORT` | `3000` | Listen port (binds `0.0.0.0`) |
| `PUBLIC_BASE_URL` | request origin | Canonical origin for `/`, `/sitemap.xml`, and Open Graph tags (e.g. `https://school.example.edu`) |
| `TRUST_PROXY` | `false` | Express `trust proxy` setting: `false` (direct), `1`/`true` (one reverse-proxy hop), hop count, or IP/CIDR (`loopback`, `10.0.0.0/8`). Scope this tightly so clients cannot spoof `X-Forwarded-For` to bypass login rate limits |
| `LOGIN_RATE_LIMIT` | `20` | Max `/api/auth/login` requests per IP per 15 minutes (returns `429` with `RateLimit` headers) |
| `RATE_LIMIT_DISABLED` | `0` | `1` disables login rate limiting — automated tests only |
| `DB_PATH` | `./data/school.db` | SQLite file path. Put on persistent storage and back up (`-wal`/`-shm` included, or use SQLite online backup) |
| `UPLOAD_DIR` | `./uploads` | Directory for uploaded school logos |
| `SCHOOL_TIMEZONE` | `Asia/Kolkata` | IANA timezone for "today" (overdue invoices, attendance date validation, receipt/admission year). Invalid values fall back to `Asia/Kolkata` |
| `SEED_DEMO` | unset | `true`/`1` seeds demo data on an empty user table |
| `SCHOOL_NAME`, `SCHOOL_TAGLINE` | `My School` / empty | Initial non-demo branding |
| `ADMIN_USERNAME` | `admin` | Initial admin username (first boot only) |
| `ADMIN_NAME` | `School Administrator` | Initial admin display name |
| `ADMIN_INITIAL_PASSWORD` | random | Initial admin password (≥ 8 chars; forced change on first login) |

## Role-based access control (enforced server-side)

Every `/api/*` request (except `POST /auth/login`, `GET /settings/branding`, `GET /health`) passes through `apiGate`, which loads the user's **current** role, `active` flag, `must_change_password`, and `token_version` from SQLite on every request — never trusting stale JWT role claims. The SPA mirrors these permissions to hide unavailable navigation and actions.

| Module | View | Create / Edit / Delete |
|---|---|---|
| Dashboard | admin, teacher, staff | — (finance & pipeline cards only for admin/staff; headcount only for admin) |
| Admissions | admin, staff | admin, staff (`enrolled` only via `/admissions/:id/enroll` from `approved`) |
| Students | admin, teacher, staff | admin, staff |
| Staff directory | admin, teacher, staff (salary, phone, `user_id` stripped for non-admins) | admin (setting status `left` deactivates login & revokes sessions) |
| Student attendance | admin, teacher, staff | **admin, teachers** — teachers only for classes they lead (`classes.class_teacher_id`) or teach a subject in (`subjects.teacher_id`). Office staff have read-only access |
| Staff attendance (HR) | **admin** | **admin** |
| Classes & subjects | admin, teacher, staff | **admin** (omitted teacher fields on `PUT` are preserved; explicit `null` clears) |
| Curriculum units | admin, teacher, staff | admin, teachers (own `subjects.teacher_id` only) |
| Exam terms | admin, teacher, staff | **admin** |
| Exams & marks | admin, teacher, staff | admin, teachers (own `subjects.teacher_id` in that class only) |
| Fees & payments | **admin, staff** | **admin, staff** |
| Activities | admin, teacher, staff | admin, teacher |
| Transport | admin, teacher, staff | admin, staff |
| WhatsApp messaging | admin, teacher, staff (history: admin sees all, others see own) | admin, teacher, staff (`fee_defaulters` and all-staff groups: admin, staff only) |
| Announcements | filtered by audience per role | **admin** |
| Settings & logo | **admin** (`/settings/branding` is public) | **admin** |
| Parent portal | **parent** — allowlist only: `/parent/*`, `/announcements`, and own-child `/students/:id`, `/attendance/student/:id`, `/results/student/:id` | change own password only |

## Data integrity & record protection

- **Exact money:** SQLite stores `staff.salary`, `route_stops.fare`, `fee_structures.amount`, `fee_invoices.amount`, and `fee_payments.amount` as **integer minor units (paise)**. JSON requests/responses use major units (₹) with at most 2 decimal places; `10.005` is rejected with `400`.
- **Idempotent fee generation:** `POST /fees/invoices/generate` links `fee_structure_id` and relies on partial unique index `uq_invoice_structure_term (student_id, fee_structure_id, COALESCE(term,''))` with `ON CONFLICT DO NOTHING` — safe to retry or run concurrently.
- **No overpayments:** `POST /fees/invoices/:id/pay` reads paid totals and inserts the payment inside one `db.transaction()`. Overpayment → `400` (nothing written); already-paid invoice → `409`; sequential receipt numbers come from the transactional `sequences` table.
- **Dynamic overdue:** unpaid/partially-paid invoices with `due_date < today` (in `SCHOOL_TIMEZONE`) become `overdue` on read; fully paid invoices become `paid` regardless of due date; future-dated invoices revert from `overdue` if their due date moves forward.
- **Monotonic numbering:** `GFYYYY####` admission numbers and `RCPYYYY######` receipts use a transactional `sequences` table and never reuse deleted IDs.
- **No silent writes:**
  - Partial `PUT /classes/:id` and `PUT /subjects/:id` keep assigned teachers unless explicitly set to `null`/`''`.
  - Marks outside `0..max_marks` or for students outside `exam.class_id` return `400` naming the student; blank/`null` clears a mark (`{ saved, cleared }`). Ties rank `1, 1, 3`.
  - Attendance validates `YYYY-MM-DD`, rejects future dates, and validates the whole batch's class roster before writing anything.
- **Versioned schema & FKs:** `PRAGMA user_version = 2`, `PRAGMA foreign_keys = ON`, WAL mode, `busy_timeout = 5000`. Unversioned (v0) databases migrate automatically on boot (major units → paise, dangling FK cleanup, receipt dedupe, phone normalization, sequence initialization), followed by `PRAGMA foreign_key_check`. Unknown newer schema versions fail closed — **take a database backup before upgrading**.
- **Safe account linking:** phone numbers are normalized (`+91 98490…`, `098490…` → `9198490…`); enrolling a sibling links an existing active parent account by normalized phone. A username collision generates a random suffix instead of ever attaching a child to an unrelated account.
- **Session revocation:** changing or resetting a password (or marking staff `left`) increments `token_version`, immediately invalidating all previously issued JWTs for that user.

## Security hardening

- Async `bcrypt` (cost 12; cost 4 under `NODE_ENV=test`) with a dummy-hash comparison when a username does not exist, plus per-IP login rate limiting.
- Strict Content Security Policy: `script-src 'self'` (per-request `'nonce-…'` only for the landing page's JSON-LD), `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'self'`, `form-action 'self'`. No inline scripts or inline event handlers in the SPA.
- Logo uploads accept only PNG/JPEG/WebP/GIF ≤ 2 MB verified by **magic bytes** matching the declared MIME type (SVG/active content rejected); `/uploads/*` is served with `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox` and `X-Content-Type-Options: nosniff`.
- All user-controlled landing-page values are HTML-escaped and theme colors are hex-validated.
- Expected client/data errors map consistently: validation → `400`, auth → `401`/`403`, missing → `404`, UNIQUE/FK conflicts → `409`, oversized bodies/logos → `413` — without leaking stack traces or parser internals.

## Scripts & CI

| Command | Description |
|---|---|
| `npm start` | Start the server (`server/index.js`) |
| `npm run seed` | Explicitly seed demo data on an empty database (`SEED_DEMO=true`) |
| `npm run lint` | ESLint 10 flat config over `server/`, `public/js/`, and `test/` |
| `npm test` | `node:test` regression suite (each test file uses an isolated temp `DB_PATH` & `UPLOAD_DIR`) |
| `npm run check` | Run lint + tests |

GitHub Actions (`.github/workflows/ci.yml`) runs `npm ci`, `npm run lint`, and `npm test` on **Node 22 and Node 24** for pushes and pull requests to `main` (required status checks: `test (22)`, `test (24)`).

## Deployment

### Netlify (`netlify.app`) + a persistent Node backend

> **Important:** Netlify hosts static files and ephemeral serverless functions — it **cannot** run a persistent SQLite database on its own. Deploy the backend to a Node host with a persistent disk (Render, Railway, Fly.io, or a VPS) first, then point Netlify at it. Netlify serves `css/js/img` and `/app` from its CDN and same-origin proxies `/api/*`, `/uploads/*`, `/robots.txt`, `/sitemap.xml`, and `/` (the SEO landing page) to your backend, so no CORS changes are needed.

**Step 1 — Deploy the backend (Dockerfile included):**
```bash
docker build -t schoolmgmt .
docker run -d --name schoolmgmt -p 3000:3000 \
  -e JWT_SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")" \
  -e PUBLIC_BASE_URL="https://your-site.netlify.app" \
  -e TRUST_PROXY=2 \
  -e SCHOOL_TIMEZONE="Asia/Kolkata" \
  -v schoolmgmt-data:/app/data \
  -v schoolmgmt-uploads:/app/uploads \
  schoolmgmt
```
- On **Render**: New → Web Service → Docker, attach a **persistent disk** mounted at `/app/data` (and `/app/uploads`), set `DB_PATH=/app/data/school.db`, `UPLOAD_DIR=/app/uploads`, `JWT_SECRET`, `PUBLIC_BASE_URL`. Free instances have ephemeral disks — use a plan with persistent storage so records survive restarts.
- On **Railway / Fly.io**: deploy from the repo Dockerfile, attach a volume at `/app/data`, set the same env vars.
- `TRUST_PROXY`: count proxy hops between the browser and Node. Use `1` when exposing the backend directly; when traffic goes browser → Netlify proxy → host proxy (Render/Cloudflare) → Node, use `2` (or a CIDR allowlist) so login rate limiting keys on the real client IP. Check your host's docs.
- Leave `SEED_DEMO` unset. On first boot, copy the one-time temporary admin password from the backend logs and sign in at `https://<backend-host>/app` once to verify `/api/health` and login work.

**Step 2 — Connect Netlify:**
1. Netlify → **Add new site → Import an existing project → GitHub** → select `Raghu-Class/schoolmgmt` (`main`).
2. Build settings come from `netlify.toml`: build command `node scripts/build-netlify.js`, publish directory `dist-netlify`, Node `22`.
3. Under **Site configuration → Environment variables**, add:
   - `BACKEND_ORIGIN` = your backend HTTPS origin, e.g. `https://schoolmgmt-api.onrender.com` (no trailing slash, no path).
4. Deploy. Set `PUBLIC_BASE_URL` on the backend to your final Netlify/custom domain so canonical, Open Graph, and `sitemap.xml` URLs match.

If `BACKEND_ORIGIN` is omitted, the Netlify build still succeeds with a warning, but sign-in and API calls will not work until it is set and redeployed.

### Standalone Node host (no Netlify)
`server/index.js` already serves the landing page, SPA, uploads, and API from one process:
```bash
npm ci
NODE_ENV=production JWT_SECRET="<64-hex-chars>" PUBLIC_BASE_URL="https://school.example.edu" npm start
```

## Project layout

```
server/
  index.js            Express app, security headers/CSP, rate limiter, error mapper, landing renderer
  env.js              built-in .env loader (existing env vars win)
  util.js             validation, timezone, minor-unit money, phone normalization, password generator
  db.js               v2 schema, v0→v2 migration, sequences, overdue sync, audit log
  auth.js             JWT secret, apiGate, RBAC matrices, teacher/parent scope guards
  seed.js             safe first-run bootstrap + explicit demo seeder
  templates/          landing.html (server-escaped placeholders)
  routes/             REST endpoints by domain
public/
  index.html          SPA shell (CSP-safe external scripts)
  css/app.css         styles, dark mode, print-light overrides
  js/                 api.js, ui.js, views.js, views2.js, app.js (load order matters)
test/                 node:test suites + helpers.js
.github/workflows/    ci.yml (Node 22 / 24)
data/                 SQLite database (gitignored)
uploads/              uploaded school logos (gitignored)
```

## WhatsApp integration

Messages are composed from templates (`{name}` / `{parent}` placeholders), logged as `queued`, marked `opened` when a staff member clicks through to `wa.me`, and retained in per-sender/admin history. To move from click-to-send deep links to automated delivery, integrate a WhatsApp Business Platform provider (e.g. Meta Cloud API, Twilio, Gupshup) inside `server/routes/messages.js`.
