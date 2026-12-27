# Code Guide — What Every File & Function Does

This guide makes it easy to open any folder and immediately understand where each feature lives.

---

## Frontend (`frontend/src/`)

### Pages (`frontend/src/pages/`)
| File | Route | Purpose |
|---|---|---|
| `RoleSelectorPage.jsx` | `/` | Home screen with hero banner, role chooser cards, and quick table links (`T1`–`T14`). |
| `GuestOrderingPage.jsx` | `/t/:label` | Guest QR menu, live 4-digit table code gate, cart, ordering, edit/cancel, call waiter, bill & simulated UPI payment. |
| `StaffLoginPage.jsx` | `/staff` | Private Staff name + PIN login (no public employee dropdown). Each browser tab holds its own session (`sessionStorage`). |
| `WaiterDashboardPage.jsx` | `/waiter` | Waiter station: KPI cards, answer help calls, mark ready orders delivered, seat tables (generates code), collect cash/card. |
| `ChefKitchenPage.jsx` | `/chef` | Kitchen display: KPI cards, Queued/Cooking columns, Start/Ready/Reject actions, stock & block editor, empty-items report, Call Helpers tab. |
| `KitchenHelperPage.jsx` | `/helper` | Kitchen helper screen: KPI cards + 3-column overview (`Kitchen help requests`, `Ready tickets`, `Done & handed off`). |
| `AdminConsolePage.jsx` | `/admin` | Admin console: KPI cards, Floor + sticky Table Detail panel, Void order, close cash/card tables, Payments mode bars, Setup (add/remove tables & staff, stations, menu, printable QRs), Kitchen Alerts, CSV/XLSX export. |

### Reusable Components (`frontend/src/components/`)
| File | What it renders |
|---|---|
| `DishMenuCard.jsx` | Single menu dish card with lazy-loaded local photo (`/dishes/*.jpg`), emoji fallback, station pill, title, description, price, and `+` button. |
| `OrderProgressStepper.jsx` | 4-step live order tracker (`Queued` → `Cooking` → `Ready` → `Delivered`). |
| `QuantityStepperInput.jsx` | `−` / editable numeric / `+` quantity control (lets users clear `1` and type `2` directly). Exports `parseQuantityValue`. |
| `StaffSidebarLayout.jsx` | Frosted glassmorphism sidebar shell for all staff pages (full sidebar on desktop, icon rail on tablet, bottom nav on phone). |
| `PageHeader.jsx` | Top navigation header for Home, Guest, and Staff Login pages (brand `H`, optional table badge pill). |
| `KpiStatCard.jsx` | Metric summary card (tinted icon + bold value + label) used across staff dashboards. |
| `StatusBadge.jsx` | Color-coded status pill (`free`, `occupied`, `running`, `queued`, `cooking`, `ready`, `served`, `paid`, `escalated`). |
| `ModalDialog.jsx` | Accessible overlay modal dialog with backdrop blur and close button. |
| `ChangePinModal.jsx` | Form modal allowing any signed-in staff member to change their PIN (`POST /api/auth/change-pin`). |

### Core Frontend Utilities
| File | Purpose |
|---|---|
| `App.jsx` | Defines React Router routes and protects staff routes by role. |
| `api.js` | `apiFetch`, `downloadFile`, `createSocket`, and per-tab `sessionStorage` helpers for staff/guest tokens. |
| `style.css` | All design tokens, frosted glass sidebar styles, responsive grids, menu cards, order stepper, and print styles. |
| `i18n/en.js` & `i18n/index.js` | Centralized English UI text (structured for future Hindi translation). |

---

## Backend (`backend/src/`)

| File | Purpose & Key Functions |
|---|---|
| `server.js` | Entrypoint: validates config, applies schema, starts background jobs, binds `0.0.0.0:4000`, handles graceful shutdown. |
| `app.js` | Express REST API routes + Socket.IO authentication & room broadcasts (`waiter`, `admin`, `chef`, `chef:<id>`, `helper`, `session:<id>`, `menu`). |
| `service.js` | All PostgreSQL transactional business logic (`placeGuestOrders`, `editGuestOrderItem`, `cancelGuestOrder`, `voidQueuedOrderByStaff`, `createHelperRequest`, `acceptHelperRequest`, `completeHelperRequest`, `seatTable`, `startOrderCooking`, `markOrderReady`, `markOrderServed`, `payGuestBillUpi`, `collectCashOrCard`, `adminCloseSession`, `deleteStaff`, `deleteTable`, etc.). |
| `rules.js` | Pure business rules with zero DB/IO (`shouldAutoClose`, `adminCloseCheck`, `selectChefForOrderStations`, `combinedStationGroup`, `selectEligibleChef`, `computeWaitQuote`, `isOrderLate`, `canEditOrCancelOrder`, `shouldRebalanceOrder`, `isMenuItemAvailable`, `computeTableDashboardStatus`, `generateTableCode`, `validatePinPolicy`). |
| `auth.js` | `hashPin`, `verifyPin`, `signStaffToken`, `signGuestToken`, `requireStaff`, `requireRole`, `requireGuest`. |
| `payment.js` | `SimulatedPaymentProvider` interface (swap in real UPI later). |
| `throttle.js` | `CodeThrottle` — blocks wrong table-code attempts after 5 failures/minute per table or per IP. |
| `waiterCalls.js` | `WaiterCallEscalator` — restart-safe 60-second escalation timer for unaccepted waiter calls. |
| `rebalancer.js` | `rebalanceQueuedOrders` — moves aged queued orders to a freer eligible on-duty chef atomically. |
| `export.js` | `buildOrdersCsv` & `buildOrdersXlsxBuffer` for Admin spreadsheet downloads. |
| `schema.sql` | Idempotent PostgreSQL 16 schema (tables, indexes, constraints). |
| `db.js` | PostgreSQL `pool` and `withTx` transaction helper. |
| `initDb.js` | Runs `schema.sql` against PostgreSQL. |
| `seed.js` | Seeds 14 tables, 13 staff, stations, and 14 sample menu dishes. |
| `config.js` | Reads `.env` variables and enforces production safety checks (`AUTH_SECRET`, `DATABASE_URL`). |

---

## Local Dish Photos (`frontend/public/dishes/`)
All 14 seeded dishes have matching local `.jpg` files served directly from `/dishes/<dish-name>.jpg` so they load fast and work offline.
