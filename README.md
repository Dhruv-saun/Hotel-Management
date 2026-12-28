# Hotel Table Manager

QR-based table ordering and kitchen-queue web app for a restaurant / hotel dining room (Dehradun pilot scale: **14 tables, 6 waiters, 2 chefs [1 tandoor + 1 general], 4 kitchen helpers, 1 admin**).

> **Note:** Payments are **simulated** behind a single provider interface (`backend/src/payment.js`). A simulated payment is **not** a valid tax/GST invoice.

---

## Architecture & Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18 (Vite), React Router, `qrcode.react`, `socket.io-client` |
| Backend | Node.js 20+, Express 4 |
| Realtime | Socket.IO (authenticated rooms: `waiter`, `admin`, `chef`, `chef:<id>`, `helper`, `session:<id>`, `menu`) |
| Database | PostgreSQL 16 (`pg`, transactional integrity + unique partial indexes) |
| Auth | Signed JWT (`AUTH_SECRET`) + `bcryptjs` PIN hashes; default PIN `1234` blocked in production |
| Sessions | Per-tab independent logins (`sessionStorage`) — run Admin, Waiter, Chef, Helper & Guest side by side in separate tabs |
| Export | `exceljs` (XLSX) + RFC-4180 CSV |

---

## Project Structure

```
docker-compose.yml            PostgreSQL 16 + init script for htm_test
.env.example                  All environment variable names (no real secrets)
backend/
  src/
    config.js                 Environment config & production assertions
    db.js                     pg Pool + withTx helper
    schema.sql                Idempotent PostgreSQL 16 schema (incl. helper_requests)
    initDb.js                 Applies schema.sql
    seed.js                   Seeds 14 tables, 13 staff, stations & sample menu
    rules.js                  Pure business rules (unit-tested)
    auth.js                   JWT + bcrypt PIN auth & role middleware
    payment.js                SimulatedPaymentProvider interface
    throttle.js               Wrong table-code throttling (5/min per table & IP)
    waiterCalls.js            Restart-safe 60s waiter call escalation scheduler
    rebalancer.js             Aging-priority queued-order rebalancer
    export.js                 CSV & XLSX order exports
    service.js                Transactional business logic
    app.js                    Express REST API + Socket.IO wiring
    server.js                 Entrypoint with background jobs & graceful shutdown
  tests/
    rules.test.js             Pure unit tests (no DB required)
    api.test.js               HTTP + Socket.IO integration tests (uses TEST_DATABASE_URL)
    dinner-rush.js            14-table / 6-waiter / 2-chef concurrency test script
frontend/
  public/dishes/              14 local verified dish photos (offline-safe, lazy-loaded)
  src/
    App.jsx                   Routes: /, /t/:label, /staff, /waiter, /chef, /helper, /admin
    api.js                    REST + Socket.IO client helpers (per-tab sessionStorage)
    style.css                 Warm hospitality theme + frosted glass sidebar + responsive grids
    i18n/                     English strings structured for future Hindi
    components/Shared.jsx     StaffShell (glass sidebar), KpiCard, RoleHeader, StatusBadge, Modal, ChangePinModal
    pages/
      Home.jsx                Hero banner, role chooser + quick QR table links
      Guest.jsx               QR menu (lazy photo grid), live code gate, qty stepper, cart, 4-step order tracker, edit/cancel, call waiter, bill/UPI
      StaffLogin.jsx          Private name + PIN login (no public staff dropdown)
      Waiter.jsx              Glass sidebar + KPI cards, help calls (accept), ready orders (delivered), seat tables & collect cash/card
      Chef.jsx                Glass sidebar + KPI cards, Queued/Cooking columns, stock/block, Call Helpers prep requests
      Helper.jsx              Glass sidebar + KPI cards, 3-column Overview (prep requests + ready handoffs + done)
      Admin.jsx               Glass sidebar + KPI cards, Floor + dark Table Detail split, Void action, Payments mode bars, Setup (add/remove tables & staff, stations, menu, printable QRs), Alerts, CSV/XLSX export
  src/tests/app.test.jsx      Vitest + Testing Library frontend tests
docs/
  ASSUMPTIONS.md              Documented assumptions
  OPEN_QUESTIONS.md           Decisions & deferred/future items
```

