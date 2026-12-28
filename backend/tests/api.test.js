import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { io as ioClient } from 'socket.io-client';
import { createPool } from '../src/db.js';
import { applySchema } from '../src/initDb.js';
import { seedDatabase } from '../src/seed.js';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';

const TEST_DB_URL = config.testDatabaseUrl;

let testPool;
let server;
let baseUrl;
let appCtx;
let dbAvailable = false;

async function req(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* binary/csv */ }
  return { status: res.status, json, text, headers: res.headers };
}

async function truncateAndSeed() {
  await testPool.query(
    `TRUNCATE helper_requests, payment_records, empty_items_reports, waiter_calls, bills, order_items, orders,
              table_sessions, menu_items, station_assignments, stations, staff, restaurant_tables
     RESTART IDENTITY CASCADE`
  );
  await seedDatabase(testPool, { pin: '4321' });
}

async function login(name, pin = '4321') {
  const res = await req('/api/auth/login', { method: 'POST', body: { name, pin } });
  assert.equal(res.status, 200, `Login failed for ${name}: ${res.text}`);
  return res.json;
}

describe('API & Socket.IO integration tests (PostgreSQL)', () => {
  before(async () => {
    try {
      testPool = createPool(TEST_DB_URL);
      await testPool.query('SELECT 1');
      await applySchema(testPool);
      dbAvailable = true;
    } catch {
      console.warn('SKIPPING API integration tests: TEST_DATABASE_URL is not reachable.');
      if (testPool) await testPool.end().catch(() => {});
      return;
    }

    appCtx = createApp({
      pool: testPool,
      callEscalationSeconds: 1,
      rebalanceAfterMinutes: 0.01,
    });
    await new Promise((resolve) => {
      server = appCtx.server.listen(0, resolve);
    });
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (appCtx) appCtx.stopBackgroundJobs();
    if (server) await new Promise((resolve) => server.close(resolve));
    if (testPool && dbAvailable) await testPool.end();
  });

  beforeEach(async () => {
    if (!dbAvailable) return;
    appCtx.throttle.resetAll();
    appCtx.staffLoginThrottle.resetAll();
    await truncateAndSeed();
  });

  it('requires auth and enforces role checks on staff endpoints', async (t) => {
    if (!dbAvailable) return t.skip('Postgres not running');

    assert.equal((await req('/api/tables')).status, 401);
    assert.equal((await req('/api/chef/queue')).status, 401);
    assert.equal((await req('/api/admin/payments')).status, 401);

    const waiter = await login('Waiter Arjun');
    assert.equal((await req('/api/chef/queue', { token: waiter.token })).status, 403);
    assert.equal((await req('/api/admin/payments', { token: waiter.token })).status, 403);
  });

  it('enforces table code gate and throttles after 5 wrong attempts', async (t) => {
    if (!dbAvailable) return t.skip('Postgres not running');

    const waiter = await login('Waiter Arjun');
    const tablesRes = await req('/api/tables', { token: waiter.token });
    const t1 = tablesRes.json.tables.find((x) => x.label === 'T1');
    const seat = await req(`/api/waiter/tables/${t1.id}/seat`, { method: 'POST', token: waiter.token });
    assert.equal(seat.status, 201);
    const code = seat.json.session.code;

    // Guest cannot place order without joining
    assert.equal((await req('/api/guest/orders', { method: 'POST', body: { items: [] } })).status, 401);

    for (let i = 0; i < 5; i += 1) {
      const bad = await req('/api/guest/join', {
        method: 'POST',
        body: { tableLabel: 'T1', code: '0000' === code ? '9999' : '0000' },
      });
      assert.equal(bad.status, 403);
    }

    const throttled = await req('/api/guest/join', {
      method: 'POST',
      body: { tableLabel: 'T1', code },
    });
    assert.equal(throttled.status, 429);
  });

  it('places mixed basket as 1 combined order on 1 bill, delivers live to tandoor chef only, reserves stock, and auto-closes UPI', async (t) => {
    if (!dbAvailable) return t.skip('Postgres not running');

    const waiter = await login('Waiter Arjun');
    const tandoorChef = await login('Chef Vikram (Tandoor)');
    const normalChef = await login('Chef Asha (General)');
    const helper = await login('Helper Deepak');
    const admin = await login('Admin');

    const chef1Events = [];
    const chef2Events = [];
    const s1 = ioClient(baseUrl, { auth: { token: tandoorChef.token } });
    const s2 = ioClient(baseUrl, { auth: { token: normalChef.token } });
    s1.on('order:new', (o) => chef1Events.push(o));
    s2.on('order:new', (o) => chef2Events.push(o));
    await Promise.all([
      new Promise((r) => s1.on('connect', r)),
      new Promise((r) => s2.on('connect', r)),
    ]);

    try {
      const t1 = (await req('/api/tables', { token: waiter.token })).json.tables.find((x) => x.label === 'T1');
      const seat = await req(`/api/waiter/tables/${t1.id}/seat`, { method: 'POST', token: waiter.token });
      const guest = await req('/api/guest/join', {
        method: 'POST',
        body: { tableLabel: 'T1', code: seat.json.session.code },
      });
      const menu = (await req('/api/menu')).json.items;
      const paneerTikka = menu.find((m) => m.name === 'Paneer Tikka'); // tandoor
      const dal = menu.find((m) => m.name === 'Dal Makhani'); // general
      const origStock = paneerTikka.stock_quantity;

      const orderRes = await req('/api/guest/orders', {
        method: 'POST',
        token: guest.json.token,
        body: {
          items: [
            { menu_item_id: paneerTikka.id, quantity: 2, special_note: 'extra spicy' },
            { menu_item_id: dal.id, quantity: 1 },
          ],
        },
      });
      assert.equal(orderRes.status, 201);
      assert.equal(orderRes.json.orders.length, 1);

      // Combined order containing tandoor MUST go to tandoor chef only
      const combinedOrd = orderRes.json.orders[0];
      assert.equal(combinedOrd.assigned_chef_id, tandoorChef.staff.id);
      assert.equal(combinedOrd.items.length, 2);

      await new Promise((r) => setTimeout(r, 150));
      assert.equal(chef1Events.length, 1);
      assert.equal(chef2Events.length, 0);

      // Verify stock reserved
      const afterMenu = (await req('/api/menu')).json.items;
      assert.equal(afterMenu.find((m) => m.id === paneerTikka.id).stock_quantity, origStock - 2);

      // Chef can send a prep help request to helpers ("Chop onions") and helper accepts & completes
      const helpCreate = await req('/api/chef/helper-requests', {
        method: 'POST',
        token: tandoorChef.token,
        body: { message: 'Chop onions' },
      });
      assert.equal(helpCreate.status, 201);
      assert.equal(
        (await req(`/api/helper/requests/${helpCreate.json.request.id}/accept`, { method: 'POST', token: helper.token })).status,
        200
      );
      assert.equal(
        (await req(`/api/helper/requests/${helpCreate.json.request.id}/done`, { method: 'POST', token: helper.token })).status,
        200
      );

      // Guest can request bill BEFORE cooking starts AND still edit queued item (bill total syncs)
      await req('/api/guest/bill', {
        method: 'POST',
        token: guest.json.token,
        body: { payment_mode: 'upi' },
      });
      const dalLine = combinedOrd.items.find((i) => i.menu_item_id === dal.id);
      const editRes = await req(`/api/guest/orders/${combinedOrd.id}/items/${dalLine.id}`, {
        method: 'PATCH',
        token: guest.json.token,
        body: { quantity: 2 },
      });
      assert.equal(editRes.status, 200);

      // Pay UPI BEFORE food delivered -> must NOT auto-close
      const payRes = await req('/api/guest/bill/pay', {
        method: 'POST',
        token: guest.json.token,
      });
      assert.equal(payRes.status, 200);
      assert.equal(payRes.json.autoClosed, null);

      // Admin cannot close UPI table
      const adminClose = await req(`/api/admin/sessions/${seat.json.session.id}/close`, {
        method: 'POST',
        token: admin.token,
      });
      assert.equal(adminClose.status, 409);

      // Start, ready, serve -> triggers auto-close
      assert.equal((await req(`/api/chef/orders/${combinedOrd.id}/start`, { method: 'POST', token: tandoorChef.token })).status, 200);
      assert.equal((await req(`/api/chef/orders/${combinedOrd.id}/ready`, { method: 'POST', token: tandoorChef.token })).status, 200);
      await req(`/api/waiter/orders/${combinedOrd.id}/served`, { method: 'POST', token: waiter.token });

      const gState = await req('/api/guest/state', { token: guest.json.token });
      assert.equal(gState.json.session.closed, true);

      // Old code rejected after close
      const rejoin = await req('/api/guest/join', {
        method: 'POST',
        body: { tableLabel: 'T1', code: seat.json.session.code },
      });
      assert.equal(rejoin.status, 404);

      // Export CSV & payments history
      const csv = await req('/api/admin/export?format=csv', { token: admin.token });
      assert.equal(csv.status, 200);
      assert.match(csv.text, /Paneer Tikka/);

      const payments = await req('/api/admin/payments', { token: admin.token });
      assert.equal(payments.json.payments.length, 1);
    } finally {
      s1.disconnect();
      s2.disconnect();
    }
  });

  it('decides cancel-vs-start race atomically 100 times with exactly one winner', async (t) => {
    if (!dbAvailable) return t.skip('Postgres not running');

    const waiter = await login('Waiter Arjun');
    const t1 = (await req('/api/tables', { token: waiter.token })).json.tables.find((x) => x.label === 'T1');
    const seat = await req(`/api/waiter/tables/${t1.id}/seat`, { method: 'POST', token: waiter.token });
    const guest = await req('/api/guest/join', {
      method: 'POST',
      body: { tableLabel: 'T1', code: seat.json.session.code },
    });
    const menu = (await req('/api/menu')).json.items;
    const chai = menu.find((m) => m.name === 'Masala Chai');
    await testPool.query(`UPDATE menu_items SET stock_quantity = 200 WHERE id = $1`, [chai.id]);
    const chef1 = await login('Chef Vikram (Tandoor)');
    const chef2 = await login('Chef Asha (General)');
    const tokenByChef = { [chef1.staff.id]: chef1.token, [chef2.staff.id]: chef2.token };

    for (let i = 0; i < 100; i += 1) {
      const ordRes = await req('/api/guest/orders', {
        method: 'POST',
        token: guest.json.token,
        body: { items: [{ menu_item_id: chai.id, quantity: 1 }] },
      });
      const ord = ordRes.json.orders[0];
      const [cancelRes, startRes] = await Promise.all([
        req(`/api/guest/orders/${ord.id}/cancel`, { method: 'POST', token: guest.json.token }),
        req(`/api/chef/orders/${ord.id}/start`, { method: 'POST', token: tokenByChef[ord.assigned_chef_id] }),
      ]);
      const winners = [cancelRes.status === 200, startRes.status === 200].filter(Boolean).length;
      assert.equal(winners, 1, `Iteration ${i}: expected exactly 1 winner`);
    }
  });

  it('broadcasts waiter calls, enforces first-accept-wins, and escalates unaccepted calls', async (t) => {
    if (!dbAvailable) return t.skip('Postgres not running');

    const waiter1 = await login('Waiter Arjun');
    const waiter2 = await login('Waiter Meera');
    const admin = await login('Admin');
    const t1 = (await req('/api/tables', { token: waiter1.token })).json.tables.find((x) => x.label === 'T1');
    const seat = await req(`/api/waiter/tables/${t1.id}/seat`, { method: 'POST', token: waiter1.token });
    const guest = await req('/api/guest/join', {
      method: 'POST',
      body: { tableLabel: 'T1', code: seat.json.session.code },
    });

    const callRes = await req('/api/guest/call', { method: 'POST', token: guest.json.token });
    assert.equal(callRes.status, 201);
    const callId = callRes.json.call.id;

    // Wait for escalation (configured to 1s in test app)
    await new Promise((r) => setTimeout(r, 1250));
    const alerts = await req('/api/admin/alerts', { token: admin.token });
    assert.equal(alerts.json.escalated_calls.length, 1);

    // Concurrent accept -> exactly one wins
    const [a1, a2] = await Promise.all([
      req(`/api/waiter/calls/${callId}/accept`, { method: 'POST', token: waiter1.token }),
      req(`/api/waiter/calls/${callId}/accept`, { method: 'POST', token: waiter2.token }),
    ]);
    assert.equal([a1.status === 200, a2.status === 200].filter(Boolean).length, 1);
  });

  it('voids queued orders via staff endpoint, returns stock, and refuses voiding cooking orders', async (t) => {
    if (!dbAvailable) return t.skip('Postgres not running');

    const waiter = await login('Waiter Arjun');
    const chef = await login('Chef Asha (General)');
    const t1 = (await req('/api/tables', { token: waiter.token })).json.tables.find((x) => x.label === 'T1');
    const seat = await req(`/api/waiter/tables/${t1.id}/seat`, { method: 'POST', token: waiter.token });
    const guest = await req('/api/guest/join', {
      method: 'POST',
      body: { tableLabel: 'T1', code: seat.json.session.code },
    });
    const menu = (await req('/api/menu')).json.items;
    const dal = menu.find((m) => m.name === 'Dal Makhani');
    const startStock = dal.stock_quantity;

    const ordRes = await req('/api/guest/orders', {
      method: 'POST',
      token: guest.json.token,
      body: { items: [{ menu_item_id: dal.id, quantity: 2 }] },
    });
    const oid = ordRes.json.orders[0].id;

    // Void queued order -> returns stock
    const voidRes = await req(`/api/staff/orders/${oid}/void`, {
      method: 'POST',
      token: waiter.token,
      body: { reason: 'Prank order' },
    });
    assert.equal(voidRes.status, 200);
    assert.equal(voidRes.json.order.status, 'cancelled');
    const afterMenu = (await req('/api/menu')).json.items;
    assert.equal(afterMenu.find((m) => m.id === dal.id).stock_quantity, startStock);

    // Cooking order cannot be voided
    const ord2 = await req('/api/guest/orders', {
      method: 'POST',
      token: guest.json.token,
      body: { items: [{ menu_item_id: dal.id, quantity: 1 }] },
    });
    const oid2 = ord2.json.orders[0].id;
    const chefTok = ord2.json.orders[0].assigned_chef_id === chef.staff.id
      ? chef.token
      : (await login('Chef Vikram (Tandoor)')).token;
    assert.equal((await req(`/api/chef/orders/${oid2}/start`, { method: 'POST', token: chefTok })).status, 200);
    assert.equal((await req(`/api/staff/orders/${oid2}/void`, { method: 'POST', token: waiter.token })).status, 409);
  });

  it('tracks collected_by_id on cash payments and returns staff name in Admin payment history', async (t) => {
    if (!dbAvailable) return t.skip('Postgres not running');

    const waiter = await login('Waiter Meera');
    const admin = await login('Admin');
    const t2 = (await req('/api/tables', { token: waiter.token })).json.tables.find((x) => x.label === 'T2');
    const seat = await req(`/api/waiter/tables/${t2.id}/seat`, { method: 'POST', token: waiter.token });
    const guest = await req('/api/guest/join', {
      method: 'POST',
      body: { tableLabel: 'T2', code: seat.json.session.code },
    });
    const chai = (await req('/api/menu')).json.items.find((m) => m.name === 'Masala Chai');
    await req('/api/guest/orders', {
      method: 'POST',
      token: guest.json.token,
      body: { items: [{ menu_item_id: chai.id, quantity: 2 }] },
    });
    await req('/api/guest/bill', {
      method: 'POST',
      token: guest.json.token,
      body: { payment_mode: 'cash' },
    });
    const collect = await req(`/api/waiter/sessions/${seat.json.session.id}/collect`, {
      method: 'POST',
      token: waiter.token,
      body: { mode: 'cash' },
    });
    assert.equal(collect.status, 200);

    const history = await req('/api/admin/payments', { token: admin.token });
    assert.equal(history.status, 200);
    assert.equal(history.json.payments.length, 1);
    assert.equal(history.json.payments[0].collected_by_name, 'Waiter Meera');
    assert.equal(history.json.payments[0].collected_by_role, 'waiter');
  });

  it('exports orders as a valid XLSX spreadsheet for Admin', async (t) => {
    if (!dbAvailable) return t.skip('Postgres not running');

    const admin = await login('Admin');
    const res = await fetch(`${baseUrl}/api/admin/export?format=xlsx`, {
      headers: { Authorization: `Bearer ${admin.token}` },
    });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /spreadsheetml\.sheet/);
    const buf = new Uint8Array(await res.arrayBuffer());
    // XLSX is a ZIP archive starting with 'PK' (0x50 0x4b)
    assert.equal(buf[0], 0x50);
    assert.equal(buf[1], 0x4b);
  });

  it('enforces Admin delete safeguards for self, open tables, and unused staff/tables', async (t) => {
    if (!dbAvailable) return t.skip('Postgres not running');

    const admin = await login('Admin');
    const waiter = await login('Waiter Arjun');

    // Cannot delete self
    assert.equal(
      (await req(`/api/admin/staff/${admin.staff.id}`, { method: 'DELETE', token: admin.token })).status,
      409
    );

    // Cannot delete table with an open session
    const t1 = (await req('/api/tables', { token: admin.token })).json.tables.find((x) => x.label === 'T1');
    await req(`/api/waiter/tables/${t1.id}/seat`, { method: 'POST', token: waiter.token });
    assert.equal(
      (await req(`/api/admin/tables/${t1.id}`, { method: 'DELETE', token: admin.token })).status,
      409
    );

    // Can add & delete unused staff and unused table cleanly
    const newStaff = await req('/api/admin/staff', {
      method: 'POST',
      token: admin.token,
      body: { name: 'Temp Helper', role: 'helper', pin: '5678' },
    });
    assert.equal(newStaff.status, 201);
    assert.equal(
      (await req(`/api/admin/staff/${newStaff.json.staff.id}`, { method: 'DELETE', token: admin.token })).status,
      200
    );

    const newTbl = await req('/api/admin/tables', {
      method: 'POST',
      token: admin.token,
      body: { label: 'T99' },
    });
    assert.equal(newTbl.status, 201);
    assert.equal(
      (await req(`/api/admin/tables/${newTbl.json.table.id}`, { method: 'DELETE', token: admin.token })).status,
      200
    );
  });
});
