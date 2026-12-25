/**
 * Simulated dinner-rush concurrency test (Milestone 11).
 * Drives 14 tables, 6 waiters, 2 chefs concurrently against a running server.
 * Usage: API_URL=http://localhost:4000 DEV_SEED_PIN=1234 node tests/dinner-rush.js
 */

const API_URL = process.env.API_URL || 'http://localhost:4000';
const PIN = process.env.DEV_SEED_PIN || '1234';

async function api(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${data.error || 'error'}`);
  return data;
}

async function main() {
  const t0 = Date.now();
  const waiterNames = [
    'Waiter Arjun', 'Waiter Meera', 'Waiter Rohan',
    'Waiter Priya', 'Waiter Kabir', 'Waiter Nisha',
  ];
  const waiters = await Promise.all(
    waiterNames.map((name) => api('/api/auth/login', { method: 'POST', body: { name, pin: PIN } }))
  );
  const tandoorChef = await api('/api/auth/login', {
    method: 'POST',
    body: { name: 'Chef Vikram (Tandoor)', pin: PIN },
  });
  const normalChef = await api('/api/auth/login', {
    method: 'POST',
    body: { name: 'Chef Asha (General)', pin: PIN },
  });
  const chefTokens = {
    [tandoorChef.staff.id]: tandoorChef.token,
    [normalChef.staff.id]: normalChef.token,
  };

  const { tables } = await api('/api/tables', { token: waiters[0].token });
  const { items: menu } = await api('/api/menu');
  const tandoorItem = menu.find((m) => m.station === 'tandoor');
  const generalItem = menu.find((m) => m.station === 'general');

  // 1. Seat all 14 tables concurrently using 6 waiters
  const sessions = await Promise.all(
    tables.map((tbl, idx) =>
      api(`/api/waiter/tables/${tbl.id}/seat`, {
        method: 'POST',
        token: waiters[idx % waiters.length].token,
      }).then((r) => ({ ...r.session, tableLabel: tbl.label }))
    )
  );

  // 2. Guests join and place mixed baskets concurrently
  const guestSessions = await Promise.all(
    sessions.map(async (s) => {
      const g = await api('/api/guest/join', {
        method: 'POST',
        body: { tableLabel: s.tableLabel, code: s.code },
      });
      const ord = await api('/api/guest/orders', {
        method: 'POST',
        token: g.token,
        body: {
          items: [
            { menu_item_id: tandoorItem.id, quantity: 1 },
            { menu_item_id: generalItem.id, quantity: 1 },
          ],
        },
      });
      return { session: s, guestToken: g.token, orders: ord.orders };
    })
  );

  const allOrders = guestSessions.flatMap((g) => g.orders);
  const tandoorOrders = allOrders.filter((o) => o.station_group === 'tandoor');
  const badTandoor = tandoorOrders.filter((o) => o.assigned_chef_id !== tandoorChef.staff.id);
  if (badTandoor.length > 0) {
    throw new Error(`Rule violation: ${badTandoor.length} tandoor orders routed to non-tandoor chef!`);
  }

  // 3. Chefs start & mark ready, waiters serve
  for (const ord of allOrders) {
    const tok = chefTokens[ord.assigned_chef_id];
    await api(`/api/chef/orders/${ord.id}/start`, { method: 'POST', token: tok });
    await api(`/api/chef/orders/${ord.id}/ready`, { method: 'POST', token: tok });
    await api(`/api/waiter/orders/${ord.id}/served`, { method: 'POST', token: waiters[0].token });
  }

  // 4. Guests pay UPI -> auto-close
  await Promise.all(
    guestSessions.map(async (g) => {
      await api('/api/guest/bill', { method: 'POST', token: g.guestToken, body: { payment_mode: 'upi' } });
      await api('/api/guest/bill/pay', { method: 'POST', token: g.guestToken });
    })
  );

  const elapsedMs = Date.now() - t0;
  console.log(
    JSON.stringify(
      {
        status: 'PASS',
        tables: sessions.length,
        ordersCreated: allOrders.length,
        tandoorRuleViolations: badTandoor.length,
        elapsedMs,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error('Dinner-rush test failed:', err);
  process.exit(1);
});
