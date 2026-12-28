import { withTx } from './db.js';
import { config } from './config.js';
import { defaultPaymentProvider } from './payment.js';
import {
  shouldAutoClose,
  adminCloseCheck,
  planOrderAssignments,
  computeWaitQuote,
  isOrderLate,
  canEditOrCancelOrder,
  isMenuItemAvailable,
  computeTableDashboardStatus,
  generateTableCode,
  normalizeStation,
  ALLOWED_STAFF_ROLES,
  PAYMENT_MODES,
} from './rules.js';
import { hashPin, checkNewPin } from './auth.js';

export class HttpError extends Error {
  constructor(status, message, details = undefined) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

function roundMoney(num) {
  return Number(num || 0).toFixed(2);
}

async function getChefsWithStations(client) {
  const res = await client.query(
    `SELECT s.id, s.name, s.on_duty,
            COALESCE(array_agg(sa.station ORDER BY sa.station) FILTER (WHERE sa.station IS NOT NULL), '{}') AS stations
     FROM staff s
     LEFT JOIN station_assignments sa ON sa.chef_id = s.id
     WHERE s.role = 'chef'
     GROUP BY s.id
     ORDER BY s.id`
  );
  return res.rows;
}

async function getChefLoads(client) {
  const res = await client.query(
    `SELECT assigned_chef_id, COUNT(*)::int AS cnt
     FROM orders
     WHERE status IN ('queued', 'cooking')
     GROUP BY assigned_chef_id`
  );
  const loads = {};
  for (const row of res.rows) {
    loads[row.assigned_chef_id] = row.cnt;
  }
  return loads;
}

async function closeSessionInternal(client, sessionId) {
  const sessRes = await client.query(
    `UPDATE table_sessions
     SET close_time = NOW()
     WHERE id = $1 AND close_time IS NULL
     RETURNING id, table_id`,
    [sessionId]
  );
  if (sessRes.rows.length === 0) return null;
  const tableId = sessRes.rows[0].table_id;
  await client.query(
    `UPDATE restaurant_tables SET status = 'free' WHERE id = $1`,
    [tableId]
  );
  return { sessionId, tableId };
}

async function computeSessionTotal(client, sessionId) {
  const res = await client.query(
    `SELECT COALESCE(SUM(oi.unit_price * oi.quantity), 0)::numeric(10,2) AS total
     FROM orders o
     JOIN order_items oi ON oi.order_id = o.id
     WHERE o.session_id = $1
       AND o.status NOT IN ('cancelled', 'rejected')`,
    [sessionId]
  );
  return res.rows[0].total;
}

async function getOrderFull(client, orderId) {
  const res = await client.query(
    `SELECT o.*, s.name AS chef_name, ts.table_id, rt.label AS table_label,
            h.name AS handed_off_by_name,
            COALESCE(
              json_agg(
                json_build_object(
                  'id', oi.id,
                  'menu_item_id', oi.menu_item_id,
                  'name', mi.name,
                  'station', mi.station,
                  'blocked', mi.blocked,
                  'quantity', oi.quantity,
                  'unit_price', oi.unit_price,
                  'special_note', oi.special_note,
                  'locked', oi.locked
                ) ORDER BY oi.id
              ) FILTER (WHERE oi.id IS NOT NULL),
              '[]'::json
            ) AS items
     FROM orders o
     JOIN staff s ON s.id = o.assigned_chef_id
     LEFT JOIN staff h ON h.id = o.handed_off_by_id
     JOIN table_sessions ts ON ts.id = o.session_id
     JOIN restaurant_tables rt ON rt.id = ts.table_id
     LEFT JOIN order_items oi ON oi.order_id = o.id
     LEFT JOIN menu_items mi ON mi.id = oi.menu_item_id
     WHERE o.id = $1
     GROUP BY o.id, s.name, ts.table_id, rt.label, h.name`,
    [orderId]
  );
  if (res.rows.length === 0) return null;
  const order = res.rows[0];
  order.is_late = isOrderLate(order);
  order.has_blocked_item = order.status === 'queued' && order.items.some((i) => i.blocked);
  return order;
}

async function returnStockForOrder(client, orderId) {
  const itemsRes = await client.query(
    `SELECT menu_item_id, quantity FROM order_items WHERE order_id = $1 ORDER BY menu_item_id`,
    [orderId]
  );
  for (const item of itemsRes.rows) {
    await client.query(
      `UPDATE menu_items
       SET stock_quantity = stock_quantity + $1, updated_at = NOW()
       WHERE id = $2`,
      [item.quantity, item.menu_item_id]
    );
  }
}

export async function getMenu(pool, { includeUnavailable = false } = {}) {
  const res = await pool.query(
    `SELECT id, name, description, price, category, station, stock_quantity, blocked, updated_at
     FROM menu_items
     ORDER BY category, name`
  );
  const chefs = await getChefsWithStations(pool);
  const onDutyStations = new Set();
  for (const c of chefs) {
    if (c.on_duty) {
      for (const st of c.stations) onDutyStations.add(normalizeStation(st));
    }
  }

  const enriched = res.rows.map((item) => ({
    ...item,
    available: isMenuItemAvailable(item),
    has_on_duty_chef: onDutyStations.has(normalizeStation(item.station)),
  }));

  if (includeUnavailable) return enriched;
  return enriched.filter((i) => i.available);
}

export async function getTableByLabel(pool, label) {
  const res = await pool.query(
    `SELECT rt.id, rt.label, rt.qr_link, rt.status,
            ts.id AS open_session_id
     FROM restaurant_tables rt
     LEFT JOIN table_sessions ts ON ts.table_id = rt.id AND ts.close_time IS NULL
     WHERE UPPER(rt.label) = UPPER($1)`,
    [label]
  );
  if (res.rows.length === 0) throw new HttpError(404, 'Table not found.');
  return {
    id: res.rows[0].id,
    label: res.rows[0].label,
    qr_link: res.rows[0].qr_link,
    status: res.rows[0].status,
    seated: Boolean(res.rows[0].open_session_id),
  };
}

export async function seatTable(pool, tableId, waiterId) {
  return withTx(async (client) => {
    const tRes = await client.query(
      `SELECT id, label, status FROM restaurant_tables WHERE id = $1 FOR UPDATE`,
      [tableId]
    );
    if (tRes.rows.length === 0) throw new HttpError(404, 'Table not found.');

    const openRes = await client.query(
      `SELECT id FROM table_sessions WHERE table_id = $1 AND close_time IS NULL`,
      [tableId]
    );
    if (openRes.rows.length > 0) {
      throw new HttpError(409, 'Table already has an open session.');
    }

    const code = generateTableCode(config.tableCodeLength);
    const sessRes = await client.query(
      `INSERT INTO table_sessions (table_id, code, seating_waiter_id)
       VALUES ($1, $2, $3)
       RETURNING id, table_id, code, start_time`,
      [tableId, code, waiterId]
    );
    await client.query(
      `UPDATE restaurant_tables SET status = 'seated' WHERE id = $1`,
      [tableId]
    );

    return {
      ...sessRes.rows[0],
      table_label: tRes.rows[0].label,
    };
  }, pool);
}

export async function joinTableSession(pool, tableLabel, code) {
  const res = await pool.query(
    `SELECT ts.id, ts.table_id, ts.code, ts.start_time, rt.label AS table_label
     FROM restaurant_tables rt
     JOIN table_sessions ts ON ts.table_id = rt.id AND ts.close_time IS NULL
     WHERE UPPER(rt.label) = UPPER($1)`,
    [tableLabel]
  );
  if (res.rows.length === 0) {
    throw new HttpError(404, 'This table is not currently seated. Please ask a waiter to seat you.');
  }
  const session = res.rows[0];
  if (String(session.code) !== String(code || '').trim()) {
    throw new HttpError(403, 'Invalid table code.');
  }
  return session;
}

export async function getGuestState(pool, sessionId) {
  const sessRes = await pool.query(
    `SELECT ts.id, ts.table_id, ts.start_time, ts.close_time, rt.label AS table_label
     FROM table_sessions ts
     JOIN restaurant_tables rt ON rt.id = ts.table_id
     WHERE ts.id = $1`,
    [sessionId]
  );
  if (sessRes.rows.length === 0) throw new HttpError(404, 'Session not found.');
  const session = sessRes.rows[0];

  const ordersRes = await pool.query(
    `SELECT id FROM orders WHERE session_id = $1 ORDER BY created_at ASC, id ASC`,
    [sessionId]
  );
  const orders = [];
  for (const row of ordersRes.rows) {
    const full = await getOrderFull(pool, row.id);
    if (full) orders.push(full);
  }

  const billRes = await pool.query(
    `SELECT * FROM bills WHERE session_id = $1`,
    [sessionId]
  );
  const bill = billRes.rows[0] || null;

  const runningTotal = await computeSessionTotal(pool, sessionId);

  const callRes = await pool.query(
    `SELECT wc.*, s.name AS accepted_by_name
     FROM waiter_calls wc
     LEFT JOIN staff s ON s.id = wc.accepted_by_id
     WHERE wc.session_id = $1
     ORDER BY wc.created_at DESC
     LIMIT 1`,
    [sessionId]
  );

  const allOrdersDelivered = orders.every((o) =>
    ['served', 'cancelled', 'rejected'].includes(o.status)
  );
  const paidWaitingForFood =
    Boolean(bill && bill.payment_status === 'paid' && !session.close_time && !allOrdersDelivered);

  return {
    session: {
      id: session.id,
      table_id: session.table_id,
      table_label: session.table_label,
      start_time: session.start_time,
      close_time: session.close_time,
      closed: Boolean(session.close_time),
    },
    orders,
    bill,
    running_total: runningTotal,
    latest_call: callRes.rows[0] || null,
    paid_waiting_for_food: paidWaitingForFood,
  };
}

async function syncPendingBillTotal(client, sessionId) {
  const billRes = await client.query(
    `SELECT id, payment_status FROM bills WHERE session_id = $1 FOR UPDATE`,
    [sessionId]
  );
  if (billRes.rows.length > 0 && billRes.rows[0].payment_status === 'pending') {
    const newTotal = await computeSessionTotal(client, sessionId);
    await client.query(`UPDATE bills SET total = $1 WHERE id = $2`, [newTotal, billRes.rows[0].id]);
  }
}

export async function placeGuestOrders(pool, sessionId, rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new HttpError(400, 'Please add at least one item to your order.');
  }

