import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  shouldAutoClose,
  adminCloseCheck,
  areAllOrdersDelivered,
  selectEligibleChef,
  selectChefForOrderStations,
  planOrderAssignments,
  combinedStationGroup,
  splitItemsByStation,
  computeWaitQuote,
  isOrderLate,
  canEditOrCancelOrder,
  shouldRebalanceOrder,
  isMenuItemAvailable,
  computeTableDashboardStatus,
  generateTableCode,
  validatePinPolicy,
} from '../src/rules.js';
import { CodeThrottle } from '../src/throttle.js';
import { buildOrdersCsv } from '../src/export.js';

describe('Table closing rules (Rule 7.1)', () => {
  it('auto-closes UPI table when paid and all orders delivered', () => {
    const bill = { payment_mode: 'upi', payment_status: 'paid' };
    assert.equal(shouldAutoClose(bill, [{ status: 'served' }, { status: 'cancelled' }]), true);
  });

  it('does NOT auto-close UPI table when paid but food not delivered yet', () => {
    const bill = { payment_mode: 'upi', payment_status: 'paid' };
    assert.equal(shouldAutoClose(bill, [{ status: 'served' }, { status: 'cooking' }]), false);
    assert.equal(shouldAutoClose(bill, [{ status: 'ready' }]), false);
    assert.equal(shouldAutoClose(bill, [{ status: 'queued' }]), false);
  });

  it('does NOT auto-close UPI table when unpaid', () => {
    const bill = { payment_mode: 'upi', payment_status: 'pending' };
    assert.equal(shouldAutoClose(bill, [{ status: 'served' }]), false);
  });

  it('never auto-closes cash or card tables', () => {
    assert.equal(
      shouldAutoClose({ payment_mode: 'cash', payment_status: 'paid' }, [{ status: 'served' }]),
      false
    );
    assert.equal(
      shouldAutoClose({ payment_mode: 'card', payment_status: 'paid' }, [{ status: 'served' }]),
      false
    );
  });

  it('allows admin to close paid & delivered cash/card tables only', () => {
    assert.equal(
      adminCloseCheck({ payment_mode: 'cash', payment_status: 'paid' }, [{ status: 'served' }]).allowed,
      true
    );
    assert.equal(
      adminCloseCheck({ payment_mode: 'card', payment_status: 'paid' }, [{ status: 'rejected' }]).allowed,
      true
    );
  });

  it('refuses admin close on UPI tables even if paid and delivered', () => {
    const res = adminCloseCheck({ payment_mode: 'upi', payment_status: 'paid' }, [{ status: 'served' }]);
    assert.equal(res.allowed, false);
    assert.match(res.reason, /UPI/i);
  });

  it('refuses admin close when unpaid or orders still active', () => {
    assert.equal(
      adminCloseCheck({ payment_mode: 'cash', payment_status: 'pending' }, [{ status: 'served' }]).allowed,
      false
    );
    assert.equal(
      adminCloseCheck({ payment_mode: 'cash', payment_status: 'paid' }, [{ status: 'ready' }]).allowed,
      false
    );
    assert.equal(adminCloseCheck(null, []).allowed, false);
  });

  it('treats served, cancelled, and rejected as terminal delivered states', () => {
    assert.equal(areAllOrdersDelivered([]), true);
    assert.equal(areAllOrdersDelivered([{ status: 'served' }, { status: 'cancelled' }, { status: 'rejected' }]), true);
    assert.equal(areAllOrdersDelivered([{ status: 'served' }, { status: 'cooking' }]), false);
  });
});

