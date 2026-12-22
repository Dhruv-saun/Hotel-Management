import { createPool, migrate } from '../src/db.js';
import { seed } from '../src/seed.js';
import { createApp } from '../src/app.js';

export const TEST_DB = process.env.TEST_DATABASE_URL || 'postgres://htm:htm@localhost:5432/htm_test';

export async function boot() {
  const pool = createPool(TEST_DB);
  await migrate(pool);
  await pool.query(`TRUNCATE payment_records, bills, order_items, orders, table_sessions, restaurant_tables,
    menu_items, station_assignments, staff RESTART IDENTITY CASCADE`);
  await seed(pool);
  const { server, io } = createApp(pool);
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;

  async function call(method, path, { body, token, guest } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (token) headers.authorization = `Bearer ${token}`;
    if (guest) { headers['x-session-id'] = guest.session_id; headers['x-session-code'] = guest.code; }
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  }
  const login = async (name) => {
    const staff = (await call('GET', '/api/staff')).data.find((s) => s.name.startsWith(name));
    const r = await call('POST', '/api/auth/login', { body: { staff_id: staff.id, pin: '1234' } });
    return { token: r.data.token, id: staff.id };
  };
  const close = async () => { server.closeAllConnections(); io.close(); await new Promise((r) => server.close(r)); await pool.end(); };
  return { pool, base, call, login, close };
}

/** Seat a table with waiter 1 and join as a guest. Returns guest creds + table info. */
export async function seatAndJoin(ctx, label = 'T1') {
  const waiter = await ctx.login('Waiter 1');
  const tables = (await ctx.call('GET', '/api/tables', { token: waiter.token })).data;
  const t = tables.find((x) => x.label === label);
  const seat = await ctx.call('POST', `/api/waiter/tables/${t.id}/seat`, { token: waiter.token });
  const join = await ctx.call('POST', '/api/guest/join', { body: { label, code: seat.data.code } });
  return { waiter, table: t, code: seat.data.code, guest: { session_id: join.data.session_id, code: seat.data.code } };
}

export async function menuId(ctx, name) {
  return (await ctx.call('GET', '/api/menu')).data.find((m) => m.name === name).id;
}