  return withTx(async (client) => {
    const sessRes = await client.query(
      `SELECT id, table_id, close_time FROM table_sessions WHERE id = $1 FOR UPDATE`,
      [sessionId]
    );
    if (sessRes.rows.length === 0 || sessRes.rows[0].close_time) {
      throw new HttpError(403, 'This table session is closed. Please scan the table QR for a new seating.');
    }

    const billCheck = await client.query(
      `SELECT id, payment_status FROM bills WHERE session_id = $1`,
      [sessionId]
    );
    if (billCheck.rows.length > 0 && billCheck.rows[0].payment_status === 'paid') {
      throw new HttpError(409, 'Bill has already been paid; new orders are closed for this session.');
    }

    // Aggregate quantities per menu_item_id for stock validation
    const qtyNeeded = new Map();
    const normalizedItems = [];
    for (const entry of rawItems) {
      const menuItemId = Number(entry.menu_item_id);
      const quantity = Number(entry.quantity);
      if (!Number.isInteger(menuItemId) || menuItemId <= 0) {
        throw new HttpError(400, 'Invalid menu item.');
      }
      if (!Number.isInteger(quantity) || quantity < 1) {
        throw new HttpError(400, 'Item quantity must be at least 1.');
      }
      const note = entry.special_note ? String(entry.special_note).trim().slice(0, 200) : null;
      qtyNeeded.set(menuItemId, (qtyNeeded.get(menuItemId) || 0) + quantity);
      normalizedItems.push({ menuItemId, quantity, special_note: note });
    }

    // Lock menu items in sorted id order to avoid deadlocks
    const itemIds = Array.from(qtyNeeded.keys()).sort((a, b) => a - b);
    const menuRes = await client.query(
      `SELECT * FROM menu_items WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE`,
      [itemIds]
    );
    const menuMap = new Map(menuRes.rows.map((m) => [m.id, m]));

    for (const [id, needed] of qtyNeeded.entries()) {
      const item = menuMap.get(id);
      if (!item) throw new HttpError(404, `Menu item #${id} not found.`);
      if (item.blocked) throw new HttpError(409, `"${item.name}" is currently unavailable.`);
      if (item.stock_quantity < needed) {
        throw new HttpError(
          409,
          `Only ${item.stock_quantity} left of "${item.name}".`
        );
      }
    }

    const enrichedItems = normalizedItems.map((entry) => ({
      menuItem: menuMap.get(entry.menuItemId),
      quantity: entry.quantity,
      special_note: entry.special_note,
    }));

    // DECIDED 2026-12-25 + graceful fallback:
    // Prefer ONE combined order on the session's bill when one chef covers all stations.
    // If no single chef covers every station (e.g. separate Tandoor & Grill chefs),
    // automatically split by station on the same bill instead of failing with HTTP 503.
    const chefs = await getChefsWithStations(client);
    const loads = await getChefLoads(client);
    const plan = planOrderAssignments(enrichedItems, chefs, loads);

    if (plan.missingStations && plan.missingStations.length > 0) {
      throw new HttpError(
        503,
        `No chef is currently on duty for station(s): ${plan.missingStations.join(', ')}. Please notify a waiter.`
      );
    }

    const createdOrderIds = [];
    for (const assignment of plan.assignments) {
      const chef = assignment.chef;
      const chefLoad = loads[chef.id] || 0;
      const totalQty = assignment.items.reduce((sum, i) => sum + i.quantity, 0);
      const timeQuote = computeWaitQuote(chefLoad, totalQty);

      const orderRes = await client.query(
        `INSERT INTO orders (session_id, time_quote, status, assigned_chef_id, station_group)
         VALUES ($1, $2, 'queued', $3, $4)
         RETURNING id`,
        [sessionId, timeQuote, chef.id, assignment.stationGroup]
      );
      const orderId = orderRes.rows[0].id;
      createdOrderIds.push(orderId);
      loads[chef.id] = chefLoad + 1;

      for (const line of assignment.items) {
        await client.query(
          `INSERT INTO order_items (order_id, menu_item_id, quantity, unit_price, special_note, locked)
           VALUES ($1, $2, $3, $4, $5, FALSE)`,
          [orderId, line.menuItem.id, line.quantity, line.menuItem.price, line.special_note]
        );
      }
    }

    // Reserve stock in the same transaction (Rule 7.10)
    const changedMenuItems = [];
    for (const [id, needed] of qtyNeeded.entries()) {
      const upd = await client.query(
        `UPDATE menu_items
         SET stock_quantity = stock_quantity - $1, updated_at = NOW()
         WHERE id = $2
         RETURNING id, name, stock_quantity, blocked`,
        [needed, id]
      );
      changedMenuItems.push(upd.rows[0]);
    }

    // Keep any existing pending bill total synchronized on the same bill
    await syncPendingBillTotal(client, sessionId);

    const orders = [];
    for (const id of createdOrderIds) {
      orders.push(await getOrderFull(client, id));
    }
    return {
      orders,
      changedMenuItems,
      fallbackSplit: plan.fallbackSplit,
      notice: plan.fallbackSplit
        ? `No single chef covers all stations in this basket, so it was split into ${orders.length} station orders on the same bill.`
        : null,
    };
  }, pool);
}

