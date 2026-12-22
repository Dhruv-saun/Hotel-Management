# Hotel Table Manager (first working slice)

QR-based table ordering with a live kitchen queue. Built as a university project.
Design docs: `data-models.docx`, `features-table.docx`, Figma links in `link.txt`.

**Stack:** React (Vite) · Node.js + Express · Socket.IO · PostgreSQL.

## What this slice does

1. A waiter (or admin) **seats a table**; the app issues a random 4-digit **table code**.
2. The guest scans the table QR (`/t/T1`), enters the code, browses the menu and **places an order**.
3. The order appears **live** on exactly one chef's screen; the chef starts it, marks it ready; the waiter marks it delivered.
4. The guest asks for the **bill** (cash, card or UPI) and pays. Payment is **simulated**: it is not a valid invoice.
5. The table closes (rules below).

Not in this slice: waiter calls, stock control/exports, menu editor, kitchen helpers, aging/rebalancing, "later" payment, Hindi.

## Rules and where they are enforced

| Rule | Enforced in |
|---|---|
| One chef per order | `orders.assigned_chef_id NOT NULL`; an order is created for one chef only |
| Tandoor items only by the tandoor chef; the normal chef cooks everything else | `rules.js` (`routingGroup`, `pickChef`), `station_assignments` |
| Items lock once cooking starts | `startCooking` (single atomic `UPDATE ... WHERE status='queued'`) sets `order_items.locked`; edit/cancel take a row lock and refuse |
| UPI tables close automatically once paid **and** delivered | `shouldAutoClose`, called after payment and after delivery |
| Admin closes only cash/card tables (paid + delivered); never UPI | `adminCloseCheck`, admin-only endpoint |
| Bill never lands on another table | bills/orders belong to a session; unique partial index allows one open session per table; a closed table's code is dead and the next seating gets a new session |

**Assumptions I made (please confirm or change):**
- *Mixed baskets are split.* "One chef per order" and "tandoor only by the tandoor chef" conflict for a basket with naan and dal. I split it into one order per routing group (tandoor / everything else), each with its own chef and wait quote, on one bill. The guest sees two orders.
- The tandoor chef cooks only tandoor items; "everything else" goes to chefs assigned the `general` station, least-loaded first (ties: lowest id). If no eligible chef is on duty, the order is refused (HTTP 503) and nothing is created.
- Asking for the bill **ends ordering** for that session, and edit/cancel are refused after it, so the total can't go stale.
- Cash/card payment is confirmed by a waiter or admin ("payment collected"); the guest can only pay UPI.
- After closing, the table goes back to `free` (the `closed` value in the data model is allowed but unused).
- `order_items.unit_price` is an addition to the data model: a price snapshot, so later menu edits don't change old bills.
- The wait quote (`10 + 5*chef load + 2*items`, max 90 min) is a placeholder, fixed at order time.
- Staff login is a name + PIN, tokens held in server memory (restart = log in again). It is development-grade, not production auth.

## Run locally

Needs Node 20+ and PostgreSQL 16 (or Docker).

```bash
docker compose up -d db          # or use your own Postgres; see DATABASE_URL below

cd backend && npm install && npm start     # API + Socket.IO on :3001, creates tables, seeds demo data
cd frontend && npm install && npm run dev  # web app on http://localhost:5173 (proxies /api and sockets to :3001)
```

Environment variables (all optional): `DATABASE_URL` (default `postgres://htm:htm@localhost:5432/htm`), `PORT` (3001), `PUBLIC_URL` (base URL used in QR links, default `http://localhost:5173`), `API_URL` (frontend dev proxy target).

**Demo data** (design scale): 14 tables `T1`–`T14`, 6 waiters, 2 chefs (`Chef Ravi` normal, `Chef Imran` tandoor), 1 admin, 12 menu items. Every seeded staff PIN is `1234`. **Development only; never deploy with it.** The 4 kitchen helpers are not modelled yet.

Try it: log in at `/staff` as Admin (dashboard + table QR codes), Chef Ravi and Chef Imran in other tabs, press **Seat guests** on T1, then open `/t/T1` on a phone-sized window and enter the code.

## Tests

```bash
cd backend
createdb htm_test        # or set TEST_DATABASE_URL; tests TRUNCATE this database, never point it at real data
npm test
```

- `test/rules.test.js`: pure unit tests of the rules.
- `test/api.test.js`: HTTP + Socket.IO tests against a real PostgreSQL: table code and throttling, routing and split baskets, chef-vs-chef refusal, item lock, a concurrent cancel-vs-start race (exactly one wins), no-chef rollback, UPI auto-close, cash/card admin close, role checks, live socket event.

## Verified vs not verified

**Verified (2026-12-22):** all 22 backend tests pass on PostgreSQL 16 / Node 22; the frontend builds; a scripted Chromium run drove the real UI end to end (seat → wrong code → join → mixed order → both chefs saw tickets live without reload → guest saw "cooking started" live → ready → bill → simulated UPI → deliver → table auto-closed).

**Not verified:** real phones and real QR scanning (the QR renders but was not scanned); more than a handful of concurrent users (no load test of the 14-table design scale); behaviour across server restarts mid-service; browsers other than Chromium; accessibility audit; any real payment gateway; deployment (no deploy steps yet). Frontend has no automated tests.

## Known gaps / next steps

Staff auth hardening (real sessions, change PINs); the guest table-code is only 4 digits, mitigated by throttling (5 wrong tries per table per minute) but not by anything stronger; "fake order" protection beyond the code; waiter calls; stock control; aging priority; edit-after-bill flow; GST invoice.
