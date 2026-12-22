import crypto from 'node:crypto';
import { tx } from './db.js';
import * as rules from './rules.js';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, msg) => { throw new HttpError(status, msg); };

const ORDER_SELECT = `
  SELECT o.*, COALESCE(json_agg(json_build_object(
      'id', oi.id, 'menu_item_id', oi.menu_item_id, 'name', m.name, 'quantity', oi.quantity,
      'unit_price', oi.unit_price, 'special_note', oi.special_note, 'locked', oi.locked)
      ORDER BY oi.id) FILTER (WHERE oi.id IS NOT NULL), '[]') AS items
  FROM orders o
  LEFT JOIN order_items oi ON oi.order_id = o.id
  LEFT JOIN menu_items m ON m.id = oi.menu_item_id`;

export function makeService(pool, notify) {
  const ordersOf = async (db, sessionId) =>
    (await db.query(`${ORDER_SELECT} WHERE o.session_id=$1 GROUP BY o.id ORDER BY o.id`, [sessionId])).rows;
  const billOf = async (db, sessionId) =>
    (await db.query('SELECT * FROM bills WHERE session_id=$1', [sessionId])).rows[0] || null;

  /** Closes the session and frees the table. Caller has already checked the rules. */
  async function closeSession(db, sessionId) {
    const s = (await db.query(
      'UPDATE table_sessions SET close_time=now() WHERE id=$1 AND close_time IS NULL RETURNING table_id', [sessionId])).rows[0];
    if (s) await db.query("UPDATE restaurant_tables SET status='free' WHERE id=$1", [s.table_id]);
    return !!s;
  }

  async function maybeAutoClose(db, sessionId) {
    const bill = await billOf(db, sessionId);
    const orders = await ordersOf(db, sessionId);
    if (rules.shouldAutoClose(bill, orders)) return closeSession(db, sessionId);
    return false;
  }

  const svc = {
    // ---- waiter / seating ------------------------------------------------
    async seatTable(tableId, waiterId) {
      const out = await tx(pool, async (db) => {
        const t = (await db.query('SELECT * FROM restaurant_tables WHERE id=$1 FOR UPDATE', [tableId])).rows[0];
        if (!t) fail(404, 'No such table');
        if (t.status === 'seated') fail(409, 'Table is already seated');
        const code = String(crypto.randomInt(0, 10000)).padStart(4, '0');
        const s = (await db.query(
          'INSERT INTO table_sessions(table_id, code, seating_waiter_id) VALUES ($1,$2,$3) RETURNING *',
          [tableId, code, waiterId])).rows[0];
        await db.query("UPDATE restaurant_tables SET status='seated' WHERE id=$1", [tableId]);
        return { session_id: s.id, table: t.label, code };
      });
      notify({ rooms: ['waiter', 'admin'], kind: 'table' });
      return out;
    },

    // ---- guest -------------------------------------------------------------
    async placeOrder(sessionId, lines) {
      if (!Array.isArray(lines) || !lines.length) fail(400, 'Order needs at least one item');
      const created = await tx(pool, async (db) => {
        // Serialises order placement so least-loaded chef selection sees a consistent load.
        await db.query('SELECT pg_advisory_xact_lock(42)');
        const s = (await db.query('SELECT * FROM table_sessions WHERE id=$1 FOR UPDATE', [sessionId])).rows[0];
        if (!s || s.close_time) fail(409, 'Session is closed');
        if (await billOf(db, sessionId)) fail(409, 'Bill already generated; no more orders for this session');

        const ids = lines.map((l) => l.menu_item_id);
        const menu = (await db.query('SELECT * FROM menu_items WHERE id = ANY($1::int[])', [ids])).rows;
        const byId = new Map(menu.map((m) => [m.id, m]));
        const full = lines.map((l) => {
          const m = byId.get(l.menu_item_id);
          if (!m) fail(400, `Unknown menu item ${l.menu_item_id}`);
          if (m.blocked) fail(409, `${m.name} is not available`);
          if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > 20) fail(400, 'Quantity must be 1 to 20');
          return { ...l, station: m.station, price: m.price, note: (l.note || '').slice(0, 200) || null };
        });

        const chefs = (await db.query(`
          SELECT s.id, s.on_duty,
                 COALESCE(array_agg(DISTINCT sa.station) FILTER (WHERE sa.station IS NOT NULL), '{}') AS stations,
                 (SELECT count(*) FROM orders o WHERE o.assigned_chef_id=s.id AND o.status IN ('queued','cooking'))::int AS load
          FROM staff s LEFT JOIN station_assignments sa ON sa.chef_id=s.id
          WHERE s.role='chef' AND s.on_duty GROUP BY s.id`)).rows;

        const plan = rules.splitByRoutingGroup(full).map((g) => {
          const chef = rules.pickChef(chefs, g.group);
          if (!chef) fail(503, `No on-duty chef available for ${g.group} items`);
          return { ...g, chef };
        });

        const orders = [];
        for (const g of plan) {
          const qty = g.lines.reduce((n, l) => n + l.quantity, 0);
          const quote = rules.quoteMinutes(qty, g.chef.load);
          const o = (await db.query(
            'INSERT INTO orders(session_id,time_quote,assigned_chef_id,station_group) VALUES ($1,$2,$3,$4) RETURNING id',
            [sessionId, quote, g.chef.id, g.group])).rows[0];
          for (const l of g.lines) {
            await db.query(
              'INSERT INTO order_items(order_id,menu_item_id,quantity,unit_price,special_note) VALUES ($1,$2,$3,$4,$5)',
              [o.id, l.menu_item_id, l.quantity, l.price, l.note]);
          }
          g.chef.load += 1; // so the next group in this basket sees updated load
          orders.push({ id: o.id, chef: g.chef.id });
        }
        return orders;
      });
      for (const o of created) notify({ rooms: [`chef:${o.chef}`, 'admin', `session:${sessionId}`], kind: 'order', orderId: o.id });
      return created.map((o) => o.id);
    },

    /** Edit quantity (0 removes the line) while the order is still queued. */
    async editItem(sessionId, orderId, itemId, quantity) {
      if (!Number.isInteger(quantity) || quantity < 0 || quantity > 20) fail(400, 'Quantity must be 0 to 20');
      const chef = await tx(pool, async (db) => {
        // Row lock: serialises with startCooking, so exactly one of them wins.
        const o = (await db.query('SELECT * FROM orders WHERE id=$1 AND session_id=$2 FOR UPDATE', [orderId, sessionId])).rows[0];
        if (!o) fail(404, 'No such order');
        if (!rules.canModifyOrder(o)) fail(409, 'Cooking has started; this order can no longer be changed');
        if (await billOf(db, sessionId)) fail(409, 'Bill already generated');
        const it = (await db.query('SELECT * FROM order_items WHERE id=$1 AND order_id=$2', [itemId, orderId])).rows[0];
        if (!it) fail(404, 'No such item');
        if (it.locked) fail(409, 'Item is locked');
        if (quantity === 0) await db.query('DELETE FROM order_items WHERE id=$1', [itemId]);
        else await db.query('UPDATE order_items SET quantity=$2 WHERE id=$1', [itemId, quantity]);
        const left = (await db.query('SELECT count(*)::int n FROM order_items WHERE order_id=$1', [orderId])).rows[0].n;
        if (left === 0) await db.query("UPDATE orders SET status='cancelled' WHERE id=$1", [orderId]);
        return o.assigned_chef_id;
      });
      notify({ rooms: [`chef:${chef}`, 'admin', `session:${sessionId}`], kind: 'order', orderId });
    },

    async cancelOrder(sessionId, orderId) {
      const chef = await tx(pool, async (db) => {
        const o = (await db.query('SELECT * FROM orders WHERE id=$1 AND session_id=$2 FOR UPDATE', [orderId, sessionId])).rows[0];
        if (!o) fail(404, 'No such order');
        if (!rules.canModifyOrder(o)) fail(409, 'Cooking has started; this order can no longer be cancelled');
        if (await billOf(db, sessionId)) fail(409, 'Bill already generated');
        await db.query("UPDATE orders SET status='cancelled' WHERE id=$1", [orderId]);
        return o.assigned_chef_id;
      });
      notify({ rooms: [`chef:${chef}`, 'admin', `session:${sessionId}`], kind: 'order', orderId });
    },

    async createBill(sessionId, paymentMode) {
      if (!['cash', 'card', 'upi'].includes(paymentMode)) fail(400, 'payment_mode must be cash, card or upi');
      await tx(pool, async (db) => {
        const s = (await db.query('SELECT * FROM table_sessions WHERE id=$1 FOR UPDATE', [sessionId])).rows[0];
        if (!s || s.close_time) fail(409, 'Session is closed');
        if (await billOf(db, sessionId)) fail(409, 'Bill already generated');
        const t = (await db.query(`
          SELECT COALESCE(sum(oi.quantity*oi.unit_price),0) AS total FROM order_items oi
          JOIN orders o ON o.id=oi.order_id WHERE o.session_id=$1 AND o.status<>'cancelled'`, [sessionId])).rows[0].total;
        if (!(t > 0)) fail(409, 'Nothing to bill yet');
        await db.query('INSERT INTO bills(session_id,total,payment_mode) VALUES ($1,$2,$3)', [sessionId, t, paymentMode]);
      });
      notify({ rooms: ['waiter', 'admin', `session:${sessionId}`], kind: 'bill' });
    },

    /** Simulated payment. UPI: the guest "pays". Cash/card: staff confirm collection. */
    async markPaid(sessionId, { by }) {
      const closed = await tx(pool, async (db) => {
        await db.query('SELECT 1 FROM table_sessions WHERE id=$1 FOR UPDATE', [sessionId]);
        const bill = await billOf(db, sessionId);
        if (!bill) fail(409, 'No bill yet');
        if (bill.payment_status === 'paid') fail(409, 'Already paid');
        if (by === 'guest' && bill.payment_mode !== 'upi') fail(403, 'Cash and card are collected by staff');
        if (by === 'staff' && bill.payment_mode === 'upi') fail(409, 'UPI bills are paid by the guest');
        await db.query("UPDATE bills SET payment_status='paid' WHERE id=$1", [bill.id]);
        await db.query('INSERT INTO payment_records(bill_id,amount,mode) VALUES ($1,$2,$3)', [bill.id, bill.total, bill.payment_mode]);
        return maybeAutoClose(db, sessionId);
      });
      notify({ rooms: ['waiter', 'admin', `session:${sessionId}`], kind: closed ? 'closed' : 'bill' });
    },

    // ---- chef --------------------------------------------------------------
    /** Atomic: the UPDATE only matches a still-queued order assigned to this chef. */
    async startCooking(orderId, chefId) {
      const o = await tx(pool, async (db) => {
        const r = (await db.query(
          "UPDATE orders SET status='cooking' WHERE id=$1 AND assigned_chef_id=$2 AND status='queued' RETURNING *",
          [orderId, chefId])).rows[0];
        if (!r) {
          const cur = (await db.query('SELECT * FROM orders WHERE id=$1', [orderId])).rows[0];
          if (!cur) fail(404, 'No such order');
          if (cur.assigned_chef_id !== chefId) fail(403, 'This order belongs to another chef');
          fail(409, `Order is ${cur.status}, not queued`);
        }
        await db.query('UPDATE order_items SET locked=true WHERE order_id=$1', [orderId]);
        return r;
      });
      notify({ rooms: [`chef:${chefId}`, 'admin', `session:${o.session_id}`], kind: 'order', orderId });
    },

    async markReady(orderId, chefId) {
      const r = (await pool.query(
        "UPDATE orders SET status='ready' WHERE id=$1 AND assigned_chef_id=$2 AND status='cooking' RETURNING *",
        [orderId, chefId])).rows[0];
      if (!r) fail(409, 'Order is not cooking, or belongs to another chef');
      notify({ rooms: [`chef:${chefId}`, 'waiter', 'admin', `session:${r.session_id}`], kind: 'order', orderId });
    },

    // ---- waiter ------------------------------------------------------------
    async markServed(orderId) {
      const { sessionId, closed } = await tx(pool, async (db) => {
        const r = (await db.query(
          "UPDATE orders SET status='served' WHERE id=$1 AND status='ready' RETURNING *", [orderId])).rows[0];
        if (!r) fail(409, 'Order is not ready for delivery');
        return { sessionId: r.session_id, closed: await maybeAutoClose(db, r.session_id) };
      });
      notify({ rooms: ['waiter', 'admin', `session:${sessionId}`], kind: closed ? 'closed' : 'order', orderId });
    },

    // ---- admin -------------------------------------------------------------
    async adminClose(sessionId) {
      await tx(pool, async (db) => {
        await db.query('SELECT 1 FROM table_sessions WHERE id=$1 FOR UPDATE', [sessionId]);
        const s = (await db.query('SELECT * FROM table_sessions WHERE id=$1', [sessionId])).rows[0];
        if (!s) fail(404, 'No such session');
        if (s.close_time) fail(409, 'Already closed');
        const chk = rules.adminCloseCheck(await billOf(db, sessionId), await ordersOf(db, sessionId));
        if (!chk.ok) fail(409, chk.reason);
        await closeSession(db, sessionId);
      });
      notify({ rooms: ['waiter', 'admin', `session:${sessionId}`], kind: 'closed' });
    },

    // ---- reads -------------------------------------------------------------
    async sessionState(sessionId) {
      const s = (await pool.query(
        'SELECT s.id, s.close_time, t.label FROM table_sessions s JOIN restaurant_tables t ON t.id=s.table_id WHERE s.id=$1',
        [sessionId])).rows[0];
      return { session: s, orders: await ordersOf(pool, sessionId), bill: await billOf(pool, sessionId) };
    },

    async chefQueue(chefId) {
      const rows = (await pool.query(`${ORDER_SELECT}
        JOIN table_sessions ts ON ts.id=o.session_id
        WHERE o.assigned_chef_id=$1 AND o.status IN ('queued','cooking','ready')
        GROUP BY o.id ORDER BY (o.status='cooking') DESC, o.created_at, o.id`, [chefId])).rows;
      const labels = new Map((await pool.query(
        'SELECT s.id, t.label FROM table_sessions s JOIN restaurant_tables t ON t.id=s.table_id')).rows.map((r) => [r.id, r.label]));
      return rows.map((o) => ({ ...o, table: labels.get(o.session_id) }));
    },

    async tablesOverview(publicUrl) {
      const tables = (await pool.query('SELECT * FROM restaurant_tables ORDER BY id')).rows;
      const sessions = (await pool.query('SELECT * FROM table_sessions WHERE close_time IS NULL')).rows;
      const out = [];
      for (const t of tables) {
        const s = sessions.find((x) => x.table_id === t.id);
        const orders = s ? await ordersOf(pool, s.id) : [];
        const bill = s ? await billOf(pool, s.id) : null;
        out.push({
          id: t.id, label: t.label, qr_link: t.qr_link || `${publicUrl}/t/${t.label}`,
          status: rules.dashboardStatus(t.status, orders),
          session_id: s?.id ?? null, code: s?.code ?? null,
          orders: orders.map((o) => ({ id: o.id, status: o.status, station_group: o.station_group, assigned_chef_id: o.assigned_chef_id, items: o.items })),
          bill,
        });
      }
      return out;
    },
  };
  return svc;
}