export async function editGuestOrderItem(pool, sessionId, orderId, itemId, { quantity, special_note }) {
  return withTx(async (client) => {
    const billRes = await client.query(`SELECT id, payment_status FROM bills WHERE session_id = $1`, [sessionId]);
    const billPaid = billRes.rows.length > 0 && billRes.rows[0].payment_status === 'paid';

    const orderRes = await client.query(
      `SELECT * FROM orders WHERE id = $1 AND session_id = $2 FOR UPDATE`,
      [orderId, sessionId]
    );
    if (orderRes.rows.length === 0) throw new HttpError(404, 'Order not found.');
    const order = orderRes.rows[0];

    const check = canEditOrCancelOrder(order, billPaid);
    if (!check.allowed) throw new HttpError(409, check.reason);

    const itemRes = await client.query(
      `SELECT * FROM order_items WHERE id = $1 AND order_id = $2 FOR UPDATE`,
      [itemId, orderId]
    );
    if (itemRes.rows.length === 0) throw new HttpError(404, 'Order item not found.');
    const item = itemRes.rows[0];
    if (item.locked) throw new HttpError(409, 'This item is locked because cooking has started.');

    let newQty = item.quantity;
    if (quantity !== undefined) {
      newQty = Number(quantity);
      if (!Number.isInteger(newQty) || newQty < 1) {
        throw new HttpError(400, 'Quantity must be at least 1.');
      }
      const diff = newQty - item.quantity;
      if (diff !== 0) {
        const menuRes = await client.query(
          `SELECT stock_quantity, name, blocked FROM menu_items WHERE id = $1 FOR UPDATE`,
          [item.menu_item_id]
        );
        const menuItem = menuRes.rows[0];
        if (diff > 0) {
          if (menuItem.blocked) throw new HttpError(409, `"${menuItem.name}" is unavailable.`);
          if (menuItem.stock_quantity < diff) {
            throw new HttpError(409, `Only ${menuItem.stock_quantity} more left of "${menuItem.name}".`);
          }
        }
        await client.query(
          `UPDATE menu_items SET stock_quantity = stock_quantity - $1, updated_at = NOW() WHERE id = $2`,
          [diff, item.menu_item_id]
        );
      }
    }

    const newNote =
      special_note !== undefined
        ? (special_note ? String(special_note).trim().slice(0, 200) : null)
        : item.special_note;

    await client.query(
      `UPDATE order_items SET quantity = $1, special_note = $2 WHERE id = $3`,
      [newQty, newNote, itemId]
    );

    await syncPendingBillTotal(client, sessionId);
    return getOrderFull(client, orderId);
  }, pool);
}

export async function cancelGuestOrder(pool, sessionId, orderId) {
  return withTx(async (client) => {
    const billRes = await client.query(`SELECT id, payment_status FROM bills WHERE session_id = $1`, [sessionId]);
    if (billRes.rows.length > 0 && billRes.rows[0].payment_status === 'paid') {
      throw new HttpError(409, 'Cannot cancel after the bill has been paid.');
    }

    // Atomic conditional UPDATE decides the cancel-vs-start race
    const upd = await client.query(
      `UPDATE orders
       SET status = 'cancelled'
       WHERE id = $1 AND session_id = $2 AND status = 'queued'
       RETURNING id`,
      [orderId, sessionId]
    );

    if (upd.rows.length === 0) {
      const exists = await client.query(
        `SELECT status FROM orders WHERE id = $1 AND session_id = $2`,
        [orderId, sessionId]
      );
      if (exists.rows.length === 0) throw new HttpError(404, 'Order not found.');
      throw new HttpError(409, 'Order cannot be cancelled because cooking has already started or it was closed.');
    }

    await returnStockForOrder(client, orderId);
    await syncPendingBillTotal(client, sessionId);
    return getOrderFull(client, orderId);
  }, pool);
}

export async function voidQueuedOrderByStaff(pool, orderId, staffName, reason = '') {
  return withTx(async (client) => {
    const cleanReason = String(reason || `Voided by ${staffName}`).trim().slice(0, 200);
    const upd = await client.query(
      `UPDATE orders
       SET status = 'cancelled', reject_reason = $2
       WHERE id = $1 AND status = 'queued'
       RETURNING id, session_id`,
      [orderId, cleanReason]
    );
    if (upd.rows.length === 0) {
      const exists = await client.query(`SELECT status FROM orders WHERE id = $1`, [orderId]);
      if (exists.rows.length === 0) throw new HttpError(404, 'Order not found.');
      throw new HttpError(409, 'Only queued orders can be voided.');
    }
    await returnStockForOrder(client, orderId);
    await syncPendingBillTotal(client, upd.rows[0].session_id);
    return getOrderFull(client, orderId);
  }, pool);
}

export async function requestGuestBill(pool, sessionId, paymentMode) {
  if (!PAYMENT_MODES.includes(paymentMode)) {
    throw new HttpError(400, 'Payment mode must be cash, card, or upi.');
  }
  return withTx(async (client) => {
    const sessRes = await client.query(
      `SELECT id, close_time FROM table_sessions WHERE id = $1 FOR UPDATE`,
      [sessionId]
    );
    if (sessRes.rows.length === 0 || sessRes.rows[0].close_time) {
      throw new HttpError(403, 'Session is closed.');
    }

    const existing = await client.query(`SELECT * FROM bills WHERE session_id = $1`, [sessionId]);
    if (existing.rows.length > 0) {
      const bill = existing.rows[0];
      if (bill.payment_status === 'paid') {
        throw new HttpError(409, 'Bill is already paid.');
      }
      // Allow switching payment mode while pending
      const upd = await client.query(
        `UPDATE bills SET payment_mode = $1 WHERE id = $2 RETURNING *`,
        [paymentMode, bill.id]
      );
      return upd.rows[0];
    }

    const total = await computeSessionTotal(client, sessionId);
    const ins = await client.query(
      `INSERT INTO bills (session_id, total, payment_mode, payment_status)
       VALUES ($1, $2, $3, 'pending')
       RETURNING *`,
      [sessionId, total, paymentMode]
    );
    return ins.rows[0];
  }, pool);
}

