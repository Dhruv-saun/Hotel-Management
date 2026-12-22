import test from 'node:test';
import assert from 'node:assert/strict';
import * as r from '../src/rules.js';

const chefs = [
  { id: 1, on_duty: true, stations: ['general'], load: 2 },
  { id: 2, on_duty: true, stations: ['tandoor'], load: 0 },
];

test('tandoor items route only to the tandoor chef, even if the normal chef is idle', () => {
  const busyTandoor = [{ ...chefs[0], load: 0 }, { ...chefs[1], load: 9 }];
  assert.equal(r.pickChef(busyTandoor, 'tandoor').id, 2);
});

test('normal chef cooks everything that is not tandoor; tandoor chef never gets general work', () => {
  assert.equal(r.pickChef(chefs, 'general').id, 1);
  assert.equal(r.routingGroup('grill'), 'general');
  assert.equal(r.routingGroup('drinks'), 'general');
});

test('no eligible on-duty chef -> null', () => {
  assert.equal(r.pickChef([{ ...chefs[1], on_duty: false }], 'tandoor'), null);
  assert.equal(r.pickChef([chefs[1]], 'general'), null);
});

test('least-loaded eligible chef wins; ties go to lowest id', () => {
  const two = [
    { id: 5, on_duty: true, stations: ['general'], load: 3 },
    { id: 3, on_duty: true, stations: ['general'], load: 1 },
    { id: 4, on_duty: true, stations: ['general'], load: 1 },
  ];
  assert.equal(r.pickChef(two, 'general').id, 3);
});

test('a mixed basket is split so each order has exactly one routing group', () => {
  const split = r.splitByRoutingGroup([
    { station: 'general', n: 'dal' }, { station: 'tandoor', n: 'naan' }, { station: 'grill', n: 'tikka' },
  ]);
  assert.deepEqual(split.map((g) => g.group), ['tandoor', 'general']);
  assert.deepEqual(split[1].lines.map((l) => l.n), ['dal', 'tikka']);
});

test('only the assigned chef can start a queued order', () => {
  const o = { status: 'queued', assigned_chef_id: 1 };
  assert.equal(r.canStartCooking(o, 1), true);
  assert.equal(r.canStartCooking(o, 2), false);
  assert.equal(r.canStartCooking({ ...o, status: 'cooking' }, 1), false);
});

test('items can be edited/cancelled only while queued', () => {
  for (const s of ['cooking', 'ready', 'served', 'cancelled']) assert.equal(r.canModifyOrder({ status: s }), false);
  assert.equal(r.canModifyOrder({ status: 'queued' }), true);
});

test('UPI auto-closes only when paid AND all delivered', () => {
  const upiPaid = { payment_mode: 'upi', payment_status: 'paid' };
  assert.equal(r.shouldAutoClose(upiPaid, [{ status: 'served' }, { status: 'cancelled' }]), true);
  assert.equal(r.shouldAutoClose(upiPaid, [{ status: 'ready' }]), false);
  assert.equal(r.shouldAutoClose({ ...upiPaid, payment_status: 'pending' }, [{ status: 'served' }]), false);
  assert.equal(r.shouldAutoClose({ payment_mode: 'cash', payment_status: 'paid' }, [{ status: 'served' }]), false);
  assert.equal(r.shouldAutoClose(upiPaid, []), false);
});

test('admin can close cash/card but never UPI', () => {
  const served = [{ status: 'served' }];
  assert.equal(r.adminCloseCheck({ payment_mode: 'cash', payment_status: 'paid' }, served).ok, true);
  assert.equal(r.adminCloseCheck({ payment_mode: 'card', payment_status: 'paid' }, served).ok, true);
  assert.equal(r.adminCloseCheck({ payment_mode: 'upi', payment_status: 'paid' }, served).ok, false);
  assert.equal(r.adminCloseCheck({ payment_mode: 'cash', payment_status: 'pending' }, served).ok, false);
  assert.equal(r.adminCloseCheck({ payment_mode: 'cash', payment_status: 'paid' }, [{ status: 'ready' }]).ok, false);
  assert.equal(r.adminCloseCheck(null, served).ok, false);
});

test('dashboard status', () => {
  assert.equal(r.dashboardStatus('free', []), 'free');
  assert.equal(r.dashboardStatus('seated', []), 'occupied');
  assert.equal(r.dashboardStatus('seated', [{ status: 'cooking' }]), 'running');
  assert.equal(r.dashboardStatus('seated', [{ status: 'served' }, { status: 'cancelled' }]), 'delivered');
});