describe('Station routing and Tandoor rule (Rules 7.2, 7.3, 7.4, 7.5)', () => {
  const chefs = [
    { id: 1, on_duty: true, stations: ['tandoor', 'general', 'grill'] },
    { id: 2, on_duty: true, stations: ['general'] },
  ];

  it('never routes tandoor items to a non-tandoor chef', () => {
    const chosen = selectEligibleChef(chefs, 'tandoor', { 1: 10, 2: 0 });
    assert.equal(chosen?.id, 1);
  });

  it('routes non-tandoor (general) items to the least-loaded eligible chef including tandoor chef', () => {
    assert.equal(selectEligibleChef(chefs, 'general', { 1: 2, 2: 0 })?.id, 2);
    assert.equal(selectEligibleChef(chefs, 'general', { 1: 0, 2: 3 })?.id, 1);
  });

  it('breaks ties by lowest chef id', () => {
    assert.equal(selectEligibleChef(chefs, 'general', { 1: 1, 2: 1 })?.id, 1);
  });

  it('returns null when no eligible chef is on duty', () => {
    const offline = [{ id: 1, on_duty: false, stations: ['tandoor', 'general'] }];
    assert.equal(selectEligibleChef(offline, 'tandoor', {}), null);
    assert.equal(selectEligibleChef(chefs, 'pastry', {}), null);
  });

  it('splits mixed baskets by station group (legacy helper)', () => {
    const groups = splitItemsByStation([
      { menuItem: { id: 1, station: 'tandoor' }, quantity: 2 },
      { menuItem: { id: 2, station: 'general' }, quantity: 1 },
      { menuItem: { id: 3, station: 'tandoor' }, quantity: 1 },
    ]);
    assert.equal(groups.length, 2);
    assert.equal(groups.find((g) => g.station === 'tandoor')?.items.length, 2);
    assert.equal(groups.find((g) => g.station === 'general')?.items.length, 1);
  });

  it('routes combined mixed-station orders as ONE order to a chef covering all stations (decided 2026-12-25)', () => {
    assert.equal(selectChefForOrderStations(chefs, ['tandoor', 'general'], { 1: 5, 2: 0 })?.id, 1);
    assert.equal(selectChefForOrderStations(chefs, ['general'], { 1: 2, 2: 0 })?.id, 2);
    assert.equal(selectChefForOrderStations(chefs, ['tandoor', 'pastry'], { 1: 0, 2: 0 }), null);
    assert.equal(combinedStationGroup(['tandoor', 'general']), 'tandoor');
    assert.equal(combinedStationGroup(['general']), 'general');
  });

  it('falls back cleanly to per-station split on the same bill when no single chef covers all stations', () => {
    const specialistChefs = [
      { id: 1, on_duty: true, stations: ['tandoor'] },
      { id: 2, on_duty: true, stations: ['grill'] },
    ];
    const items = [
      { menuItem: { id: 10, station: 'tandoor' }, quantity: 1 },
      { menuItem: { id: 11, station: 'grill' }, quantity: 2 },
    ];
    const plan = planOrderAssignments(items, specialistChefs, {});
    assert.equal(plan.fallbackSplit, true);
    assert.equal(plan.assignments.length, 2);
    assert.equal(plan.assignments.find((a) => a.stationGroup === 'tandoor')?.chef.id, 1);
    assert.equal(plan.assignments.find((a) => a.stationGroup === 'grill')?.chef.id, 2);

    const missing = planOrderAssignments(
      [{ menuItem: { id: 12, station: 'pastry' }, quantity: 1 }],
      specialistChefs,
      {}
    );
    assert.deepEqual(missing.missingStations, ['pastry']);
  });
});

describe('Wait-time quote and late indicator (Rule 7.8)', () => {
  it('computes fixed pessimistic quote capped at 90 minutes', () => {
    assert.equal(computeWaitQuote(0, 1), 12);
    assert.equal(computeWaitQuote(2, 3), 26);
    assert.equal(computeWaitQuote(20, 10), 90);
  });

  it('detects when an active order is running late', () => {
    const createdAt = new Date(Date.now() - 20 * 60000).toISOString();
    assert.equal(isOrderLate({ status: 'cooking', created_at: createdAt, time_quote: 15 }), true);
    assert.equal(isOrderLate({ status: 'cooking', created_at: createdAt, time_quote: 30 }), false);
    assert.equal(isOrderLate({ status: 'served', created_at: createdAt, time_quote: 5 }), false);
  });
});