export async function payGuestBillUpi(pool, sessionId, paymentProvider = defaultPaymentProvider) {
  return withTx(async (client) => {
    const billRes = await client.query(
      `SELECT * FROM bills WHERE session_id = $1 FOR UPDATE`,
      [sessionId]
    );
    if (billRes.rows.length === 0) {
      throw new HttpError(404, 'Please request the bill first.');
    }
    const bill = billRes.rows[0];
    if (bill.payment_mode !== 'upi') {
      throw new HttpError(400, 'In-app payment is only available for UPI. Cash/card is collected by staff.');
    }
    if (bill.payment_status === 'paid') {
      throw new HttpError(409, 'Bill is already paid.');
    }

    const paymentResult = await paymentProvider.processPayment({
      billId: bill.id,
      sessionId,
      amount: bill.total,
      mode: 'upi',
    });
    if (!paymentResult.success) {
      throw new HttpError(502, 'Simulated payment failed.');
    }

    const updatedBillRes = await client.query(
      `UPDATE bills SET payment_status = 'paid', paid_at = NOW() WHERE id = $1 RETURNING *`,
      [bill.id]
    );
    const updatedBill = updatedBillRes.rows[0];

    await client.query(
      `INSERT INTO payment_records (bill_id, amount, mode, provider, reference, simulated)
       VALUES ($1, $2, 'upi', $3, $4, $5)`,
      [bill.id, bill.total, paymentResult.provider, paymentResult.reference, paymentResult.simulated]
    );

    const ordersRes = await client.query(`SELECT status FROM orders WHERE session_id = $1`, [sessionId]);
    let autoClosed = null;
    if (shouldAutoClose(updatedBill, ordersRes.rows)) {
      autoClosed = await closeSessionInternal(client, sessionId);
    }

    return { bill: updatedBill, payment: paymentResult, autoClosed };
  }, pool);
}

