/**
 * Pure business rules for Hotel Table Manager.
 * Keep every core rule here with zero DB / IO dependencies so unit tests stay fast and exact.
 */

import crypto from 'node:crypto';

export const ALLOWED_STAFF_ROLES = ['chef', 'waiter', 'helper', 'admin'];
export const PAYMENT_MODES = ['cash', 'card', 'upi'];
export const ACTIVE_ORDER_STATUSES = ['queued', 'cooking', 'ready'];
export const TERMINAL_ORDER_STATUSES = ['served', 'cancelled', 'rejected'];
export const DEFAULT_STATION = 'general';

/**
 * Rule 7.1: Online (UPI) tables auto-close ONLY when payment is done AND all non-cancelled/non-rejected
 * orders have been delivered (served).
 * @param {{ payment_mode?: string, payment_status?: string } | null} bill
 * @param {Array<{ status: string }>} orders
 * @returns {boolean}
 */
export function shouldAutoClose(bill, orders) {
  if (!bill) return false;
  if (bill.payment_mode !== 'upi') return false;
  if (bill.payment_status !== 'paid') return false;
  return areAllOrdersDelivered(orders);
}

/**
 * Rule 7.1: Admin closes ONLY cash/card tables, and ONLY when bill is paid AND all orders are delivered.
 * Returns { allowed: boolean, reason?: string }.
 * @param {{ payment_mode?: string, payment_status?: string } | null} bill
 * @param {Array<{ status: string }>} orders
 */
export function adminCloseCheck(bill, orders) {
  if (!bill) {
    return { allowed: false, reason: 'Bill has not been requested yet.' };
  }
  if (bill.payment_mode === 'upi') {
    return { allowed: false, reason: 'UPI tables auto-close once paid and delivered; admin cannot close them.' };
  }
  if (bill.payment_status !== 'paid') {
    return { allowed: false, reason: 'Bill must be marked paid before closing the table.' };
  }
  if (!areAllOrdersDelivered(orders)) {
    return { allowed: false, reason: 'All active orders must be delivered before closing the table.' };
  }
  return { allowed: true };
}

/**
 * Returns true if there are no remaining queued/cooking/ready orders.
 * A session with zero orders is considered delivered only if there is no pending food.
 * @param {Array<{ status: string }>} orders
 */
export function areAllOrdersDelivered(orders) {
  if (!Array.isArray(orders) || orders.length === 0) return true;
  return orders.every((o) => TERMINAL_ORDER_STATUSES.includes(o.status));
}

/**
 * Rule 7.2 / 7.3 / 7.4 / 7.5:
 * Select the least-loaded eligible on-duty chef for a given station.
 * Ties are broken by lowest chef id.
 * Returns null if no eligible chef is on duty (order must be refused with HTTP 503).
 *
 * @param {Array<{ id: number, on_duty: boolean, stations: string[] }>} chefs
 * @param {string} station
 * @param {Record<number, number>} loadByChefId - count of active (queued/cooking) orders per chef
 * @returns {{ id: number, on_duty: boolean, stations: string[] } | null}
 */
export function selectEligibleChef(chefs, station, loadByChefId = {}) {
  const targetStation = normalizeStation(station);
  const eligible = chefs.filter(
    (c) => c.on_duty && Array.isArray(c.stations) && c.stations.map(normalizeStation).includes(targetStation)
  );
  if (eligible.length === 0) return null;

  eligible.sort((a, b) => {
    const loadA = Number(loadByChefId[a.id] ?? 0);
    const loadB = Number(loadByChefId[b.id] ?? 0);
    if (loadA !== loadB) return loadA - loadB;
    return a.id - b.id;
  });

  return eligible[0];
}

export function normalizeStation(station) {
  if (!station || typeof station !== 'string') return DEFAULT_STATION;
  const trimmed = station.trim().toLowerCase();
  return trimmed || DEFAULT_STATION;
}

/**
 * Rule 7.5 / 7.6 (DECIDED 2026-12-25):
 * A basket placed together creates ONE single kitchen order on the table session's bill.
 * To keep the Tandoor rule (7.3) intact, select the least-loaded eligible on-duty chef
 * who covers ALL stations present in the order.
 * If no single chef covers every station, fall back to the least-loaded chef covering
 * the first non-general station (never routing specialised items to a general-only chef).
 * Returns null if no eligible chef is on duty (HTTP 503).
 *
 * @param {Array<{ id: number, on_duty: boolean, stations: string[] }>} chefs
 * @param {string[]} stations
 * @param {Record<number, number>} loadByChefId
 * @returns {{ id: number, on_duty: boolean, stations: string[] } | null}
 */