describe('Locking, edit, cancel and rebalancing (Rules 7.4, 7.7)', () => {
  it('allows edit/cancel only when queued and bill is not paid (decided 2026-12-25)', () => {
    assert.equal(canEditOrCancelOrder({ status: 'queued' }, false).allowed, true);
    assert.equal(canEditOrCancelOrder({ status: 'cooking' }, false).allowed, false);
    assert.equal(canEditOrCancelOrder({ status: 'queued' }, true).allowed, false);
  });

  it('rebalances only queued orders older than threshold to a strictly freer chef', () => {
    const chefs = [
      { id: 1, on_duty: true, stations: ['general'] },
      { id: 2, on_duty: true, stations: ['general'] },
    ];
    const oldOrder = {
      status: 'queued',
      assigned_chef_id: 1,
      station_group: 'general',
      created_at: new Date(Date.now() - 10 * 60000).toISOString(),
    };
    assert.equal(shouldRebalanceOrder(oldOrder, chefs, { 1: 3, 2: 0 }, 5), 2);
    assert.equal(shouldRebalanceOrder(oldOrder, chefs, { 1: 1, 2: 1 }, 5), null);
    assert.equal(shouldRebalanceOrder({ ...oldOrder, status: 'cooking' }, chefs, { 1: 3, 2: 0 }, 5), null);
    assert.equal(
      shouldRebalanceOrder(
        { ...oldOrder, created_at: new Date().toISOString() },
        chefs,
        { 1: 3, 2: 0 },
        5
      ),
      null
    );
  });
});

describe('Availability, dashboard status, code gen, PIN policy, throttle & CSV', () => {
  it('hides items when blocked or stock_quantity <= 0', () => {
    assert.equal(isMenuItemAvailable({ blocked: false, stock_quantity: 5 }), true);
    assert.equal(isMenuItemAvailable({ blocked: true, stock_quantity: 5 }), false);
    assert.equal(isMenuItemAvailable({ blocked: false, stock_quantity: 0 }), false);
  });

  it('computes admin table dashboard states accurately', () => {
    assert.equal(computeTableDashboardStatus(null, []), 'free');
    assert.equal(computeTableDashboardStatus({ id: 1 }, []), 'occupied');
    assert.equal(computeTableDashboardStatus({ id: 1 }, [{ status: 'cooking' }]), 'running');
    assert.equal(computeTableDashboardStatus({ id: 1 }, [{ status: 'served' }]), 'delivered');
  });

  it('generates numeric codes of requested length 4..6', () => {
    const code4 = generateTableCode(4);
    const code6 = generateTableCode(6);
    assert.match(code4, /^\d{4}$/);
    assert.match(code6, /^\d{6}$/);
  });

  it('forbids default PIN 1234 in production', () => {
    assert.equal(validatePinPolicy('1234', false).valid, true);
    assert.equal(validatePinPolicy('1234', true).valid, false);
    assert.equal(validatePinPolicy('5829', true).valid, true);
    assert.equal(validatePinPolicy('ab', false).valid, false);
  });

  it('throttles after 5 wrong code attempts per table or IP', () => {
    const throttle = new CodeThrottle(5, 60000);
    const now = 10000;
    for (let i = 0; i < 5; i += 1) {
      assert.equal(throttle.isBlocked('T1', '1.1.1.1', now).blocked, false);
      throttle.recordFailure('T1', '1.1.1.1', now);
    }
    assert.equal(throttle.isBlocked('T1', '2.2.2.2', now).blocked, true);
    assert.equal(throttle.isBlocked('T2', '1.1.1.1', now).blocked, true);
    assert.equal(throttle.isBlocked('T1', '1.1.1.1', now + 61000).blocked, false);
  });

  it('locks out staff login after max attempts and clears account key on success', () => {
    const loginThrottle = new CodeThrottle(5, 15 * 60 * 1000);
    const now = 50000;
    for (let i = 0; i < 5; i += 1) {
      loginThrottle.recordFailure('admin', '10.0.0.5', now);
    }
    assert.equal(loginThrottle.isBlocked('admin', '10.0.0.9', now).blocked, true);
    assert.equal(loginThrottle.isBlocked('waiter', '10.0.0.5', now).blocked, true);
    loginThrottle.clear('admin');
    assert.equal(loginThrottle.isBlocked('admin', '10.0.0.9', now).blocked, false);
    assert.equal(loginThrottle.isBlocked('admin', '10.0.0.9', now + 16 * 60 * 1000).blocked, false);
  });

  it('escapes CSV values properly', () => {
    const csv = buildOrdersCsv([
      {
        order_id: 1,
        table_label: 'T1',
        items_summary: '2x "Special" Naan, Dal',
        status: 'served',
      },
    ]);
    assert.match(csv, /"2x ""Special"" Naan, Dal"/);
  });
});