export async function collectCashOrCard(
  pool,
  sessionId,
  mode,
  paymentProvider = defaultPaymentProvider,
  collectedByStaffId = null
) {
  return withTx(async (client) => {
    const billRes = await client.query(
      `SELECT * FROM bills WHERE session_id = $1 FOR UPDATE`,
      [sessionId]
    );
    if (billRes.rows.length === 0) {
      // Create bill on the fly if staff is collecting cash/card directly
      const chosenMode = mode === 'card' ? 'card' : 'cash';
      const total = await computeSessionTotal(client, sessionId);
      const created = await client.query(
        `INSERT INTO bills (session_id, total, payment_mode, payment_status)
         VALUES ($1, $2, $3, 'pending') RETURNING *`,
        [sessionId, total, chosenMode]
      );
      billRes.rows.push(created.rows[0]);
    }
    const bill = billRes.rows[0];
    if (bill.payment_mode === 'upi') {
      throw new HttpError(400, 'UPI bills are paid online by the guest, not collected as cash/card.');
    }
    if (bill.payment_status === 'paid') {
      throw new HttpError(409, 'Bill is already paid.');
    }

    const paymentResult = await paymentProvider.processPayment({
      billId: bill.id,
      sessionId,
      amount: bill.total,
      mode: bill.payment_mode,
    });

    const updatedBillRes = await client.query(
      `UPDATE bills SET payment_status = 'paid', paid_at = NOW() WHERE id = $1 RETURNING *`,
      [bill.id]
    );
    const prRes = await client.query(
      `INSERT INTO payment_records (bill_id, amount, mode, provider, reference, simulated, collected_by_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        bill.id,
        bill.total,
        bill.payment_mode,
        paymentResult.provider,
        paymentResult.reference,
        paymentResult.simulated,
        collectedByStaffId,
      ]
    );

    let collectedByName = null;
    if (collectedByStaffId) {
      const sRes = await client.query(`SELECT name FROM staff WHERE id = $1`, [collectedByStaffId]);
      collectedByName = sRes.rows[0]?.name || null;
    }

    return {
      bill: updatedBillRes.rows[0],
      payment: { ...paymentResult, record: prRes.rows[0], collected_by_name: collectedByName },
    };
  }, pool);
}

export async function createWaiterCall(pool, sessionId) {
  return withTx(async (client) => {
    const sessRes = await client.query(
      `SELECT ts.id, ts.table_id, ts.close_time, rt.label AS table_label
       FROM table_sessions ts
       JOIN restaurant_tables rt ON rt.id = ts.table_id
       WHERE ts.id = $1`,
      [sessionId]
    );
    if (sessRes.rows.length === 0 || sessRes.rows[0].close_time) {
      throw new HttpError(403, 'Session is closed.');
    }

    const existing = await client.query(
      `SELECT * FROM waiter_calls WHERE session_id = $1 AND status = 'open'`,
      [sessionId]
    );
    if (existing.rows.length > 0) {
      throw new HttpError(429, 'A waiter has already been called for your table. Please wait.');
    }

    const res = await client.query(
      `INSERT INTO waiter_calls (session_id, status, escalated)
       VALUES ($1, 'open', FALSE)
       RETURNING *`,
      [sessionId]
    );
    return {
      ...res.rows[0],
      table_id: sessRes.rows[0].table_id,
      table_label: sessRes.rows[0].table_label,
    };
  }, pool);
}

export async function acceptWaiterCall(pool, callId, waiterId) {
  const res = await pool.query(
    `UPDATE waiter_calls wc
     SET status = 'accepted', accepted_by_id = $2, accepted_at = NOW()
     FROM table_sessions ts
     JOIN restaurant_tables rt ON rt.id = ts.table_id
     WHERE wc.id = $1
       AND wc.session_id = ts.id
       AND wc.status = 'open'
     RETURNING wc.*, rt.label AS table_label, ts.table_id`,
    [callId, waiterId]
  );
  if (res.rows.length === 0) {
    const check = await pool.query(`SELECT status FROM waiter_calls WHERE id = $1`, [callId]);
    if (check.rows.length === 0) throw new HttpError(404, 'Waiter call not found.');
    throw new HttpError(409, 'Another waiter has already accepted this call.');
  }
  const staffRes = await pool.query(`SELECT name FROM staff WHERE id = $1`, [waiterId]);
  return { ...res.rows[0], accepted_by_name: staffRes.rows[0]?.name || 'Waiter' };
}

export async function getOpenWaiterCalls(pool) {
  const res = await pool.query(
    `SELECT wc.*, rt.label AS table_label, ts.table_id, s.name AS accepted_by_name
     FROM waiter_calls wc
     JOIN table_sessions ts ON ts.id = wc.session_id
     JOIN restaurant_tables rt ON rt.id = ts.table_id
     LEFT JOIN staff s ON s.id = wc.accepted_by_id
     WHERE wc.status = 'open' AND ts.close_time IS NULL
     ORDER BY wc.created_at ASC`
  );
  return res.rows;
}

export async function getChefQueue(pool, chefId) {
  // Oldest first (aging priority)
  const idsRes = await pool.query(
    `SELECT id FROM orders
     WHERE assigned_chef_id = $1 AND status IN ('queued', 'cooking')
     ORDER BY created_at ASC, id ASC`,
    [chefId]
  );
  const orders = [];
  for (const row of idsRes.rows) {
    const full = await getOrderFull(pool, row.id);
    if (full) orders.push(full);
  }
  return orders;
}

export async function startOrderCooking(pool, orderId, chefId) {
  return withTx(async (client) => {
    // Atomic conditional UPDATE decides the cancel-vs-start race
    const upd = await client.query(
      `UPDATE orders
       SET status = 'cooking', started_at = NOW()
       WHERE id = $1 AND assigned_chef_id = $2 AND status = 'queued'
       RETURNING id`,
      [orderId, chefId]
    );
    if (upd.rows.length === 0) {
      const check = await client.query(`SELECT status, assigned_chef_id FROM orders WHERE id = $1`, [orderId]);
      if (check.rows.length === 0) throw new HttpError(404, 'Order not found.');
      if (check.rows[0].assigned_chef_id !== chefId) {
        throw new HttpError(403, 'This order is assigned to another chef.');
      }
      throw new HttpError(409, 'Order cannot be started (it may have been cancelled or already started).');
    }

    // Lock all items once cooking starts (Rule 7.7)
    await client.query(`UPDATE order_items SET locked = TRUE WHERE order_id = $1`, [orderId]);
    return getOrderFull(client, orderId);
  }, pool);
}

export async function markOrderReady(pool, orderId, chefId) {
  const upd = await pool.query(
    `UPDATE orders
     SET status = 'ready', ready_at = NOW()
     WHERE id = $1 AND assigned_chef_id = $2 AND status = 'cooking'
     RETURNING id`,
    [orderId, chefId]
  );
  if (upd.rows.length === 0) {
    const check = await pool.query(`SELECT status, assigned_chef_id FROM orders WHERE id = $1`, [orderId]);
    if (check.rows.length === 0) throw new HttpError(404, 'Order not found.');
    if (check.rows[0].assigned_chef_id !== chefId) {
      throw new HttpError(403, 'This order is assigned to another chef.');
    }
    throw new HttpError(409, 'Only cooking orders can be marked ready.');
  }
  return getOrderFull(pool, orderId);
}

export async function rejectQueuedOrder(pool, orderId, chefId, reason) {
  return withTx(async (client) => {
    const cleanReason = String(reason || 'Dish unavailable / blocked by kitchen').trim().slice(0, 200);
    const upd = await client.query(
      `UPDATE orders
       SET status = 'rejected', reject_reason = $3
       WHERE id = $1 AND assigned_chef_id = $2 AND status = 'queued'
       RETURNING id`,
      [orderId, chefId, cleanReason]
    );
    if (upd.rows.length === 0) {
      const check = await client.query(`SELECT status, assigned_chef_id FROM orders WHERE id = $1`, [orderId]);
      if (check.rows.length === 0) throw new HttpError(404, 'Order not found.');
      if (check.rows[0].assigned_chef_id !== chefId) {
        throw new HttpError(403, 'This order is assigned to another chef.');
      }
      throw new HttpError(409, 'Only queued orders can be rejected.');
    }

    await returnStockForOrder(client, orderId);
    return getOrderFull(client, orderId);
  }, pool);
}

export async function getReadyOrdersForHelperOrWaiter(pool) {
  const idsRes = await pool.query(
    `SELECT id FROM orders WHERE status = 'ready' ORDER BY ready_at ASC, id ASC`
  );
  const orders = [];
  for (const row of idsRes.rows) {
    const full = await getOrderFull(pool, row.id);
    if (full) orders.push(full);
  }
  return orders;
}

export async function helperHandoffOrder(pool, orderId, helperId) {
  const upd = await pool.query(
    `UPDATE orders
     SET handed_off_at = NOW(), handed_off_by_id = $2
     WHERE id = $1 AND status = 'ready'
     RETURNING id`,
    [orderId, helperId]
  );
  if (upd.rows.length === 0) {
    throw new HttpError(409, 'Only ready orders can be handed to a waiter.');
  }
  return getOrderFull(pool, orderId);
}

// --- Chef -> Helper task requests ---
export async function createHelperRequest(pool, chefId, message) {
  const cleanMsg = String(message || '').trim().slice(0, 200);
  if (!cleanMsg) throw new HttpError(400, 'Please enter what help you need.');
  const res = await pool.query(
    `INSERT INTO helper_requests (requested_by_id, message, status)
     VALUES ($1, $2, 'open')
     RETURNING *`,
    [chefId, cleanMsg]
  );
  const staffRes = await pool.query(`SELECT name FROM staff WHERE id = $1`, [chefId]);
  return {
    ...res.rows[0],
    requested_by_name: staffRes.rows[0]?.name || 'Chef',
    accepted_by_name: null,
  };
}

export async function listHelperRequests(pool) {
  const res = await pool.query(
    `SELECT hr.*, req.name AS requested_by_name, acc.name AS accepted_by_name
     FROM helper_requests hr
     JOIN staff req ON req.id = hr.requested_by_id
     LEFT JOIN staff acc ON acc.id = hr.accepted_by_id
     WHERE hr.status IN ('open', 'accepted')
        OR hr.done_at > NOW() - INTERVAL '1 hour'
     ORDER BY
       CASE hr.status WHEN 'open' THEN 0 WHEN 'accepted' THEN 1 ELSE 2 END,
       hr.created_at DESC
     LIMIT 50`
  );
  return res.rows;
}

export async function acceptHelperRequest(pool, requestId, helperId) {
  const upd = await pool.query(
    `UPDATE helper_requests
     SET status = 'accepted', accepted_by_id = $2, accepted_at = NOW()
     WHERE id = $1 AND status = 'open'
     RETURNING *`,
    [requestId, helperId]
  );
  if (upd.rows.length === 0) {
    const check = await pool.query(`SELECT status FROM helper_requests WHERE id = $1`, [requestId]);
    if (check.rows.length === 0) throw new HttpError(404, 'Help request not found.');
    throw new HttpError(409, 'Another helper has already accepted this request.');
  }
  const sRes = await pool.query(
    `SELECT id, name FROM staff WHERE id = ANY($1::int[])`,
    [[upd.rows[0].requested_by_id, helperId]]
  );
  const byId = new Map(sRes.rows.map((s) => [s.id, s.name]));
  return {
    ...upd.rows[0],
    requested_by_name: byId.get(upd.rows[0].requested_by_id) || 'Chef',
    accepted_by_name: byId.get(helperId) || 'Helper',
  };
}

export async function completeHelperRequest(pool, requestId, helperId) {
  const upd = await pool.query(
    `UPDATE helper_requests
     SET status = 'done', done_at = NOW(), accepted_by_id = COALESCE(accepted_by_id, $2)
     WHERE id = $1 AND status IN ('open', 'accepted')
     RETURNING *`,
    [requestId, helperId]
  );
  if (upd.rows.length === 0) {
    throw new HttpError(409, 'Help request is already done or not found.');
  }
  const sRes = await pool.query(
    `SELECT id, name FROM staff WHERE id = ANY($1::int[])`,
    [[upd.rows[0].requested_by_id, upd.rows[0].accepted_by_id]]
  );
  const byId = new Map(sRes.rows.map((s) => [s.id, s.name]));
  return {
    ...upd.rows[0],
    requested_by_name: byId.get(upd.rows[0].requested_by_id) || 'Chef',
    accepted_by_name: byId.get(upd.rows[0].accepted_by_id) || 'Helper',
  };
}

export async function markOrderServed(pool, orderId) {
  return withTx(async (client) => {
    const upd = await client.query(
      `UPDATE orders
       SET status = 'served', served_at = NOW()
       WHERE id = $1 AND status = 'ready'
       RETURNING id, session_id`,
      [orderId]
    );
    if (upd.rows.length === 0) {
      const check = await client.query(`SELECT status FROM orders WHERE id = $1`, [orderId]);
      if (check.rows.length === 0) throw new HttpError(404, 'Order not found.');
      throw new HttpError(409, 'Only ready orders can be marked delivered.');
    }

    const sessionId = upd.rows[0].session_id;
    const billRes = await client.query(`SELECT * FROM bills WHERE session_id = $1`, [sessionId]);
    const ordersRes = await client.query(`SELECT status FROM orders WHERE session_id = $1`, [sessionId]);

    let autoClosed = null;
    if (shouldAutoClose(billRes.rows[0] || null, ordersRes.rows)) {
      autoClosed = await closeSessionInternal(client, sessionId);
    }

    const order = await getOrderFull(client, orderId);
    return { order, autoClosed };
  }, pool);
}

export async function updateMenuItemStock(pool, menuItemId, { stock_quantity, blocked }) {
  return withTx(async (client) => {
    const curRes = await client.query(`SELECT * FROM menu_items WHERE id = $1 FOR UPDATE`, [menuItemId]);
    if (curRes.rows.length === 0) throw new HttpError(404, 'Menu item not found.');
    const cur = curRes.rows[0];

    const newStock = stock_quantity !== undefined ? Number(stock_quantity) : cur.stock_quantity;
    if (!Number.isInteger(newStock) || newStock < 0) {
      throw new HttpError(400, 'Stock quantity must be a non-negative integer.');
    }
    const newBlocked = blocked !== undefined ? Boolean(blocked) : cur.blocked;

    const upd = await client.query(
      `UPDATE menu_items
       SET stock_quantity = $1, blocked = $2, updated_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [newStock, newBlocked, menuItemId]
    );

    // If newly blocked, find all affected queued orders so chefs get a reject action
    let affectedOrders = [];
    if (newBlocked) {
      const aff = await client.query(
        `SELECT DISTINCT o.id, o.assigned_chef_id, o.session_id
         FROM orders o
         JOIN order_items oi ON oi.order_id = o.id
         WHERE oi.menu_item_id = $1 AND o.status = 'queued'`,
        [menuItemId]
      );
      affectedOrders = aff.rows;
    }

    return { item: upd.rows[0], affectedOrders };
  }, pool);
}