---

## Quick Start (Local Development)

### 1. Copy environment file

On PowerShell:

```powershell
Copy-Item .env.example .env
```

Or on bash:

```bash
cp .env.example .env
```

### 2. Start PostgreSQL 16 (Docker Desktop must be running)

```powershell
docker compose up -d db
```

This creates both `htm` (app database) and `htm_test` (test database).

### 3. Install dependencies, initialize schema, and seed

```powershell
cd backend
npm install
npm run db:init
npm run db:seed
```

> Dev seed sets all staff PINs to `DEV_SEED_PIN` (default `1234` in development only). `npm run db:seed` **refuses** to run with a default PIN when `NODE_ENV=production`.
>
> A local dev credentials sheet (`docs/staff-credentials.docx`) is excluded from Git via `.gitignore`.

### 4. Start backend & frontend

In terminal 1 (backend):

```powershell
cd backend
npm start
```

In terminal 2 (frontend):

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`.

---

## Running Tests & Build

### Backend unit tests (no database required)

```powershell
cd backend
npm run test:unit
```

### Backend full suite (unit + PostgreSQL API/Socket.IO integration tests)

Ensure PostgreSQL is running and `TEST_DATABASE_URL` points to `htm_test`:

```powershell
cd backend
npm test
```

Latest verified result (unit suite **25/25** passed after adding staff login lockout; full **29/29** PostgreSQL 16 suite previously passed before the latest 1 unit test — **30** total `it()` blocks across `rules.test.js` + `api.test.js`).

### Simulated dinner-rush test (14 tables, 6 waiters, 2 chefs)

With backend running and seeded:

```powershell
cd backend
node tests/dinner-rush.js
```

### Frontend tests & production build

```powershell
cd frontend
npm test
npm run build
```

---

## Key Business Rules Implemented

- **One order per checkout on one bill (7.6 — decided):** Mixed-station baskets create **one single order** on the session's bill (`selectChefForOrderStations` in `backend/src/rules.js`), routed to an eligible on-duty chef covering all stations in the order. Adding more items later creates a new order attached to the **same bill**.
- **Tandoor rule (7.3):** `Chef Vikram (Tandoor)` is seeded with `tandoor`, `general`, and `grill` stations; `Chef Asha (General)` has `general`. Tandoor items **never** go to a non-tandoor chef.
- **Edit / cancel until cooking starts (7.7 — decided):** Guests can edit or cancel any `queued` order until the cook starts cooking — even if a pending bill exists (the bill total recalculates atomically). Locked once cooking starts or the bill is paid.
- **Cancel vs Start race (7.7):** Decided by a single atomic conditional `UPDATE ... WHERE status = 'queued'` in PostgreSQL.
- **Staff Void order (7.12 — decided):** Waiters/Admins can void `queued` orders (`POST /api/staff/orders/:id/void`), returning reserved stock and syncing pending bills.
- **Chef → Helper live prep requests (Section 4 — decided):** Chefs send quick prep tasks (*Chop onions*, *Make dough ready*, *Prep veggies*, *Clean station*, or custom text) to helpers in real time (`helper_requests` table). Helpers **Accept** and **Mark Done** live.
- **Table closing (7.1):**
  - **UPI:** Auto-closes only when `payment_status = 'paid'` **and** all orders are delivered/terminal. Admin cannot close UPI tables.
  - **Cash/Card:** Admin closes only when paid **and** all orders are delivered/terminal.
- **Stock & blocking (7.10):** Out-of-stock (`<= 0`) or blocked dishes are hidden from guests and pushed live via Socket.IO. Stock is reserved on order creation and returned on cancel/reject/void.
- **Waiter calls (7.11):** Broadcast to all on-duty waiters, first-accept-wins atomically, restart-safe server-side escalation timer sets `escalated = true` and re-alerts waiters + admin.
- **Private staff auth:** Login screen accepts **Staff name + PIN** directly (no public employee dropdown); `GET /api/staff` requires authenticated **Admin** role. Each browser tab maintains an independent session via `sessionStorage`.
- **Admin Setup management:** Add and remove tables, chefs, waiters, helpers, stations, and menu items (with safety checks preventing removal of active orders, open tables, or the logged-in admin account).
- **Live guest table code gate:** Guest screens auto-update via `table:status_changed` the instant a waiter seats the table.

---

## UI Highlights

- **Frosted Glassmorphism Sidebar (`StaffShell`):** Translucent dark forest glass sidebar (`backdrop-filter: blur(22px)`) with ambient warm highlights, active amber-gold glass pill, live status dot, user avatar, `Change PIN`, and `Sign out`. Adapts to a slim icon rail on tablets and a frosted bottom nav bar on phones.
- **Editorial Typography:** `Fraunces` display headings + `Plus Jakarta Sans` UI text.
- **Responsive Guest Dish Grid:** Lazy-loaded local food photos (`frontend/public/dishes/*.jpg`) with station pill overlays and `−`/`+` quantity steppers that allow typing numbers directly.
- **Live Order Stepper:** 4-step progress tracker (`Queued` → `Cooking` → `Ready` → `Delivered`) on guest orders.

---

## Environment Variables

See `.env.example` for the full list:

- `DATABASE_URL` — PostgreSQL connection string for the app (can be swapped to Supabase Postgres later)
- `TEST_DATABASE_URL` — Separate PostgreSQL database for tests (truncated by tests)
- `PORT` — Backend HTTP port (default `4000`)
- `NODE_ENV` — `development` or `production`
- `PUBLIC_URL` — Base URL encoded into printed table QR codes
- `AUTH_SECRET` — **Required** in production (min 16 random characters) for JWT signing
- `AUTH_TOKEN_TTL_HOURS` — Staff JWT lifetime in hours (default `12`)
- `DEV_SEED_PIN` — Dev-only seed PIN (ignored/forbidden in production)
- `TABLE_CODE_LENGTH` — Numeric table code length, 4 to 6 digits (default `4`)
- `CALL_ESCALATION_SECONDS` — Seconds before an unaccepted waiter call escalates (default `60`)
- `REBALANCE_AFTER_MINUTES` — Minutes a queued order can wait before rebalancing to a freer eligible chef (default `5`)
- `REBALANCE_INTERVAL_SECONDS` — How often the rebalancer checks queued orders (default `30`)
- `TRUST_PROXY` — Reverse-proxy hop count for accurate `req.ip` behind Cloudflare/Nginx (default `1`)
- `CORS_ORIGINS` — Comma-separated allowed browser origins (`PUBLIC_URL` is always allowed)
- `STAFF_LOGIN_MAX_ATTEMPTS` — Max failed staff PIN login attempts before lockout (default `5`)
- `STAFF_LOGIN_WINDOW_MINUTES` — Lockout window in minutes for staff login throttling (default `15`)
- `VITE_API_URL` — Backend URL used by the Vite frontend on localhost (proxies `/api` & `/socket.io` same-origin over tunnels/LAN)

---

## Real-Phone QR Verification Checklist

1. Run the backend and frontend on your LAN IP (`PUBLIC_URL=http://<LAN_IP>:5173`, `VITE_API_URL=http://<LAN_IP>:4000`).
2. Sign in as **Admin**, open **Setup**, and print or display the QR sheet.
3. Scan a table QR (e.g., `T1`) on a real phone camera — confirm it opens `/t/T1` with no install prompt.
4. Seat `T1` from the **Waiter** screen on another device, enter the generated code on the phone, and complete a full order → cook → helper handoff → deliver → bill → pay flow.

---

## Deployment Notes

- Set `NODE_ENV=production`, a strong random `AUTH_SECRET`, and managed PostgreSQL `DATABASE_URL` (e.g., Supabase Postgres, Neon, or RDS).
- Never seed default PIN `1234` in production; create initial admin/staff accounts with unique PINs.
- Build the frontend (`npm run build`) and serve `frontend/dist` behind HTTPS (e.g., Nginx/Caddy/Cloudflare) with SPA fallback to `index.html`, and reverse-proxy `/api` and `/socket.io` to the Node backend.
