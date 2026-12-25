# Hotel Table Manager: Build Specification for Google Antigravity

> **How to use this file.** Give this whole file to the Antigravity agent as its task brief. It is self-contained. Everything marked **[DECIDED]** was decided by the project owner (Dhruv) in the project chat. Everything marked **[ASSUMPTION]** is a default chosen to fill a gap; build it, but keep it easy to change and list it in your final report. Do not invent features, numbers or facts that are not here. If something is missing and blocks you, choose the simplest option, mark it `// ASSUMPTION:` in code, and list it in `docs/ASSUMPTIONS.md`.

---

## 1. Goal

Build **Hotel Table Manager**: a QR-based table-ordering and kitchen-queue web app for a restaurant / hotel dining room.

**Problem it solves** (project owner's words, summarised): in a restaurant with many tables, even with enough staff, it becomes unclear which table ordered what and how much; kitchen load is uneven across chefs; a bill can attach to the wrong table (for example a new guest at a vacated table inheriting the previous bill); and guests wait for help.

**Context.** University project with a planned pilot in **Dehradun** with a real restaurant owner (run alongside the existing process first). Design scale: **14 tables, 6 waiters, 2 chefs (1 tandoor chef + 1 normal chef), 4 kitchen helpers, 1 admin**. At this scale the main risk is rule correctness (no duplicate tickets, no cross-table bills, atomic state changes), not performance.

**Payment is simulated.** A simulated payment is not a valid invoice. Put payment behind one interface so real UPI can be added later.

**Not commercial scope.** Education/research project; no real payment gateway, no real customer data.

---

## 2. Stack and reasons **[DECIDED]**

The owner agreed to each layer after discussing alternatives.

| Layer | Choice | Why | Why not the alternative |
|---|---|---|---|
| Frontend | **React** (Vite), React Router, `qrcode.react`, `socket.io-client` | Guests scan a QR and need a browser with no install; staff use any tablet/phone browser. One codebase for four roles; handles live-updating lists (chef queue) well. | Flutter/React Native force guests to install an app, which breaks the QR flow. Plain HTML gets messy at ~36 screens. |
| Backend | **Node.js 20+ with Express** | Same language as the frontend; strong real-time support. | Python (Django/FastAPI) is fine but means two languages and more setup for live updates. Spring Boot is heavy for 14 tables. |
| Live updates | **Socket.IO (WebSockets)** | New order must reach one chef instantly; a waiter call must reach all waiters at once; the 60-second escalation is easier to make exact with pushes. | Polling adds delay and load. |
| Database | **PostgreSQL 16** | Data is relational (sessions, orders, items, bills); rules such as one chef per order and the cancel-vs-start race need transactions and constraints. | MongoDB would make us enforce relations ourselves. |

Deliverable is a **web app** (responsive: guest on phone, kitchen on tablet, waiter on phone, admin on desktop). Not an installable mobile app.

---

## 3. What is already built vs not

A first working slice exists in `hotel-table-manager/code/` (backend + frontend + README + docker-compose). **Use it as the starting point: read it first, keep what is sound, extend it.** If you restructure, preserve behaviour and keep or improve the tests.

### 3.1 Already built (and what was verified)

- Backend (Express + Socket.IO + `pg`): `src/app.js` (routes + sockets), `service.js` (transactional logic), `rules.js` (pure business rules), `schema.sql` (idempotent), `seed.js`, `auth.js`, `config.js`, `db.js`.
- Frontend (React/Vite): `Guest.jsx`, `Staff.jsx`, `api.js`, `style.css`, `main.jsx`. Routes: `/` home, `/t/:label` guest, `/staff` staff.
- Flow working end to end: waiter/admin seats table → 4-digit code → guest scans `/t/T1`, enters code → browses menu → places order → order appears live on exactly one chef's screen → chef starts, marks ready → waiter marks delivered → guest asks for bill (cash/card/UPI) → simulated payment → table closes per rules.
- Rules implemented: one chef per order; tandoor items only to tandoor chef; items lock when cooking starts (atomic `UPDATE ... WHERE status='queued'`); UPI auto-close; admin closes only cash/card tables; one open session per table (unique partial index); price snapshot per order line; wrong-code throttling (5 tries / table / minute).
- Tests: 22 backend tests (unit rules + HTTP/Socket.IO against real PostgreSQL), reported passing on PG16 / Node 22. A scripted Chromium run drove the real UI end to end (2026-12-22).

### 3.2 Not built yet (your work)

Waiter calls and 60-second escalation; stock control and sold-out hiding; blocked-dish handling; empty-items report; admin menu editor and setup screens (tables/staff/stations); admin payment history; spreadsheet export; kitchen helpers; aging priority and queued-order rebalancing; "add more items after cooking starts" polish; Hindi/English; real staff auth hardening; frontend automated tests; deployment steps; load test; real-phone/QR verification.

### 3.3 Known gaps in the existing slice to fix

1. Staff login is dev-grade: name + PIN, tokens in server memory, every seeded PIN is `1234`. Replace with signed sessions/JWT (secret from env), PIN change, and no default PIN in production mode.
2. The guest table code is only 4 digits (mitigated by throttling). Keep the waiter-given code (decided) but consider 4-6 digits with per-IP throttling too.
3. The frontend has no tests.
4. Kitchen helper role does not exist in schema (`staff.role` allows only chef/waiter/admin).

---

## 4. Roles **[DECIDED unless noted]**

| Role | Device | Login | Responsibilities |
|---|---|---|---|
| **Guest** | Own phone browser | None. Scan table QR, then enter the table code the waiter gives | Browse menu, order, add notes, see fixed wait quote, edit/cancel before cooking, add more items, call waiter, ask for bill, pay |
| **Waiter** (6) | Phone | Staff login | Seat table (generates code and tells guest), receive and accept help calls, mark orders delivered, collect cash/card |
| **Kitchen chef** (2) | Tablet | Staff login | See own queue, start cooking, mark ready, set stock quantities, block/unblock dishes, send empty-items list to admin |
| **Kitchen helper** (4) | Tablet/phone (**[ASSUMPTION]**: light screen) | Staff login | Per the owner: help in the kitchen (cleaning, chopping) and take the food to the waiters so they can serve. Minimal scope: see "ready" tickets and mark "handed to waiter". Helpers never receive cooking tickets. |
| **Admin** (1+) | Desktop | Staff login | Table dashboard, close cash/card tables, setup (tables, staff, stations, menu), payment history, spreadsheet export, see kitchen stock updates/empty-items lists, see escalated waiter calls |

---

## 5. Features

Priority labels come from the project's features table (`features-table.docx`). **Must have** = build in the core milestones. **Later** = build after core is working, but within this brief.

### Guest
| Feature | Functionality | Priority |
|---|---|---|
| QR menu | Scan table QR (`/t/<label>`) to open menu on own phone with details, prices and live availability | Must |
| Table code | Waiter gives a code at seating; guest enters it before ordering; code expires when the table closes. No guest login | Must |
| Ordering | Choose items and quantity, add notes ("extra spicy", "no onion"), pick payment mode | Must |
| Wait time | A fixed, pessimistic quote per order, never changed afterwards; if late, show a status message instead | Must |
| Edit / cancel | Only until cooking starts; items being cooked are locked | Later |
| Add more items | Creates a **separate order with its own wait quote**, on the **same bill**, even after cooking has started on earlier orders | Later |
| Call waiter | Request goes to **all on-duty waiters** | Must |
| Bill | One bill per table session; **payment after the meal**; simulated payment | Must |

### Kitchen
| Feature | Functionality | Priority |
|---|---|---|
| Order queue | Each order goes to exactly one chef, never duplicated on another screen | Must |
| Station routing | Tandoor (and grill, see 7.5) items only to the chef assigned to that station; other items to the least-loaded eligible chef | Must |
| Aging priority | Old tickets in a chef's queue are cooked before newer ones; if cooking has not started, a queued order can be rebalanced to a freer chef | Later |
| Stock control | Kitchen sets quantity per dish and can block dishes; out-of-stock or blocked dishes are hidden from guests | Must |
| Empty-items list | Kitchen sends the list of missing items to admin | Later |
| Blocked-dish handling | Queued orders containing a newly blocked dish get a **reject** action; guest is notified | Later |

### Waiter
| Feature | Functionality | Priority |
|---|---|---|
| Seat table | Generate the table code and tell the guest | Must |
| Call alerts | All waiters notified; first to **Accept** claims it and it disappears from the others; if nobody accepts in ~60 s it re-alerts everyone and flags admin | Must |
| Delivery | Mark orders delivered; collect cash/card | Must |

### Admin
| Feature | Functionality | Priority |
|---|---|---|
| Table dashboard | Each table shown as free / occupied / running / delivered | Must |
| Table closing | See rule 7.1 | Must |
| Setup | Manage tables, chefs, waiters, stations, and a menu editor (login required) | Must |
| Payment history | Record of all payments | Later |
| Spreadsheet export | One-click export of orders (CSV and/or XLSX) | Later |
| Kitchen alerts | Receives stock updates and empty-items lists from the kitchen | Later |

---

## 6. Data model

Source: `data-models.docx`, plus the implemented `schema.sql`. Keep table names as in the existing schema (`restaurant_tables` because `TABLE` is an SQL keyword).

| Entity | Fields (type) | Notes |
|---|---|---|
| **Table** (`restaurant_tables`) | id PK; label (unique, e.g. "T12"); qr_link (URL); status `free/seated/closed` | Implemented slice returns the table to `free` on close |
| **TableSession** | id; table_id FK; code; start_time; close_time (null while open); seating_waiter_id FK | Unique partial index: at most one open session per table. Code dies on close |
| **MenuItem** | id; name; description; price; category; station; stock_quantity; blocked | Hidden from guests when `blocked` or `stock_quantity <= 0` |
| **Order** | id; session_id FK; time_quote (minutes, fixed); status `queued/cooking/ready/served/cancelled`; assigned_chef_id FK NOT NULL; station_group; created_at | `created_at` drives aging priority. A `reject_reason`/`rejected` marker is an **[ASSUMPTION]** addition for blocked-dish handling |
| **OrderItem** | id; order_id FK; menu_item_id FK; quantity ≥ 1; **unit_price** (price snapshot, an addition to the original model); special_note; locked | `locked` set when cooking starts |
| **Bill** | id; session_id FK **unique**; total; payment_mode `cash/card/upi` (original model also lists `later`); payment_status `pending/paid` (original lists `later`) | The owner said payment happens after eating, so "later" is not needed as a bill state; if you add it, document it |
| **Staff** | id; name; role `chef/waiter/admin` (**add `helper`**); on_duty; pin_hash | Only on-duty staff receive work |
| **StationAssignment** | id; chef_id FK; station; unique (chef_id, station) | Drives routing |
| **WaiterCall** | id; session_id FK; created_at; status `open/accepted`; accepted_by_id FK nullable; escalated boolean | `escalated` set when unaccepted after ~60 s |
| **EmptyItemsReport** | id; reported_by_id FK; menu_item_id FK; reported_at | Shown to admin |
| **PaymentRecord** | id; bill_id FK; amount; mode; paid_at | Powers payment history |

Add whatever indexes and constraints you need so that invalid states are unrepresentable (see section 7).

---

## 7. Business rules (non-negotiable)

### 7.1 Table closing **[DECIDED]**
- **Admin closes only cash and card tables**, and only when the bill is paid **and** all orders are delivered.
- **UPI (online) tables are never closed by admin.** They **auto-close once payment is done AND all orders are delivered** (whichever happens last triggers the check). If paid but food not yet delivered, show "paid, waiting for food".
- On close: session gets `close_time`, the code stops working, table returns to `free`. The next guest at that table gets a **new session** and never inherits the old bill or orders.
- Implemented in `rules.js` as `shouldAutoClose` and `adminCloseCheck`; keep these as pure, unit-tested functions.

### 7.2 One chef per order **[DECIDED]**
Every order has exactly one assigned chef (`assigned_chef_id NOT NULL`); a ticket appears on exactly one chef's screen, never duplicated.

### 7.3 Tandoor rule **[DECIDED]**
Tandoor items are cooked **only by the tandoor chef**. The owner's clarification: there are 2 chefs, one tandoor chef and one normal chef; **both can cook normal (non-tandoor) food**; tandoor-related food only by the tandoor chef.

> **Conflict to resolve:** the existing slice makes the tandoor chef cook *only* tandoor items (the normal chef is the only `general` chef). The owner's wording says the tandoor chef can also cook normal food. **Implement the owner's rule:** seed the tandoor chef with both `tandoor` and `general` stations, so non-tandoor orders go to the least-loaded of both chefs, and tandoor orders go only to the tandoor chef. Keep it configurable via StationAssignment. Update tests accordingly.

### 7.4 Load balancing and aging **[DECIDED, details open]**
- New order goes to the **least-loaded eligible on-duty chef** (ties: lowest id).
- A ticket can be moved to another chef **only while `queued`**. Once a chef starts it, it stays with that chef.
- **Aging priority:** older tickets in a chef's queue are shown/cooked first. The exact rule and time limit were **not decided**. **[ASSUMPTION]** Sort each chef's queue by `created_at` ascending, and if a queued ticket has waited longer than a configurable `REBALANCE_AFTER_MINUTES` (default 5) and another eligible chef has a shorter queue, move it (atomically, only if still `queued`) and update both screens live. Make the threshold an env var and document it.
- If no eligible chef is on duty, refuse the order (HTTP 503) and create nothing (already implemented).

### 7.5 Stations
Only `tandoor` is special in the implemented slice (`routingGroup`: tandoor vs general). The owner's brief also names **grill** as a station routed to the chef who makes it. **[ASSUMPTION]** Generalise routing: each menu item has a `station`; an order group's station must be in the assigned chef's StationAssignments; `general` is the default. Admin can add stations and assign chefs to them in Setup. Stations and numbers of tables/chefs/waiters are admin-managed, not hard-coded.

### 7.6 Split baskets **[OPEN QUESTION, pending owner's confirmation]**
A basket mixing tandoor and non-tandoor items cannot satisfy "one chef per order" and "tandoor only by the tandoor chef" in a single order. The slice **splits the basket into one order per routing group**, each with its own chef and own wait quote, **on one bill**; the guest sees two orders. The owner has **not yet confirmed** this. **Build it as implemented, behind a clearly named function so it can be changed**, and keep the guest UI clear that it is "one checkout, two kitchen orders". Record it as an open question in the README.

### 7.7 Locking, edit, cancel **[DECIDED]**
- Edit/cancel only while the order is `queued`. Starting to cook sets `locked` on its items.
- The cancel-vs-start race is decided by **one atomic state change on the server** (row lock / single conditional `UPDATE`); exactly one wins (already tested).
- After cooking starts, the guest may **add new items**; they become a **new order** with its own quote on the same bill. Items already cooking can't be changed or removed.
- **[ASSUMPTION, from slice]** Asking for the bill ends ordering for that session, and edit/cancel are refused afterwards, so the total cannot go stale. Edit-after-bill flow is not designed.

### 7.8 Wait-time quote **[DECIDED, formula placeholder]**
Quote is computed **once at order time**, per station, pessimistically, **never recomputed**; if late, show a status message ("taking longer than quoted") instead. Record **quoted vs actual** time (store `ready_at`/`started_at` so this can be reported). Current placeholder formula: `min(90, 10 + 5*chefLoad + 2*totalQuantity)` minutes. Keep it in one function. "Order early" means: if the order is ready before the shown time, it is simply dispatched early (good).

### 7.9 Billing **[DECIDED]**
- Bills belong to a **table session**, never to a table. No item can land on another table's bill; a new guest at a vacated table starts a new session.
- One bill per session (unique FK). Payment is **after eating**. Payment is **simulated**; guest can pay UPI in-app; **cash/card are confirmed by a waiter or admin** ("payment collected").
- Money values: use `NUMERIC`, never floats. Snapshot unit price on each order line.

### 7.10 Stock and availability **[DECIDED]**
- **Kitchen sets quantity per dish and can block/stop a dish** according to available resources. Stock carries over until changed (not reset daily).
- When quantity reaches 0, or the dish is blocked, **it is hidden from the guest menu** (menu endpoint filters it, and the live menu updates via Socket.IO).
- **[ASSUMPTION]** Stock is **reserved when an order is placed** (decrement in the same transaction as order creation, reject if insufficient) and **returned when an order is cancelled/rejected**.
- Blocking a dish that is already in queued orders: those orders get a **reject action** for the chef; the guest is notified live. Cooking orders are unaffected.
- A dish with no eligible chef is **flagged, not silently queued**.
- One availability notion shared by admin and kitchen (blocked flag + quantity).

### 7.11 Waiter calls **[DECIDED]**
- Guest "Call waiter" creates a `WaiterCall` and notifies **all on-duty waiters** (Socket.IO room).
- **First Accept wins** (atomic conditional update); it disappears from other waiters' screens; guest sees "waiter is on the way".
- If still `open` after **60 seconds**, **re-alert all waiters and set `escalated = true`** so the admin dashboard flags it. Implement with a server-side timer that survives restarts (on startup, re-schedule open calls from DB), not a client timer.
- Throttle repeated calls from one table (**[ASSUMPTION]**: one open call per session at a time).

### 7.12 Guest access and fake-order protection **[DECIDED + OPEN]**
- No guest login. QR opens the menu; **ordering requires the waiter-given table code** (decided; the tabletop-display and "show code in popup" ideas were considered and dropped). Code expires when the table closes. Throttle wrong codes.
- Protection beyond the code is **listed as an open item**; do not invent more. Optional low-cost **[ASSUMPTION]**: staff can void an order.

### 7.13 Staff access
Staff screens require login (name + PIN is the minimum agreed idea; hardening is your task, see 3.3). Role checks on every staff endpoint and socket room. Admin-only: setup, close table, export, payment history.

---

## 8. Screens

Design sources (Figma, owner-approved):
- Feature map (FigJam): https://www.figma.com/board/G8EXrNoxUDj2B6yFCdJW0w
- Wireframes (Figma design): https://www.figma.com/design/Qu9AeGkkj1zut8nzKCpWmp
- **High-fidelity prototype (36 screens, editable components, 108 links): https://www.figma.com/design/q6XX5DGxJlgnxtJvsi7GCV** (open the Prototype page, start at "R0 · Choose role"). **This is the visual reference.** Match its layout, spacing and component structure as closely as practical.
- User flows (FigJam, separate flows for Guest, Waiter, Kitchen, Admin): https://www.figma.com/board/R4lhGT06lzLVmGy7vbIhXA

If you have Figma access, read the prototype and flows and follow them. If not, build from the lists below. Where the Figma file and this document disagree, **this document wins** (the prototype was updated for the closing rule, but earlier wireframes still show older wording; the prototype has not been fully played end to end, and its names, prices and dishes are sample data).

**Guest (mobile)**: menu (categories, search optional, sold-out hidden); item detail with quantity and note; cart; table-code entry (shown on scan); order confirmation with fixed wait quote; order status list (queued / cooking / ready / delivered, per order, split orders shown clearly); edit/cancel (queued only); add more items; call waiter + status; request bill and choose payment mode; "Pay at table" screen for cash/card; simulated UPI payment; paid-waiting-for-food state; thank-you / session ended.

**Kitchen (tablet)**: own queue (oldest first, aging indicator); ticket card (table label, items, notes, quote, age); Start / Ready actions; locked-state indicator; reject action for blocked dishes; stock screen (set quantity, block/unblock); send empty-items list to admin. **Helper screen**: ready tickets with "handed to waiter".

**Waiter (mobile)**: table list/seat table (shows generated code to read to guests); call alerts with Accept; orders ready for delivery with Delivered action; collect cash/card.

**Admin (desktop)**: role login; table dashboard (free / occupied / running / delivered, escalated-call flags); table detail (orders, bill, close button only for cash/card when paid+delivered); setup (tables, staff incl. on-duty toggle, stations and chef assignment, menu editor); payment history; kitchen alerts (stock updates, empty-items lists); export button; table QR codes for printing.

Make the UI responsive, readable, and usable one-handed on a phone. Provide English now; structure all strings for later Hindi (**Hindi is Later**, not required).

---

## 9. API and realtime (keep existing, extend)

Existing REST endpoints (keep behaviour): `GET /api/health`, `GET /api/menu`, `GET /api/staff`, `POST /api/auth/login`, `GET /api/tables/:label`, `POST /api/guest/join`, `GET /api/guest/state`, `POST /api/guest/orders`, `PATCH /api/guest/orders/:oid/items/:iid`, `POST /api/guest/orders/:oid/cancel`, `POST /api/guest/bill`, `POST /api/guest/bill/pay`, `GET /api/chef/queue`, `POST /api/chef/orders/:id/start`, `POST /api/chef/orders/:id/ready`, `POST /api/waiter/tables/:id/seat`, `POST /api/waiter/orders/:id/served`, `POST /api/waiter/sessions/:id/collect`, `GET /api/tables`, `POST /api/admin/sessions/:id/close`.

Add (names are suggestions): guest waiter-call create; waiter call accept; chef stock set/block/unblock and empty-items report; chef reject order; helper handoff; admin CRUD for tables/staff/stations/menu; payment history list; spreadsheet export (`GET /api/admin/export`); admin view of escalated calls and empty-item reports.

Socket.IO: rooms per role (`waiter`, `admin`, `chef`, `chef:<id>`) and per guest session (`session:<id>`), authenticated in the handshake. Emit on: new order (to the one chef only), status changes (to guest + admin), menu availability change, waiter call open/accepted/escalated, table status change. Clients must also refetch state on reconnect so a dropped connection never leaves a stale screen.

---

## 10. Milestones / build order

Do them in order; finish and test each before the next. After each milestone, run the full test suite and update `README.md`.

1. **Baseline.** Read `hotel-table-manager/code/`, run it (Docker Postgres, backend, frontend), run the 22 tests, confirm they pass. Write down anything that fails.
2. **Spec alignment.** Fix the tandoor-chef rule (7.3), add `helper` role, generalise stations (7.5), replace dev auth (3.3). Update tests.
3. **Stock control and availability** (7.10), incl. hidden items, reserve/return stock, live menu update, blocked-dish reject.
4. **Waiter calls** (7.11): broadcast, first-accept-wins, 60 s escalation, restart-safe timer.
5. **Admin setup and menu editor**; table dashboard states; escalated-call flag; kitchen alerts and empty-items reports.
6. **Aging priority and rebalancing** (7.4), plus quoted-vs-actual time recording and "running late" status message.
7. **Add-more-items flow** and clear split-order UI (7.6, 7.7).
8. **Payment history and spreadsheet export.**
9. **Helper screen.**
10. **Polish and hardening:** match the Figma prototype visually, error/empty/offline-reconnect states, accessibility pass, i18n structure.
11. **Simulated dinner-rush test** (14 tables, 6 waiters, 2 chefs concurrent) and a short report; real-phone QR check instructions.
12. **Docs:** README with exact run/test/deploy steps and environment variable names (never values), `docs/ASSUMPTIONS.md`, `docs/OPEN_QUESTIONS.md`.

---

## 11. Acceptance criteria

The build is acceptable when all of these are demonstrably true (automated test or recorded manual script for each):

1. A guest can scan `/t/T<n>`, sees the menu but **cannot order without the correct table code**; five wrong codes in a minute are throttled.
2. An order reaches **exactly one** chef screen live without refresh and **never appears on two chefs**.
3. **Tandoor items are never assigned to a non-tandoor chef**; non-tandoor items go to the least-loaded eligible chef (tandoor chef included, per 7.3).
4. A mixed basket produces two orders on one bill (until owner changes 7.6).
5. A ticket can be reassigned only while `queued`; **cancel vs start racing 100 times yields exactly one winner** every time.
6. Once cooking starts, items are locked; the guest can still add new items, creating a **new order with its own fixed quote** on the **same bill**. The quote never changes.
7. **No item ever appears on another table's bill**; a new session at a vacated table starts with an empty bill and the old code is rejected.
8. **UPI table**: auto-closes only when paid **and** all orders delivered; admin close attempt on it is refused. **Cash/card table**: only admin can close, only when paid and delivered. Covered by unit and API tests.
9. Dish with quantity 0 or blocked disappears from guest menu live; stock is reserved on order and returned on cancel; blocking a dish rejects/flags queued orders and notifies guests.
10. A waiter call reaches all on-duty waiters; **first accept wins and removes it from others**; an unaccepted call re-alerts and sets the admin flag at ~60 s (test with a configurable shorter timer), and still escalates after a server restart.
11. Admin dashboard shows free / occupied / running / delivered correctly and flags escalated calls; one click downloads a spreadsheet of orders; payment history lists all payments.
12. Role checks: every staff endpoint rejects wrong roles and unauthenticated calls; no default PIN works when `NODE_ENV=production`.
13. All tests pass on a fresh clone (`docker compose up -d db`, `npm install`, `npm test`); the frontend builds; the README steps work exactly as written.
14. UI matches the Figma prototype's screens and flows closely enough that a reviewer can walk each role's userflow.

---

## 12. Constraints and guardrails

- Do not hard-code secrets. Config via environment variables (`DATABASE_URL`, `PORT`, `PUBLIC_URL`, `API_URL`, plus new ones such as `AUTH_SECRET`, `REBALANCE_AFTER_MINUTES`, `CALL_ESCALATION_SECONDS`). Never commit real values.
- Tests TRUNCATE their database; use a separate `htm_test` database (`TEST_DATABASE_URL`).
- Do not claim anything is verified unless you ran it. In your final report, separate **verified** from **not verified** (real phones, QR scanning, load, other browsers, real payments, deployment).
- Do not add real payment processing, real customer data collection, or analytics.
- Keep business rules in pure functions with unit tests; keep DB-level constraints for anything that must never be violated.
- Keep it maintainable: small modules, clear names, no dead code.

---

## 13. Open questions (do not decide silently; surface them)

1. **Split orders** for mixed tandoor/non-tandoor baskets: confirmed by the owner? (7.6)
2. Exact **aging rule and time limit** (7.4).
3. Does an **edit after the bill is requested** need a flow? (7.7)
4. Real **fake-order protection** beyond the table code, and whether staff may void orders. (7.12)
5. **Helpers' exact app scope** beyond "mark handed to waiter". (Section 4)
6. Grill station: separate chef or same as tandoor? (7.5)
7. Offline behaviour: owner said "for now a website"; offline mode is out of scope unless asked.
8. Real UPI/GST invoice later; simulated payment is not a valid invoice.

## 14. Final report format

When done, reply with: what you built per milestone; the test results (counts and failures, with output); what is **verified vs not verified**; every **[ASSUMPTION]** you made or changed; and the open questions above that still need the owner's answer.