export async function reportEmptyItem(pool, chefId, menuItemId, note = '') {
  const itemCheck = await pool.query(`SELECT id, name FROM menu_items WHERE id = $1`, [menuItemId]);
  if (itemCheck.rows.length === 0) throw new HttpError(404, 'Menu item not found.');

  const res = await pool.query(
    `INSERT INTO empty_items_reports (reported_by_id, menu_item_id, note)
     VALUES ($1, $2, $3)
     RETURNING *`,
    [chefId, menuItemId, String(note || '').trim().slice(0, 200)]
  );
  const staffRes = await pool.query(`SELECT name FROM staff WHERE id = $1`, [chefId]);
  return {
    ...res.rows[0],
    menu_item_name: itemCheck.rows[0].name,
    reported_by_name: staffRes.rows[0]?.name || 'Chef',
  };
}

export async function getEmptyItemReports(pool) {
  const res = await pool.query(
    `SELECT e.*, m.name AS menu_item_name, m.stock_quantity, m.blocked, s.name AS reported_by_name
     FROM empty_items_reports e
     JOIN menu_items m ON m.id = e.menu_item_id
     LEFT JOIN staff s ON s.id = e.reported_by_id
     ORDER BY e.acknowledged ASC, e.reported_at DESC
     LIMIT 100`
  );
  return res.rows;
}

export async function acknowledgeEmptyItemReport(pool, reportId) {
  const res = await pool.query(
    `UPDATE empty_items_reports SET acknowledged = TRUE WHERE id = $1 RETURNING *`,
    [reportId]
  );
  if (res.rows.length === 0) throw new HttpError(404, 'Report not found.');
  return res.rows[0];
}

export async function getTablesOverview(pool) {
  const tablesRes = await pool.query(`SELECT * FROM restaurant_tables ORDER BY id`);
  const sessionsRes = await pool.query(
    `SELECT ts.*, s.name AS waiter_name
     FROM table_sessions ts
     LEFT JOIN staff s ON s.id = ts.seating_waiter_id
     WHERE ts.close_time IS NULL`
  );
  const openByTable = new Map(sessionsRes.rows.map((s) => [s.table_id, s]));

  const sessionIds = sessionsRes.rows.map((s) => s.id);
  const ordersBySession = new Map();
  const billsBySession = new Map();
  const escalatedCallsBySession = new Map();

  if (sessionIds.length > 0) {
    const ordersRes = await pool.query(
      `SELECT id FROM orders WHERE session_id = ANY($1::int[]) ORDER BY created_at ASC`,
      [sessionIds]
    );
    for (const row of ordersRes.rows) {
      const full = await getOrderFull(pool, row.id);
      if (!full) continue;
      if (!ordersBySession.has(full.session_id)) ordersBySession.set(full.session_id, []);
      ordersBySession.get(full.session_id).push(full);
    }

    const billsRes = await pool.query(
      `SELECT * FROM bills WHERE session_id = ANY($1::int[])`,
      [sessionIds]
    );
    for (const b of billsRes.rows) billsBySession.set(b.session_id, b);

    const callsRes = await pool.query(
      `SELECT session_id, escalated, status FROM waiter_calls
       WHERE session_id = ANY($1::int[]) AND status = 'open'`,
      [sessionIds]
    );
    for (const c of callsRes.rows) {
      if (c.escalated) escalatedCallsBySession.set(c.session_id, true);
    }
  }

  return tablesRes.rows.map((t) => {
    const openSession = openByTable.get(t.id) || null;
    const orders = openSession ? ordersBySession.get(openSession.id) || [] : [];
    const bill = openSession ? billsBySession.get(openSession.id) || null : null;
    const dashboardStatus = computeTableDashboardStatus(openSession, orders);
    const closeCheck = openSession ? adminCloseCheck(bill, orders) : { allowed: false, reason: 'No open session.' };
    const runningTotal = orders
      .filter((o) => !['cancelled', 'rejected'].includes(o.status))
      .reduce(
        (sum, o) => sum + o.items.reduce((s, i) => s + Number(i.unit_price) * Number(i.quantity), 0),
        0
      );

    return {
      ...t,
      dashboard_status: dashboardStatus,
      open_session: openSession,
      orders,
      bill,
      running_total: roundMoney(runningTotal),
      has_escalated_call: openSession ? Boolean(escalatedCallsBySession.get(openSession.id)) : false,
      can_admin_close: closeCheck.allowed,
      close_blocked_reason: closeCheck.reason || null,
    };
  });
}