export function selectChefForOrderStations(chefs, stations, loadByChefId = {}) {
  const uniqueStations = Array.from(new Set((stations || []).map(normalizeStation)));
  if (uniqueStations.length === 0) return selectEligibleChef(chefs, DEFAULT_STATION, loadByChefId);
  if (uniqueStations.length === 1) return selectEligibleChef(chefs, uniqueStations[0], loadByChefId);

  const coveringAll = chefs.filter((c) => {
    if (!c.on_duty || !Array.isArray(c.stations)) return false;
    const chefStations = c.stations.map(normalizeStation);
    return uniqueStations.every((st) => chefStations.includes(st));
  });

  if (coveringAll.length > 0) {
    coveringAll.sort((a, b) => {
      const loadA = Number(loadByChefId[a.id] ?? 0);
      const loadB = Number(loadByChefId[b.id] ?? 0);
      if (loadA !== loadB) return loadA - loadB;
      return a.id - b.id;
    });
    return coveringAll[0];
  }

  return null;
}

/**
 * Plan chef assignment(s) for a basket of enriched items.
 *
 * Rule 7.3 + 7.6 (graceful fallback):
 * 1. Preferred: if a single on-duty chef covers ALL stations in the basket, create ONE combined order.
 * 2. Fallback: if no single chef covers every station (e.g. separate Tandoor & Grill chefs),
 *    split ONLY as needed by station so every station still gets a qualified chef on the same bill.
 * 3. Returns { error, missingStations } only when a station has zero eligible on-duty chefs (HTTP 503).
 *
 * @param {Array<{ menuItem: { id: number, station: string }, quantity: number, special_note?: string }>} enrichedItems
 * @param {Array<{ id: number, on_duty: boolean, stations: string[] }>} chefs
 * @param {Record<number, number>} loadByChefId
 */
export function planOrderAssignments(enrichedItems, chefs, loadByChefId = {}) {
  const orderStations = enrichedItems.map((i) => normalizeStation(i.menuItem.station));
  const combinedChef = selectChefForOrderStations(chefs, orderStations, loadByChefId);
  if (combinedChef) {
    return {
      fallbackSplit: false,
      assignments: [
        {
          chef: combinedChef,
          stationGroup: combinedStationGroup(orderStations),
          items: enrichedItems,
        },
      ],
    };
  }

  // Graceful fallback: verify every station has an eligible on-duty chef and split by station
  const groups = splitItemsByStation(enrichedItems);
  const workingLoads = { ...loadByChefId };
  const assignments = [];
  const missingStations = [];

  for (const group of groups) {
    const chef = selectEligibleChef(chefs, group.station, workingLoads);
    if (!chef) {
      missingStations.push(group.station);
      continue;
    }
    workingLoads[chef.id] = Number(workingLoads[chef.id] ?? 0) + 1;
    assignments.push({
      chef,
      stationGroup: group.station,
      items: group.items,
    });
  }

  if (missingStations.length > 0) {
    return { fallbackSplit: false, assignments: [], missingStations };
  }

  return { fallbackSplit: true, assignments };
}

/**
 * Determine the display station_group label for a combined order.
 * @param {string[]} stations
 * @returns {string}
 */
export function combinedStationGroup(stations) {
  const unique = Array.from(new Set((stations || []).map(normalizeStation)));
  const special = unique.filter((s) => s !== DEFAULT_STATION);
  if (special.length === 1) return special[0];
  if (unique.length === 1) return unique[0];
  if (special.length > 1) return special[0];
  return DEFAULT_STATION;
}

/**
 * Rule 7.5 / 7.6 (legacy helper kept exported for compatibility):
 * Group basket items by station.
 */
export function splitItemsByStation(items) {
  const groups = new Map();
  for (const item of items) {
    const station = normalizeStation(item.menuItem.station);
    if (!groups.has(station)) {
      groups.set(station, []);
    }
    groups.get(station).push(item);
  }
  return Array.from(groups.entries()).map(([station, groupItems]) => ({
    station,
    items: groupItems,
  }));
}

/**
 * Rule 7.8: Fixed, pessimistic wait-time quote in minutes.
 * Never recomputed after order creation.
 * Placeholder formula from spec: min(90, 10 + 5 * chefLoad + 2 * totalQuantity).
 *
 * @param {number} chefLoad - active orders currently assigned to the selected chef
 * @param {number} totalQuantity - sum of item quantities in this order
 * @returns {number}
 */
export function computeWaitQuote(chefLoad, totalQuantity) {
  const safeLoad = Math.max(0, Number(chefLoad) || 0);
  const safeQty = Math.max(1, Number(totalQuantity) || 1);
  return Math.min(90, 10 + 5 * safeLoad + 2 * safeQty);
}

/**
 * Rule 7.8: Determines if an active order is running past its fixed quote.
 * @param {{ status: string, created_at: string|Date, time_quote: number }} order
 * @param {number} [nowMs]
 */
export function isOrderLate(order, nowMs = Date.now()) {
  if (!order || TERMINAL_ORDER_STATUSES.includes(order.status)) return false;
  const createdMs = new Date(order.created_at).getTime();
  const quoteMs = Number(order.time_quote || 0) * 60 * 1000;
  return nowMs > createdMs + quoteMs;
}

