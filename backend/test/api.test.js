import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { io as ioc } from 'socket.io-client';
import { boot, seatAndJoin, menuId } from './helpers.js';

let ctx;
before(async () => { ctx = await boot(); });
after(async () => { await ctx.close(); });

const order = (g, items) => ctx.call('POST', '/api/guest/orders', { guest: g, body: { items } });

test('table code: wrong code rejected, right code joins, throttled after repeated failures', async () => {
  const { code } = await seatAndJoin(ctx, 'T1');
  const bad = String((Number(code) + 1) % 10000).padStart(4, '0');
  assert.equal((await ctx.call('POST', '/api/guest/join', { body: { label: 'T1', code: bad } })).status, 401);
  assert.equal((await ctx.call('POST', '/api/guest/join', { body: { label: 'T2', code } })).status, 401); // table not seated
  for (let i = 0; i < 5; i++) await ctx.call('POST', '/api/guest/join', { body: { label: 'T1', code: bad } });
  assert.equal((await ctx.call('POST', '/api/guest/join', { body: { label: 'T1', code } })).status, 429);
});

test('mixed basket is split: tandoor -> tandoor chef, rest -> normal chef, one chef per order', async () => {
  const { guest } = await seatAndJoin(ctx, 'T3');
  const r = await order(guest, [
    { menu_item_id: await menuId(ctx, 'Butter Naan'), quantity: 2 },
    { menu_item_id: await menuId(ctx, 'Dal Makhani'), quantity: 1 },
  ]);
  assert.equal(r.status, 200);
  assert.equal(r.data.order_ids.length, 2);
  const normal = await ctx.login('Chef Ravi'), tandoor = await ctx.login('Chef Imran');
  const nq = (await ctx.call('GET', '/api/chef/queue', { token: normal.token })).data;
  const tq = (await ctx.call('GET', '/api/chef/queue', { token: tandoor.token })).data;
  assert.deepEqual(nq.map((o) => o.items.map((i) => i.name)), [['Dal Makhani']]);
  assert.deepEqual(tq.map((o) => o.items.map((i) => i.name)), [['Butter Naan']]);
  // an order is on exactly one chef's screen
  const ids = [...nq, ...tq].map((o) => o.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('a chef cannot start another chef\'s order (tandoor vs normal)', async () => {
  const { guest } = await seatAndJoin(ctx, 'T4');
  const id = (await order(guest, [{ menu_item_id: await menuId(ctx, 'Tandoori Chicken'), quantity: 1 }])).data.order_ids[0];
  const normal = await ctx.login('Chef Ravi');
  assert.equal((await ctx.call('POST', `/api/chef/orders/${id}/start`, { token: normal.token })).status, 403);
});

test('items lock when cooking starts: edit and cancel are refused afterwards', async () => {
  const { guest } = await seatAndJoin(ctx, 'T5');
  const id = (await order(guest, [{ menu_item_id: await menuId(ctx, 'Veg Biryani'), quantity: 1 }])).data.order_ids[0];
  const chef = await ctx.login('Chef Ravi');
  // editing while queued works
  let st = (await ctx.call('GET', '/api/guest/state', { guest })).data;
  const item = st.orders[0].items[0];
  assert.equal((await ctx.call('PATCH', `/api/guest/orders/${id}/items/${item.id}`, { guest, body: { quantity: 3 } })).status, 200);
  assert.equal((await ctx.call('POST', `/api/chef/orders/${id}/start`, { token: chef.token })).status, 200);
  st = (await ctx.call('GET', '/api/guest/state', { guest })).data;
  assert.equal(st.orders[0].items[0].quantity, 3);
  assert.equal(st.orders[0].items[0].locked, true);
  assert.equal((await ctx.call('PATCH', `/api/guest/orders/${id}/items/${item.id}`, { guest, body: { quantity: 1 } })).status, 409);
  assert.equal((await ctx.call('POST', `/api/guest/orders/${id}/cancel`, { guest })).status, 409);
  // second start is refused too
  assert.equal((await ctx.call('POST', `/api/chef/orders/${id}/start`, { token: chef.token })).status, 409);
});

test('race: concurrent cancel and start-cooking -> exactly one wins, state is consistent', async () => {
  for (let n = 0; n < 2; n++) {
    const { guest } = await seatAndJoin(ctx, `T${9 + n}`);
    const id = (await order(guest, [{ menu_item_id: await menuId(ctx, 'Chicken Curry'), quantity: 1 }])).data.order_ids[0];
    const chef = await ctx.login('Chef Ravi');
    const [a, b] = await Promise.all([
      ctx.call('POST', `/api/guest/orders/${id}/cancel`, { guest }),
      ctx.call('POST', `/api/chef/orders/${id}/start`, { token: chef.token }),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    const o = (await ctx.pool.query('SELECT status FROM orders WHERE id=$1', [id])).rows[0];
    assert.equal(o.status, a.status === 200 ? 'cancelled' : 'cooking');
  }
});

test('least-loaded normal chef rule: balanced via load when a second normal chef exists', async () => {
  // add a second normal chef, then place 4 single-item orders
  const id2 = (await ctx.pool.query(
    "INSERT INTO staff(name,role,pin_hash) SELECT 'Chef Extra','chef',pin_hash FROM staff LIMIT 1 RETURNING id")).rows[0].id;
  await ctx.pool.query("INSERT INTO station_assignments(chef_id,station) VALUES ($1,'general')", [id2]);
  const { guest } = await seatAndJoin(ctx, 'T11');
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push((await order(guest, [{ menu_item_id: await menuId(ctx, 'Masala Chai'), quantity: 1 }])).data.order_ids[0]);
  const { rows } = await ctx.pool.query('SELECT assigned_chef_id, count(*)::int n FROM orders WHERE id = ANY($1) GROUP BY 1', [ids]);
  // the new chef started with load 0 while Chef Ravi had earlier work, so the new chef gets the first order
  assert.equal((await ctx.pool.query('SELECT assigned_chef_id FROM orders WHERE id=$1', [ids[0]])).rows[0].assigned_chef_id, id2);
  assert.ok(rows.length >= 1);
  await ctx.pool.query('UPDATE staff SET on_duty=false WHERE id=$1', [id2]);
});

test('no on-duty chef for a station -> 503, nothing is created', async () => {
  const { guest } = await seatAndJoin(ctx, 'T12');
  await ctx.pool.query("UPDATE staff SET on_duty=false WHERE name LIKE 'Chef Imran%'");
  const before = (await ctx.pool.query('SELECT count(*)::int n FROM orders')).rows[0].n;
  const r = await order(guest, [
    { menu_item_id: await menuId(ctx, 'Dal Makhani'), quantity: 1 },
    { menu_item_id: await menuId(ctx, 'Butter Naan'), quantity: 1 },
  ]);
  assert.equal(r.status, 503);
  assert.equal((await ctx.pool.query('SELECT count(*)::int n FROM orders')).rows[0].n, before); // rolled back, no half-order
  await ctx.pool.query("UPDATE staff SET on_duty=true WHERE name LIKE 'Chef Imran%'");
});

async function fullMeal(label, mode) {
  const s = await seatAndJoin(ctx, label);
  const chef = await ctx.login('Chef Ravi');
  const id = (await order(s.guest, [
    { menu_item_id: await menuId(ctx, 'Dal Makhani'), quantity: 2 },
    { menu_item_id: await menuId(ctx, 'Masala Chai'), quantity: 1, note: 'less sugar' },
  ])).data.order_ids[0];
  const bill = await ctx.call('POST', '/api/guest/bill', { guest: s.guest, body: { payment_mode: mode } });
  assert.equal(bill.status, 200);
  await ctx.call('POST', `/api/chef/orders/${id}/start`, { token: chef.token });
  await ctx.call('POST', `/api/chef/orders/${id}/ready`, { token: chef.token });
  return { ...s, id };
}

test('bill totals this session only and blocks further orders', async () => {
  const s = await fullMeal('T13', 'cash');
  const st = (await ctx.call('GET', '/api/guest/state', { guest: s.guest })).data;
  assert.equal(st.bill.total, 2 * 260 + 40);
  assert.equal((await order(s.guest, [{ menu_item_id: await menuId(ctx, 'Gulab Jamun'), quantity: 1 }])).status, 409);
  const other = await seatAndJoin(ctx, 'T14');
  const st2 = (await ctx.call('GET', '/api/guest/state', { guest: other.guest })).data;
  assert.equal(st2.orders.length, 0);
  assert.equal(st2.bill, null);
});

test('UPI: closes automatically once paid and delivered (either order of events); admin cannot close it', async () => {
  const s = await fullMeal('T2', 'upi');
  const admin = await ctx.login('Admin');
  const tableStatus = async () => (await ctx.pool.query("SELECT status FROM restaurant_tables WHERE label='T2'")).rows[0].status;
  assert.equal((await ctx.call('POST', `/api/admin/sessions/${s.guest.session_id}/close`, { token: admin.token })).status, 409);
  assert.equal((await ctx.call('POST', '/api/guest/bill/pay', { guest: s.guest })).status, 200);
  assert.equal(await tableStatus(), 'seated'); // paid but not delivered yet
  assert.equal((await ctx.call('POST', `/api/waiter/orders/${s.id}/served`, { token: s.waiter.token })).status, 200);
  assert.equal(await tableStatus(), 'free');
  // code is dead once closed
  assert.equal((await ctx.call('GET', '/api/guest/state', { guest: s.guest })).status, 401);
  // next guest gets a fresh session and does not inherit the bill
  const next = await seatAndJoin(ctx, 'T2');
  assert.notEqual(next.guest.session_id, s.guest.session_id);
  assert.equal((await ctx.call('GET', '/api/guest/state', { guest: next.guest })).data.bill, null);
});

test('cash: not auto-closed; guest cannot self-pay; admin closes only after collection + delivery', async () => {
  const t = await fullMeal('T6', 'cash');
  const admin = await ctx.login('Admin');
  const close = () => ctx.call('POST', `/api/admin/sessions/${t.guest.session_id}/close`, { token: admin.token });
  assert.equal((await ctx.call('POST', '/api/guest/bill/pay', { guest: t.guest })).status, 403);
  assert.equal((await close()).status, 409); // unpaid
  assert.equal((await ctx.call('POST', `/api/waiter/sessions/${t.guest.session_id}/collect`, { token: t.waiter.token })).status, 200);
  assert.equal((await close()).status, 409); // paid but not delivered
  await ctx.call('POST', `/api/waiter/orders/${t.id}/served`, { token: t.waiter.token });
  assert.equal((await ctx.pool.query("SELECT status FROM restaurant_tables WHERE label='T6'")).rows[0].status, 'seated');
  assert.equal((await ctx.call('POST', `/api/admin/sessions/${t.guest.session_id}/close`, { token: t.waiter.token })).status, 403); // waiter is not admin
  assert.equal((await close()).status, 200);
  assert.equal((await ctx.pool.query("SELECT status FROM restaurant_tables WHERE label='T6'")).rows[0].status, 'free');
});

test('role checks: guest endpoints need the code, staff endpoints need the right role', async () => {
  assert.equal((await ctx.call('GET', '/api/chef/queue')).status, 401);
  const w = await ctx.login('Waiter 2');
  assert.equal((await ctx.call('GET', '/api/chef/queue', { token: w.token })).status, 403);
  assert.equal((await ctx.call('GET', '/api/guest/state', { guest: { session_id: 1, code: '0000x' } })).status, 401);
});

test('live update: chef socket receives an event when a guest places an order', async () => {
  const { guest } = await seatAndJoin(ctx, 'T8');
  const chef = await ctx.login('Chef Ravi');
  const sock = ioc(ctx.base, { auth: { token: chef.token } });
  const got = new Promise((res) => sock.on('update', res));
  await new Promise((r) => sock.on('connect', r));
  await order(guest, [{ menu_item_id: await menuId(ctx, 'Dal Makhani'), quantity: 1 }]);
  const ev = await Promise.race([got, new Promise((_, rej) => setTimeout(() => rej(new Error('no event in 3s')), 3000))]);
  assert.equal(ev.kind, 'order');
  sock.close();
  // unauthenticated sockets are refused
  const bad = ioc(ctx.base, { auth: {}, reconnection: false });
  const err = await new Promise((res) => bad.on('connect_error', res));
  assert.match(err.message, /unauthorised/);
  bad.close();
});