export async function adminCloseSession(pool, sessionId) {
  return withTx(async (client) => {
    const sessRes = await client.query(
      `SELECT id, table_id, close_time FROM table_sessions WHERE id = $1 FOR UPDATE`,
      [sessionId]
    );
    if (sessRes.rows.length === 0) throw new HttpError(404, 'Session not found.');
    if (sessRes.rows[0].close_time) throw new HttpError(409, 'Session is already closed.');

    const billRes = await client.query(`SELECT * FROM bills WHERE session_id = $1`, [sessionId]);
    const ordersRes = await client.query(`SELECT status FROM orders WHERE session_id = $1`, [sessionId]);

    const check = adminCloseCheck(billRes.rows[0] || null, ordersRes.rows);
    if (!check.allowed) {
      throw new HttpError(409, check.reason);
    }

    const closed = await closeSessionInternal(client, sessionId);
    return closed;
  }, pool);
}

export async function getPaymentHistory(pool) {
  const res = await pool.query(
    `SELECT pr.*,
            b.session_id,
            rt.label AS table_label,
            col.name AS collected_by_name,
            col.role AS collected_by_role
     FROM payment_records pr
     JOIN bills b ON b.id = pr.bill_id
     JOIN table_sessions ts ON ts.id = b.session_id
     JOIN restaurant_tables rt ON rt.id = ts.table_id
     LEFT JOIN staff col ON col.id = pr.collected_by_id
     ORDER BY pr.paid_at DESC
     LIMIT 500`
  );
  return res.rows;
}

export async function getOrdersExportRows(pool) {
  const res = await pool.query(
    `SELECT o.id AS order_id,
            rt.label AS table_label,
            o.session_id,
            o.station_group,
            s.name AS chef_name,
            o.status,
            o.time_quote,
            o.created_at,
            o.started_at,
            o.ready_at,
            o.reject_reason,
            b.payment_mode,
            b.payment_status,
            COALESCE(
              string_agg(oi.quantity || 'x ' || mi.name, '; ' ORDER BY oi.id),
              ''
            ) AS items_summary,
            COALESCE(SUM(oi.unit_price * oi.quantity), 0)::numeric(10,2) AS order_total
     FROM orders o
     JOIN table_sessions ts ON ts.id = o.session_id
     JOIN restaurant_tables rt ON rt.id = ts.table_id
     JOIN staff s ON s.id = o.assigned_chef_id
     LEFT JOIN bills b ON b.session_id = o.session_id
     LEFT JOIN order_items oi ON oi.order_id = o.id
     LEFT JOIN menu_items mi ON mi.id = oi.menu_item_id
     GROUP BY o.id, rt.label, s.name, b.payment_mode, b.payment_status
     ORDER BY o.created_at DESC`
  );

  return res.rows.map((r) => {
    let actualMinutes = '';
    if (r.created_at && r.ready_at) {
      actualMinutes = ((new Date(r.ready_at).getTime() - new Date(r.created_at).getTime()) / 60000).toFixed(1);
    }
    return {
      ...r,
      actual_minutes: actualMinutes,
      created_at: r.created_at ? new Date(r.created_at).toISOString() : '',
      started_at: r.started_at ? new Date(r.started_at).toISOString() : '',
      ready_at: r.ready_at ? new Date(r.ready_at).toISOString() : '',
      payment_mode: r.payment_mode || '',
      payment_status: r.payment_status || '',
      reject_reason: r.reject_reason || '',
    };
  });
}

// --- Admin Setup CRUD ---

export async function listStaff(pool, { includeStations = false } = {}) {
  const res = await pool.query(
    `SELECT id, name, role, on_duty, created_at FROM staff ORDER BY role, id`
  );
  if (!includeStations) return res.rows;
  const assigns = await pool.query(`SELECT chef_id, station FROM station_assignments ORDER BY station`);
  const byChef = new Map();
  for (const a of assigns.rows) {
    if (!byChef.has(a.chef_id)) byChef.set(a.chef_id, []);
    byChef.get(a.chef_id).push(a.station);
  }
  return res.rows.map((s) => ({
    ...s,
    stations: byChef.get(s.id) || [],
  }));
}

export async function createStaff(pool, { name, role, pin, on_duty = true }) {
  if (!name || !String(name).trim()) throw new HttpError(400, 'Staff name is required.');
  if (!ALLOWED_STAFF_ROLES.includes(role)) {
    throw new HttpError(400, `Role must be one of: ${ALLOWED_STAFF_ROLES.join(', ')}`);
  }
  const pinCheck = checkNewPin(pin);
  if (!pinCheck.valid) throw new HttpError(400, pinCheck.reason);

  const pinHash = await hashPin(pin);
  try {
    const res = await pool.query(
      `INSERT INTO staff (name, role, on_duty, pin_hash)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, role, on_duty, created_at`,
      [String(name).trim(), role, Boolean(on_duty), pinHash]
    );
    return res.rows[0];
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, 'A staff member with that name already exists.');
    throw err;
  }
}

export async function updateStaff(pool, staffId, { name, on_duty, pin }) {
  const curRes = await pool.query(`SELECT * FROM staff WHERE id = $1`, [staffId]);
  if (curRes.rows.length === 0) throw new HttpError(404, 'Staff member not found.');
  const cur = curRes.rows[0];

  const newName = name !== undefined ? String(name).trim() : cur.name;
  const newOnDuty = on_duty !== undefined ? Boolean(on_duty) : cur.on_duty;
  let newPinHash = cur.pin_hash;
  if (pin !== undefined && pin !== '') {
    const pinCheck = checkNewPin(pin);
    if (!pinCheck.valid) throw new HttpError(400, pinCheck.reason);
    newPinHash = await hashPin(pin);
  }

  const res = await pool.query(
    `UPDATE staff SET name = $1, on_duty = $2, pin_hash = $3 WHERE id = $4
     RETURNING id, name, role, on_duty, created_at`,
    [newName, newOnDuty, newPinHash, staffId]
  );
  return res.rows[0];
}

