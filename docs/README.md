# Hotel Table Manager

QR-based table ordering and kitchen-queue web app for restaurants and hotel dining rooms.

**Status (2026-12-19): planning only. No code has been written yet.** This file is a running README: it is updated as decisions are made, so that it is ready to deploy once the app exists.

## Problem

In a restaurant with many tables, orders get confused between tables, the kitchen load is uneven across chefs, bills can attach to the wrong table, and guests wait for help. See the problem and market research document (Claude Docs: "QR table ordering and kitchen queue: problem statement and market research") for the full statement, user segments, market size with sources, competitors and success metrics.

## Planned features (from the project brief)

**Guest (phone browser, no install)**
- Scan the table QR to open the menu site.
- Browse menu, choose items and quantity, add notes (for example "extra spicy", "no onion").
- Choose payment mode.
- Call a waiter.

**Kitchen**
- Orders arrive in a queue; each ticket appears on exactly one chef's screen.
- Tickets are balanced to the least-loaded chef; a ticket can be reassigned only while it is still queued. Once a chef starts it, it stays with that chef.

**Waiter**
- Notification when a table asks for help (and, later, when an order is ready).

**Billing**
- Bills are per table session. An item can never land on another table's bill. When a table is closed, the next guest at that table starts a new session and does not inherit the old bill.

## Scope decisions (19 Dec 2026)

- Real-time project, pilot in Dehradun with a real restaurant owner. Run alongside the existing process first (shadow mode).
- Payment is simulated for now. Built behind one payment interface so real UPI can be added later. A simulated payment is not a valid invoice.
- Station-based routing: tandoor and grill dishes go only to the chef who makes them; other dishes go to any eligible chef with the lightest queue.
- Aging priority: old tickets in a chef's queue are cooked before newer ones. Exact rule and time limit to be decided and tested.
- Fixed quoted wait time: computed once at order time per station (pessimistic estimate), never changed; if late, show a status message instead. Quoted vs actual time is recorded.
- Cancel or edit only while a ticket is queued (before cooking starts). The cancel-versus-start race is decided by one atomic state change on the server.
- Sold-out toggle and a staff/admin menu editor (login required).

Weak points and the reasoning are in the research document, section "Scope decisions".

## Suggested additions (still awaiting your decision)

Staff confirmation against remote or prank orders, order status for guests, allergen labels, split bill, GST invoice, staff roles and login, offline fallback, reports, Hindi and English, privacy. Details are in the research document.

## Tech stack

Not chosen yet. A stack will be proposed at the build stage after the open questions below are answered.

## Run locally

Not available yet. This section will contain exact install and start commands once the app exists.

## Deploy

Not available yet. This section will contain the hosting steps, environment variable names (never their values), database setup and a post-deploy checklist once the app exists. Do not store secrets in this repository.

## Open questions

Answered: city (Dehradun), tester (real restaurant owner), payment (simulated for now).

1. How many tables, chefs and waiters, and which stations exist (tandoor, grill, others)? Can one chef cover several stations?
2. What does "place order early" mean: ordering before the kitchen opens or before sitting, with the clock starting when cooking can begin?
3. If a guest adds an item by editing, does it get its own separate quote (proposed), keeping the original quote fixed?
4. Guest login, or anonymous per table session?
5. Must it work offline?
6. Who closes a table: waiter, cashier or automatic after payment?
7. Preferred stack?

## Next steps

1. Answer the open questions.
2. Validate the user needs with a few staff and guests, and take a baseline of the current process.
3. Decide scope, then design: data model (table session, order, ticket, bill), queue-assignment rule and screens.
4. Build a prototype, test the failure cases, measure against the baseline.
5. Refine, then write the deploy steps into this file.

## Contributing / academic use

Built as a university project for education and research.