/**
 * Rule 7.7 (DECIDED 2026-12-25): Edit or cancel is allowed until the cook accepts/starts
 * the order (status === 'queued'), even if a bill was requested — unless the bill is already paid.
 * @param {{ status: string }} order
 * @param {boolean} hasBillOrPaid - true when the bill is already paid
 * @returns {{ allowed: boolean, reason?: string }}
 */
export function canEditOrCancelOrder(order, billPaid = false) {
  if (billPaid) {
    return { allowed: false, reason: 'Cannot edit or cancel after the bill has been paid.' };
  }
  if (!order || order.status !== 'queued') {
    return { allowed: false, reason: 'Order items are locked once cooking starts.' };
  }
  return { allowed: true };
}

/**
 * Rule 7.4: Decide whether a queued order should be rebalanced to another eligible chef.
 * ASSUMPTION: Rebalance if order is still `queued`, has waited >= `rebalanceAfterMinutes`,
 * and another eligible on-duty chef has a strictly smaller load (by at least 1 order).
 *
 * @param {{ status: string, assigned_chef_id: number, station_group: string, created_at: string|Date }} order
 * @param {Array<{ id: number, on_duty: boolean, stations: string[] }>} chefs
 * @param {Record<number, number>} loadByChefId
 * @param {number} rebalanceAfterMinutes
 * @param {number} [nowMs]
 * @returns {number | null} target chef id, or null if no rebalance should happen
 */
export function shouldRebalanceOrder(order, chefs, loadByChefId, rebalanceAfterMinutes, nowMs = Date.now()) {
  if (!order || order.status !== 'queued') return null;
  const createdMs = new Date(order.created_at).getTime();
  const waitedMinutes = (nowMs - createdMs) / 60000;
  if (waitedMinutes < rebalanceAfterMinutes) return null;

  const currentLoad = Number(loadByChefId[order.assigned_chef_id] ?? 0);
  // Exclude current chef when comparing alternative candidates
  const otherChefs = chefs.filter((c) => c.id !== order.assigned_chef_id);
  const candidate = selectEligibleChef(otherChefs, order.station_group, loadByChefId);
  if (!candidate) return null;

  const candidateLoad = Number(loadByChefId[candidate.id] ?? 0);
  // Move only if target chef is strictly freer (current load - 1 > candidate load OR current chef went off-duty)
  const currentChef = chefs.find((c) => c.id === order.assigned_chef_id);
  const currentOffDuty = !currentChef || !currentChef.on_duty;

  if (currentOffDuty || candidateLoad < currentLoad - 1) {
    return candidate.id;
  }
  return null;
}

/**
 * Rule 7.10: Shared availability rule for admin and kitchen.
 * Hidden from guests when blocked OR stock_quantity <= 0.
 * @param {{ blocked?: boolean, stock_quantity?: number }} item
 * @returns {boolean}
 */
export function isMenuItemAvailable(item) {
  if (!item) return false;
  return !item.blocked && Number(item.stock_quantity) > 0;
}

/**
 * Admin dashboard table state: free / occupied / running / delivered.
 * - free: no open session
 * - occupied: open session, no active/served orders yet (just seated)
 * - running: open session, at least one order in queued/cooking/ready
 * - delivered: open session, has at least one order, and all orders are served/cancelled/rejected
 * @param {{ id: number } | null} openSession
 * @param {Array<{ status: string }>} orders
 * @returns {'free' | 'occupied' | 'running' | 'delivered'}
 */
export function computeTableDashboardStatus(openSession, orders = []) {
  if (!openSession) return 'free';
  if (!orders || orders.length === 0) return 'occupied';
  const hasRunning = orders.some((o) => ACTIVE_ORDER_STATUSES.includes(o.status));
  if (hasRunning) return 'running';
  return 'delivered';
}

/**
 * Generate a numeric table code of length 4..6 using cryptographically strong randomness.
 * @param {number} [length]
 * @returns {string}
 */
export function generateTableCode(length = 4) {
  const safeLen = Math.min(6, Math.max(4, Number(length) || 4));
  const min = 10 ** (safeLen - 1);
  const max = 10 ** safeLen;
  return String(crypto.randomInt(min, max));
}

/**
 * Validate PIN policy. In production, reject trivial default PIN '1234'.
 * @param {string} pin
 * @param {boolean} isProd
 * @returns {{ valid: boolean, reason?: string }}
 */
export function validatePinPolicy(pin, isProd = false) {
  if (typeof pin !== 'string' || !/^\d{4,8}$/.test(pin)) {
    return { valid: false, reason: 'PIN must be 4 to 8 digits.' };
  }
  if (isProd && pin === '1234') {
    return { valid: false, reason: 'Default PIN 1234 is forbidden in production.' };
  }
  return { valid: true };
}