export async function deleteStaff(pool, staffId, requestingAdminId) {
  if (staffId === requestingAdminId) {
    throw new HttpError(409, 'You cannot remove your own admin account.');
  }
  const curRes = await pool.query(`SELECT id, name, role FROM staff WHERE id = $1`, [staffId]);
  if (curRes.rows.length === 0) throw new HttpError(404, 'Staff member not found.');

  const activeOrders = await pool.query(
    `SELECT COUNT(*)::int AS cnt FROM orders
     WHERE assigned_chef_id = $1 AND status IN ('queued', 'cooking', 'ready')`,
    [staffId]
  );
  if (activeOrders.rows[0].cnt > 0) {
    throw new HttpError(409, 'Cannot remove this chef while they have active orders in the queue.');
  }

  try {
    await pool.query(`DELETE FROM staff WHERE id = $1`, [staffId]);
    return { removed: curRes.rows[0] };
  } catch (err) {
    if (err.code === '23503') {
      throw new HttpError(409, 'Cannot remove staff with past order history. Toggle them Off Duty instead.');
    }
    throw err;
  }
}

export async function createTable(pool, label, publicUrl = config.publicUrl) {
  const cleanLabel = String(label || '').trim().toUpperCase();
  if (!cleanLabel) throw new HttpError(400, 'Table label is required.');
  const qrLink = `${publicUrl.replace(/\/$/, '')}/t/${cleanLabel}`;
  try {
    const res = await pool.query(
      `INSERT INTO restaurant_tables (label, qr_link, status)
       VALUES ($1, $2, 'free')
       RETURNING *`,
      [cleanLabel, qrLink]
    );
    return res.rows[0];
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, `Table ${cleanLabel} already exists.`);
    throw err;
  }
}

export async function deleteTable(pool, tableId) {
  const curRes = await pool.query(`SELECT id, label FROM restaurant_tables WHERE id = $1`, [tableId]);
  if (curRes.rows.length === 0) throw new HttpError(404, 'Table not found.');

  const openRes = await pool.query(
    `SELECT id FROM table_sessions WHERE table_id = $1 AND close_time IS NULL`,
    [tableId]
  );
  if (openRes.rows.length > 0) {
    throw new HttpError(409, 'Cannot remove a table with an open session. Close the table first.');
  }

  try {
    await pool.query(`DELETE FROM restaurant_tables WHERE id = $1`, [tableId]);
    return { removed: curRes.rows[0] };
  } catch (err) {
    if (err.code === '23503') {
      throw new HttpError(409, 'Cannot remove a table that has past session history.');
    }
    throw err;
  }
}

export async function listStations(pool) {
  const stRes = await pool.query(`SELECT * FROM stations ORDER BY name`);
  const aRes = await pool.query(
    `SELECT sa.chef_id, sa.station, s.name AS chef_name, s.on_duty
     FROM station_assignments sa
     JOIN staff s ON s.id = sa.chef_id
     ORDER BY sa.station, sa.chef_id`
  );
  return { stations: stRes.rows, assignments: aRes.rows };
}

export async function createStation(pool, name, label) {
  const cleanName = normalizeStation(name);
  const cleanLabel = String(label || cleanName).trim();
  const res = await pool.query(
    `INSERT INTO stations (name, label) VALUES ($1, $2)
     ON CONFLICT (name) DO UPDATE SET label = EXCLUDED.label
     RETURNING *`,
    [cleanName, cleanLabel]
  );
  return res.rows[0];
}

export async function setChefStations(pool, chefId, stations) {
  if (!Array.isArray(stations)) throw new HttpError(400, 'stations must be an array.');
  return withTx(async (client) => {
    const chefRes = await client.query(`SELECT id, role FROM staff WHERE id = $1`, [chefId]);
    if (chefRes.rows.length === 0 || chefRes.rows[0].role !== 'chef') {
      throw new HttpError(404, 'Chef not found.');
    }
    await client.query(`DELETE FROM station_assignments WHERE chef_id = $1`, [chefId]);
    for (const raw of stations) {
      const st = normalizeStation(raw);
      await client.query(
        `INSERT INTO stations (name, label) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING`,
        [st, st.charAt(0).toUpperCase() + st.slice(1)]
      );
      await client.query(
        `INSERT INTO station_assignments (chef_id, station) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [chefId, st]
      );
    }
    return { chef_id: chefId, stations: stations.map(normalizeStation) };
  }, pool);
}

export async function createMenuItem(pool, payload) {
  const name = String(payload.name || '').trim();
  if (!name) throw new HttpError(400, 'Dish name is required.');
  const price = Number(payload.price);
  if (Number.isNaN(price) || price < 0) throw new HttpError(400, 'Valid price is required.');
  const station = normalizeStation(payload.station);
  const stock = Math.max(0, Number.isInteger(Number(payload.stock_quantity)) ? Number(payload.stock_quantity) : 0);

  return withTx(async (client) => {
    await client.query(
      `INSERT INTO stations (name, label) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING`,
      [station, station.charAt(0).toUpperCase() + station.slice(1)]
    );
    try {
      const res = await client.query(
        `INSERT INTO menu_items (name, description, price, category, station, stock_quantity, blocked)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          name,
          String(payload.description || '').trim(),
          roundMoney(price),
          String(payload.category || 'mains').trim().toLowerCase(),
          station,
          stock,
          Boolean(payload.blocked),
        ]
      );
      return res.rows[0];
    } catch (err) {
      if (err.code === '23505') throw new HttpError(409, 'A menu item with that name already exists.');
      throw err;
    }
  }, pool);
}

export async function updateMenuItem(pool, itemId, payload) {
  return withTx(async (client) => {
    const curRes = await client.query(`SELECT * FROM menu_items WHERE id = $1 FOR UPDATE`, [itemId]);
    if (curRes.rows.length === 0) throw new HttpError(404, 'Menu item not found.');
    const cur = curRes.rows[0];

    const station = payload.station !== undefined ? normalizeStation(payload.station) : cur.station;
    if (payload.station !== undefined) {
      await client.query(
        `INSERT INTO stations (name, label) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING`,
        [station, station.charAt(0).toUpperCase() + station.slice(1)]
      );
    }

    const price = payload.price !== undefined ? roundMoney(Number(payload.price)) : cur.price;
    const stock = payload.stock_quantity !== undefined ? Math.max(0, Number(payload.stock_quantity)) : cur.stock_quantity;
    const blocked = payload.blocked !== undefined ? Boolean(payload.blocked) : cur.blocked;

    const upd = await client.query(
      `UPDATE menu_items
       SET name = $1, description = $2, price = $3, category = $4, station = $5,
           stock_quantity = $6, blocked = $7, updated_at = NOW()
       WHERE id = $8
       RETURNING *`,
      [
        payload.name !== undefined ? String(payload.name).trim() : cur.name,
        payload.description !== undefined ? String(payload.description).trim() : cur.description,
        price,
        payload.category !== undefined ? String(payload.category).trim().toLowerCase() : cur.category,
        station,
        stock,
        blocked,
        itemId,
      ]
    );
    const updatedItem = upd.rows[0];
    let affectedOrders = [];
    if (blocked && !cur.blocked) {
      const aff = await client.query(
        `SELECT DISTINCT o.id, o.assigned_chef_id, o.session_id
         FROM orders o
         JOIN order_items oi ON oi.order_id = o.id
         WHERE oi.menu_item_id = $1 AND o.status = 'queued'`,
        [itemId]
      );
      affectedOrders = aff.rows;
    }
    return { item: updatedItem, affectedOrders };
  }, pool);
}
