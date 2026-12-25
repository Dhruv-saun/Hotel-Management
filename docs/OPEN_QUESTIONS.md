# Open Questions (Pending Project Owner Confirmation)

These items are intentionally surfaced rather than silently decided:

1. **Split orders for mixed tandoor/non-tandoor baskets (Section 7.6):** Currently implemented as one order per station group on the same bill (`splitItemsByStation` in `backend/src/rules.js`). Does the owner confirm this UX?
2. **Exact aging rule and time limit (Section 7.4):** Default `REBALANCE_AFTER_MINUTES=5` is configurable. Confirm the desired threshold and whether priority boosts should affect cooking order differently.
3. **Edit after bill is requested (Section 7.7):** Currently locked once the bill is requested. Does the owner want an edit-after-bill flow?
4. **Fake-order protection beyond the table code (Section 7.12):** Currently only the rotating 4–6 digit table code + throttling. Should waiters/admins also get a "void order" action?
5. **Kitchen helpers' exact app scope (Section 4):** Currently only `ready` ticket handoff to waiters. Should helpers see anything else?
6. **Grill station assignment (Section 7.5):** Currently seeded to `Chef Vikram (Tandoor)`. Should grill have its own chef in the pilot?
7. **Offline behaviour:** Currently web-only with live reconnect refetch. Offline mode is out of scope unless requested.
8. **Real UPI / GST invoicing:** Simulated payment is **not** a valid tax invoice. Future work will swap in a real UPI gateway behind `backend/src/payment.js`.
