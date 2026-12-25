# Assumptions

Every item below fills a gap in the specification and is kept easy to change.

1. **Kitchen helper screen scope (Section 4):** Minimal light screen showing only `ready` tickets with a "Handed to waiter" button (`POST /api/helper/orders/:id/handoff`). Helpers never receive cooking tickets or edit stock.
2. **Aging priority & rebalancing (Section 7.4):** Chef queues are ordered by `created_at ASC` (oldest first). A periodic job checks queued orders older than `REBALANCE_AFTER_MINUTES` (default `5`) and moves an order atomically (`WHERE status = 'queued'`) if another eligible on-duty chef has a strictly shorter queue (by at least 2 active orders, or if the assigned chef went off-duty).
3. **Generalised stations (Section 7.5):** Stations are stored in a `stations` table (`general`, `tandoor`, `grill` seeded by default). Admin can add new stations and toggle chef station assignments at runtime.
4. **Blocked-dish rejection (Section 6 / 7.10):** Added `rejected` status and `reject_reason` column on `orders`. Blocking a dish flags queued orders containing it so the chef sees a `Reject` action; rejecting returns stock and notifies the guest live.
5. **Stock reservation (Section 7.10):** Stock is decremented atomically when an order is placed (refused if insufficient) and returned when a queued order is cancelled or rejected.
6. **Edit/cancel after bill request (Section 7.7):** Requesting the bill closes new ordering, edits, and cancellations for that session so totals cannot go stale.
7. **Waiter call throttling (Section 7.11):** Unique partial index enforces at most one `open` waiter call per table session at a time.
8. **Payment mode "later" (Section 6):** Omitted from bill states because payment happens after eating; simulated UPI/Cash/Card are stored in `payment_records` behind `SimulatedPaymentProvider`.
9. **Wrong table-code throttling (Section 3.3 / 7.12):** In-memory sliding window limits wrong attempts to 5 per minute per table **and** 5 per minute per IP.
10. **Sample seed data:** 14 tables (`T1`–`T14`), staff names, menu dishes, and prices are placeholder data for the Dehradun pilot.
11. **Wait-time quote formula (Section 7.8):** Placeholder formula `min(90, 10 + 5 * chefLoad + 2 * totalQuantity)` minutes, computed once at order creation and never changed.
