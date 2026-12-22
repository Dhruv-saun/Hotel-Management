// Pure business rules. No I/O, so they are unit-testable without a database.
// The database layer (service.js) enforces the same rules atomically.

export const TANDOOR = 'tandoor';
export const GENERAL = 'general';

/** Menu station -> routing group. Only tandoor is special; every other station is cooked by the normal chef. */
export function routingGroup(station) {
  return station === TANDOOR ? TANDOOR : GENERAL;
}

/**
 * One order must go to exactly one chef, and tandoor items may only be cooked
 * by the tandoor chef. A basket that mixes both is therefore split into one
 * order per routing group.
 * @param lines [{station, ...}]
 * @returns [{group, lines}] (tandoor first when present)
 */
export function splitByRoutingGroup(lines) {
  const groups = new Map();
  for (const l of lines) {
    const g = routingGroup(l.station);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(l);
  }
  return [TANDOOR, GENERAL].filter((g) => groups.has(g)).map((g) => ({ group: g, lines: groups.get(g) }));
}

/** A chef may cook a group only if assigned to that exact group (tandoor chef is not auto-eligible for general). */
export function chefCanCook(chef, group) {
  return chef.on_duty !== false && chef.stations.includes(group);
}

/** Least-loaded eligible on-duty chef; ties go to the lowest id. Returns null if nobody is eligible. */
export function pickChef(chefs, group) {
  const eligible = chefs.filter((c) => chefCanCook(c, group));
  if (!eligible.length) return null;
  return eligible.reduce((best, c) =>
    c.load < best.load || (c.load === best.load && c.id < best.id) ? c : best);
}

/** Placeholder pessimistic estimate, minutes. Fixed at order time and never recomputed. */
export function quoteMinutes(totalQuantity, chefLoad) {
  return Math.min(90, 10 + 5 * chefLoad + 2 * totalQuantity);
}

/** Only the assigned chef may start a queued order. */
export function canStartCooking(order, chefId) {
  return order.status === 'queued' && order.assigned_chef_id === chefId;
}

/** Items may be edited or cancelled only until cooking starts. */
export function canModifyOrder(order) {
  return order.status === 'queued';
}

export function allDelivered(orders) {
  const live = orders.filter((o) => o.status !== 'cancelled');
  return live.length > 0 && live.every((o) => o.status === 'served');
}

/** UPI tables close by themselves once paid and everything is delivered. */
export function shouldAutoClose(bill, orders) {
  return !!bill && bill.payment_mode === 'upi' && bill.payment_status === 'paid' && allDelivered(orders);
}

/** Admin may close only cash/card tables, and only when paid and delivered. */
export function adminCloseCheck(bill, orders) {
  if (!bill) return { ok: false, reason: 'No bill has been generated for this table' };
  if (bill.payment_mode === 'upi') return { ok: false, reason: 'UPI tables close automatically' };
  if (bill.payment_status !== 'paid') return { ok: false, reason: 'Bill is not paid yet' };
  if (!allDelivered(orders)) return { ok: false, reason: 'Not all orders are delivered' };
  return { ok: true };
}

/** Dashboard label: free / occupied / running / delivered. */
export function dashboardStatus(tableStatus, orders) {
  if (tableStatus !== 'seated') return 'free';
  const live = orders.filter((o) => o.status !== 'cancelled');
  if (!live.length) return 'occupied';
  return live.every((o) => o.status === 'served') ? 'delivered' : 'running';
}
