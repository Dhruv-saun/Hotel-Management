# Decisions & Remaining Open Questions

Updated 2026-12-25 with the project owner's (Dhruv) decisions:

## Decided & Implemented

1. **One order per checkout on one bill (Section 7.6):** Items placed together create **one single order** on the table session's bill. Additional items added later create a new order attached to the **same bill**. Mixed-station orders route to an eligible on-duty chef covering all stations in the order (keeping the Tandoor rule intact).
2. **Aging priority & rebalancing (Section 7.4):** Confirmed as implemented (`REBALANCE_AFTER_MINUTES=5`, configurable via env var).
3. **Edit/cancel open until cook accepts/starts (Section 7.7):** Guests can edit or cancel any `queued` order until the cook starts it — even if a pending bill exists (the bill total recalculates atomically). Locked once cooking starts or the bill is paid.
4. **Staff void order (Section 7.12):** Added `POST /api/staff/orders/:id/void` (Waiter/Admin, queued orders only) with a **Void** button in the Admin table detail modal.
5. **Kitchen helper scope (Section 4):** Expanded beyond ready-ticket handoff — chefs can now send live prep help requests (e.g., *"Chop onions"*, *"Make dough ready"*, *"Prep veggies"*, *"Clean station"*, or custom text) to helpers, who can **Accept** and **Mark Done** in real time.
6. **Grill station assignment (Section 7.5):** Confirmed — `Chef Vikram (Tandoor)` can cover `grill` alongside `tandoor` and `general`.

## Deferred / Later

7. **Offline behaviour:** Kept for later (currently web-only with live reconnect refetch).
8. **Real UPI / GST invoicing:** Kept for future work behind `backend/src/payment.js` (`SimulatedPaymentProvider`).
9. **Other enhancements (Hindi pack, inline Admin menu price/stock editor, Playwright E2E UI test):** Kept as later.
