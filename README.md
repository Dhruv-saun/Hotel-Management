# Hotel Table Manager

QR-based table ordering and kitchen-queue web app for a restaurant / hotel dining room (Dehradun pilot scale: **14 tables, 6 waiters, 2 chefs [1 tandoor + 1 general], 4 kitchen helpers, 1 admin**).

> **Note:** Payments are **simulated** behind a single provider interface (`backend/src/payment.js`). A simulated payment is **not** a valid tax/GST invoice.

---

## Design Links (Figma)

- [Feature map (FigJam)](https://www.figma.com/board/G8EXrNoxUDj2B6yFCdJW0w/QR-Restaurant-Ordering---Feature-Map?t=hb4ATLeqgXrR5MHC-0&fuid=1696430904168087890)
- [Wireframes](https://www.figma.com/design/Qu9AeGkkj1zut8nzKCpWmp/Hotel-Table-Manager-%E2%80%93-Wireframes?node-id=0-1&p=f&t=YK6aZKJeR2tMK4HF-0)
- [High-fidelity prototype](https://www.figma.com/proto/q6XX5DGxJlgnxtJvsi7GCV/Hotel-Table-Manager-%E2%80%93-High-Fidelity-Prototype?node-id=1-3&prev-plan-id=1696430907615865718&prev-plan-type=team&prev-selected-view=recentsAndSharing&prev-tab=recently-viewed)
- [User flow](https://www.figma.com/board/R4lhGT06lzLVmGy7vbIhXA/userflow?node-id=0-1&p=f&t=sPF4ERjUTZ7pDyxM-0)

Design/spec documents: [`ANTIGRAVITY_SPEC.md`](docs/ANTIGRAVITY_SPEC.md), `data-models.docx`, `features-table.docx`.

---

## Architecture & Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18 (Vite), React Router, `qrcode.react`, `socket.io-client` |
| Backend | Node.js 20+, Express 4 |
| Realtime | Socket.IO (authenticated rooms: `waiter`, `admin`, `chef`, `chef:<id>`, `helper`, `session:<id>`, `menu`) |
| Database | PostgreSQL 16 (`pg`, transactional integrity + unique partial indexes) |
| Auth | Signed JWT (`AUTH_SECRET`) + `bcryptjs` PIN hashes; default PIN `1234` blocked in production |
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
    schema.sql                Idempotent PostgreSQL 16 schema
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
  src/
    App.jsx                   Routes: /, /t/:label, /staff, /waiter, /chef, /helper, /admin
    api.js                    REST + Socket.IO client helpers
    i18n/                     English strings structured for future Hindi
    components/Shared.jsx     RoleHeader, StatusBadge, Modal, ChangePinModal
    pages/
      Home.jsx                Role chooser + quick table links
      Guest.jsx               QR menu, code gate, cart, split-order notice, edit/cancel, call waiter, bill/UPI
      StaffLogin.jsx          Staff name + PIN login
      Waiter.jsx              Calls (accept), ready orders (delivered), seat tables & collect cash/card
      Chef.jsx                Station queue (oldest first), start/ready/reject, stock/block, empty-items report
      Helper.jsx              Light screen: ready tickets -> handed to waiter
      Admin.jsx               Table dashboard, close cash/card, setup (tables/staff/stations/menu/QRs), payments, alerts, CSV/XLSX export
  src/tests/app.test.jsx      Vitest + Testing Library frontend tests
docs/
  ANTIGRAVITY_SPEC.md         Original build specification
  ASSUMPTIONS.md              Documented assumptions
  OPEN_QUESTIONS.md           Open decisions pending owner confirmation
```

---

## Quick Start (Local Development)

### 1. Copy environment file

```bash
cp .env.example .env
```

On PowerShell:

```powershell
Copy-Item .env.example .env
```

### 2. Start PostgreSQL 16

```bash
docker compose up -d db
```

This creates both `htm` (app database) and `htm_test` (test database).

### 3. Install dependencies, initialize schema, and seed

```bash
cd backend
npm install
npm run db:init
npm run db:seed
```

> Dev seed sets all staff PINs to `DEV_SEED_PIN` (default `1234` in development only). `npm run db:seed` **refuses** to run with a default PIN when `NODE_ENV=production`.

### 4. Start backend & frontend

In terminal 1 (backend):

```bash
cd backend
npm run dev
```

In terminal 2 (frontend):

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`.

---

## Running Tests & Build

### Backend unit tests (no database required)

```bash
cd backend
npm run test:unit
```

### Backend full suite (unit + PostgreSQL API/Socket.IO integration tests)

Ensure PostgreSQL is running and `TEST_DATABASE_URL` points to `htm_test`:

```bash
cd backend
npm test
```

### Simulated dinner-rush test (14 tables, 6 waiters, 2 chefs)

With backend running and seeded:

```bash
cd backend
node tests/dinner-rush.js
```

### Frontend tests & production build

```bash
cd frontend
npm test
npm run build
```

---

## Environment Variables

See `.env.example` for the full list. Key variables:

- `DATABASE_URL` — PostgreSQL connection string for the app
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
- `VITE_API_URL` — Backend URL used by the Vite frontend

---

## Key Business Rules Implemented

- **Tandoor rule (7.3):** `Chef Vikram (Tandoor)` is seeded with `tandoor`, `general`, and `grill` stations; `Chef Asha (General)` has `general`. Tandoor orders **never** go to a non-tandoor chef. General orders go to the least-loaded eligible chef (tandoor chef included).
- **One chef per order (7.2):** Each order has `assigned_chef_id NOT NULL` and emits `order:new` only to `chef:<id>`.
- **One order per checkout (7.6, decided):** Items placed together form a single order on the table's bill; later additions create a new order on the same bill. Mixed-station orders go to an eligible chef covering all stations. See `docs/OPEN_QUESTIONS.md`.
- **Staff void (7.12):** `POST /api/staff/orders/:id/void` (waiter/admin, queued orders only), exposed in the Admin table detail modal.
- **Chef-helper requests:** Chefs send live prep requests to helpers (`/api/chef/helper-requests`), who accept and mark them done (`/api/helper/requests/...`).
- **Per-tab staff logins:** Each browser tab keeps its own staff session via the private `/staff` login form.
- **Table closing (7.1):**
  - **UPI:** Auto-closes only when `payment_status = 'paid'` **and** all orders are delivered/terminal. Admin cannot close UPI tables.
  - **Cash/Card:** Admin closes only when paid **and** all orders are delivered/terminal.
- **Cancel vs Start race (7.7):** Decided by a single atomic conditional `UPDATE ... WHERE status = 'queued'` in PostgreSQL.
- **Stock & blocking (7.10):** Out-of-stock (`<= 0`) or blocked dishes are hidden from guests and pushed live via Socket.IO. Stock is reserved on order creation and returned on cancel/reject.
- **Waiter calls (7.11):** Broadcast to all on-duty waiters, first-accept-wins atomically, restart-safe server-side escalation timer sets `escalated = true` and re-alerts waiters + admin.

---

## Real-Phone QR Verification Checklist

1. Run the backend and frontend on your LAN IP (`PUBLIC_URL=http://<LAN_IP>:5173`, `VITE_API_URL=http://<LAN_IP>:4000`).
2. Sign in as **Admin**, open **Setup**, and print or display the QR sheet.
3. Scan a table QR (e.g., `T1`) on a real phone camera — confirm it opens `/t/T1` with no install prompt.
4. Seat `T1` from the **Waiter** screen on another device, enter the generated code on the phone, and complete a full order → cook → ready → helper handoff → deliver → bill → pay flow.

---

## Deployment Notes

- Set `NODE_ENV=production`, a strong random `AUTH_SECRET`, and managed PostgreSQL `DATABASE_URL`.
- Never seed default PIN `1234` in production; create initial admin/staff accounts with unique PINs.
- Build the frontend (`npm run build`) and serve `frontend/dist` behind HTTPS (e.g., Nginx/Caddy/Cloudflare) with SPA fallback to `index.html`, and reverse-proxy `/api` and `/socket.io` to the Node backend.
