import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import { config } from './config.js';
import { pool as defaultPool } from './db.js';
import { defaultPaymentProvider } from './payment.js';
import {
  verifyPin,
  signStaffToken,
  signGuestToken,
  verifyToken,
  requireStaff,
  requireRole,
  requireGuest,
  checkNewPin,
  hashPin,
} from './auth.js';
import { CodeThrottle } from './throttle.js';
import { WaiterCallEscalator } from './waiterCalls.js';
import { rebalanceQueuedOrders } from './rebalancer.js';
import { buildOrdersCsv, buildOrdersXlsxBuffer } from './export.js';
import * as svc from './service.js';

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function createApp(options = {}) {
  const pool = options.pool || defaultPool;
  const paymentProvider = options.paymentProvider || defaultPaymentProvider;
  const callEscalationSeconds = options.callEscalationSeconds ?? config.callEscalationSeconds;
  const rebalanceAfterMinutes = options.rebalanceAfterMinutes ?? config.rebalanceAfterMinutes;
  const throttle = options.throttle || new CodeThrottle();
  const staffLoginThrottle =
    options.staffLoginThrottle ||
    new CodeThrottle(config.staffLoginMaxAttempts, config.staffLoginWindowMinutes * 60 * 1000);

  const app = express();
  // Trust reverse proxy headers so req.ip is accurate for per-IP throttling behind Cloudflare / Nginx
  app.set('trust proxy', config.trustProxy);

  const allowedOrigins = new Set(
    [
      config.publicUrl,
      ...config.corsOrigins,
      ...(config.isProd
        ? []
        : [
            'http://localhost:5173',
            'http://127.0.0.1:5173',
            'http://localhost:4173',
            'http://127.0.0.1:4173',
          ]),
    ]
      .filter(Boolean)
      .map((u) => u.replace(/\/$/, ''))
  );

  const corsOriginCheck = (origin, callback) => {
    // Allow non-browser requests (curl, server-to-server, same-origin proxy) with no Origin header
    if (!origin) return callback(null, true);
    const normalized = origin.replace(/\/$/, '');
    if (allowedOrigins.has(normalized)) return callback(null, true);
    return callback(null, false);
  };

  app.use(cors({ origin: corsOriginCheck, credentials: true }));
  app.use(express.json({ limit: '1mb' }));

  const server = http.createServer(app);
  const io = new Server(server, {
    cors: { origin: corsOriginCheck, credentials: true },
  });

  // Socket.IO handshake authentication & room assignment
  io.on('connection', (socket) => {
    // Public room for live menu availability updates (sold-out / blocked dishes)
    socket.join('menu');

    const token = socket.handshake.auth?.token;
    const payload = verifyToken(token);
    if (payload?.typ === 'staff') {
      socket.data.staff = { id: Number(payload.sub), role: payload.role, name: payload.name };
      socket.join(payload.role);
      if (payload.role === 'chef') {
        socket.join(`chef:${payload.sub}`);
      }
    } else if (payload?.typ === 'guest') {
      socket.data.guest = { sessionId: Number(payload.sid), tableId: Number(payload.tid) };
      socket.join(`session:${payload.sid}`);
    }

    socket.on('disconnect', () => {});
  });

  const emitMenuUpdated = () => {
    io.to('menu').to('admin').to('chef').to('waiter').emit('menu:updated', { at: Date.now() });
  };

  const emitTablesUpdated = () => {
    io.to('admin').to('waiter').emit('table:updated', { at: Date.now() });
    io.to('menu').emit('table:status_changed', { at: Date.now() });
  };

  const escalator = new WaiterCallEscalator({
    pool,
    escalateAfterSeconds: callEscalationSeconds,
    onEscalate: (callRow) => {
      // Re-alert all waiters and flag admin (Rule 7.11)
      io.to('waiter').to('admin').emit('call:escalated', callRow);
      io.to(`session:${callRow.session_id}`).emit('call:updated', callRow);
      emitTablesUpdated();
    },
  });

  // --- Health ---
  app.get('/api/health', asyncHandler(async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', env: config.nodeEnv });
  }));

  // --- Public Menu & Table Info ---
  app.get('/api/menu', asyncHandler(async (req, res) => {
    const includeAll = req.query.all === '1' || req.query.all === 'true';
    if (includeAll) {
      // Only authenticated staff may inspect blocked/out-of-stock dishes
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
      const payload = verifyToken(token);
      if (!payload || payload.typ !== 'staff') {
        return res.status(401).json({ error: 'Staff authentication required to view unavailable items.' });
      }
    }
    const items = await svc.getMenu(pool, { includeUnavailable: includeAll });
    res.json({ items });
  }));

  app.get('/api/tables/:label', asyncHandler(async (req, res) => {
    const table = await svc.getTableByLabel(pool, req.params.label);
    res.json({ table });
  }));

  // --- Staff Directory (authenticated Admin only so login screen never leaks staff list) & Auth ---
  app.get('/api/staff', requireStaff, requireRole('admin'), asyncHandler(async (_req, res) => {
    const staff = await svc.listStaff(pool, { includeStations: true });
    res.json({ staff });
  }));

  app.post('/api/auth/login', asyncHandler(async (req, res) => {
    const { name, pin } = req.body || {};
    if (!name || !pin) {
      return res.status(400).json({ error: 'Name and PIN are required.' });
    }
    const nameKey = String(name).trim().toLowerCase();
    const ipKey = req.ip || req.socket?.remoteAddress || 'unknown';

    const lock = staffLoginThrottle.isBlocked(nameKey, ipKey);
    if (lock.blocked) {
      return res.status(429).json({
        error: `Too many failed login attempts. Account locked for ${lock.retryAfterSeconds}s.`,
        retryAfterSeconds: lock.retryAfterSeconds,
      });
    }

    const result = await pool.query(
      `SELECT id, name, role, on_duty, pin_hash FROM staff WHERE LOWER(name) = LOWER($1)`,
      [String(name).trim()]
    );
    if (result.rows.length === 0) {
      staffLoginThrottle.recordFailure(nameKey, ipKey);
      return res.status(401).json({ error: 'Invalid credentials.' });
    }
    const user = result.rows[0];
    const ok = await verifyPin(pin, user.pin_hash);
    if (!ok) {
      staffLoginThrottle.recordFailure(nameKey, ipKey);
      return res.status(401).json({ error: 'Invalid credentials.' });
    }
    staffLoginThrottle.clear(nameKey);
    const token = signStaffToken(user);
    res.json({
      token,
      staff: { id: user.id, name: user.name, role: user.role, on_duty: user.on_duty },
    });
  }));

  app.post('/api/auth/change-pin', requireStaff, asyncHandler(async (req, res) => {
    const { currentPin, newPin } = req.body || {};
    const check = checkNewPin(newPin);
    if (!check.valid) return res.status(400).json({ error: check.reason });

    const uRes = await pool.query(`SELECT pin_hash FROM staff WHERE id = $1`, [req.staff.id]);
    if (uRes.rows.length === 0) return res.status(404).json({ error: 'User not found.' });
    const ok = await verifyPin(currentPin, uRes.rows[0].pin_hash);
    if (!ok) return res.status(401).json({ error: 'Current PIN is incorrect.' });

    const newHash = await hashPin(newPin);
    await pool.query(`UPDATE staff SET pin_hash = $1 WHERE id = $2`, [newHash, req.staff.id]);
    res.json({ ok: true });
  }));

  app.get('/api/auth/me', requireStaff, asyncHandler(async (req, res) => {
    const r = await pool.query(`SELECT id, name, role, on_duty FROM staff WHERE id = $1`, [req.staff.id]);
    if (r.rows.length === 0) return res.status(404).json({ error: 'User not found.' });
    res.json({ staff: r.rows[0] });
  }));

  // --- Guest Routes ---
  app.post('/api/guest/join', asyncHandler(async (req, res) => {
    const { tableLabel, code } = req.body || {};
    const labelKey = String(tableLabel || '').trim().toUpperCase();
    const ipKey = req.ip || req.socket?.remoteAddress || 'unknown';

    if (!labelKey || !code) {
      return res.status(400).json({ error: 'Table label and table code are required.' });
    }

    const blocked = throttle.isBlocked(labelKey, ipKey);
    if (blocked.blocked) {
      return res.status(429).json({
        error: `Too many wrong code attempts. Please wait ${blocked.retryAfterSeconds}s and try again.`,
        retryAfterSeconds: blocked.retryAfterSeconds,
      });
    }

    try {
      const session = await svc.joinTableSession(pool, labelKey, code);
      throttle.clear(labelKey);
      const token = signGuestToken(session);
      res.json({
        token,
        session: {
          id: session.id,
          table_id: session.table_id,
          table_label: session.table_label,
          start_time: session.start_time,
        },
      });
    } catch (err) {
      if (err.status === 403) {
        throttle.recordFailure(labelKey, ipKey);
      }
      throw err;
    }
  }));

  app.get('/api/guest/state', requireGuest, asyncHandler(async (req, res) => {
    const state = await svc.getGuestState(pool, req.guest.sessionId);
    res.json(state);
  }));

  app.post('/api/guest/orders', requireGuest, asyncHandler(async (req, res) => {
    const { items } = req.body || {};
    const { orders, fallbackSplit, notice } = await svc.placeGuestOrders(pool, req.guest.sessionId, items);

    // Emit each new order ONLY to its one assigned chef room (Rule 7.2)
    for (const order of orders) {
      io.to(`chef:${order.assigned_chef_id}`).emit('order:new', order);
    }
    io.to(`session:${req.guest.sessionId}`).emit('order:updated', { sessionId: req.guest.sessionId });
    emitTablesUpdated();
    emitMenuUpdated();

    res.status(201).json({ orders, fallbackSplit, notice });
  }));

  app.patch('/api/guest/orders/:oid/items/:iid', requireGuest, asyncHandler(async (req, res) => {
    const order = await svc.editGuestOrderItem(
      pool,
      req.guest.sessionId,
      Number(req.params.oid),
      Number(req.params.iid),
      req.body || {}
    );
    io.to(`chef:${order.assigned_chef_id}`).emit('order:updated', order);
    io.to(`session:${req.guest.sessionId}`).emit('order:updated', order);
    emitMenuUpdated();
    emitTablesUpdated();
    res.json({ order });
  }));

  app.post('/api/guest/orders/:oid/cancel', requireGuest, asyncHandler(async (req, res) => {
    const order = await svc.cancelGuestOrder(pool, req.guest.sessionId, Number(req.params.oid));
    io.to(`chef:${order.assigned_chef_id}`).emit('order:updated', order);
    io.to(`session:${req.guest.sessionId}`).emit('order:updated', order);
    emitMenuUpdated();
    emitTablesUpdated();
    res.json({ order });
  }));

  app.post('/api/guest/call', requireGuest, asyncHandler(async (req, res) => {
    const call = await svc.createWaiterCall(pool, req.guest.sessionId);
    escalator.scheduleCall(call.id, call.created_at);
    // Notify ALL on-duty waiters (and admin)
    io.to('waiter').to('admin').emit('call:open', call);
    io.to(`session:${req.guest.sessionId}`).emit('call:updated', call);
    emitTablesUpdated();
    res.status(201).json({ call });
  }));

  app.post('/api/guest/bill', requireGuest, asyncHandler(async (req, res) => {
    const mode = req.body?.payment_mode || req.body?.paymentMode;
    const bill = await svc.requestGuestBill(pool, req.guest.sessionId, mode);
    io.to(`session:${req.guest.sessionId}`).emit('bill:updated', bill);
    emitTablesUpdated();
    res.status(201).json({ bill });
  }));

  app.post('/api/guest/bill/pay', requireGuest, asyncHandler(async (req, res) => {
    const result = await svc.payGuestBillUpi(pool, req.guest.sessionId, paymentProvider);
    io.to(`session:${req.guest.sessionId}`).emit('bill:updated', result.bill);
    if (result.autoClosed) {
      io.to(`session:${req.guest.sessionId}`).emit('session:closed', result.autoClosed);
    }
    emitTablesUpdated();
    res.json(result);
  }));

  // --- Chef Routes ---
  app.get('/api/chef/queue', requireStaff, requireRole('chef'), asyncHandler(async (req, res) => {
    const orders = await svc.getChefQueue(pool, req.staff.id);
    res.json({ orders });
  }));

  app.post('/api/chef/orders/:id/start', requireStaff, requireRole('chef'), asyncHandler(async (req, res) => {
    const order = await svc.startOrderCooking(pool, Number(req.params.id), req.staff.id);
    io.to(`chef:${order.assigned_chef_id}`).emit('order:updated', order);
    io.to(`session:${order.session_id}`).emit('order:updated', order);
    emitTablesUpdated();
    res.json({ order });
  }));

  app.post('/api/chef/orders/:id/ready', requireStaff, requireRole('chef'), asyncHandler(async (req, res) => {
    const order = await svc.markOrderReady(pool, Number(req.params.id), req.staff.id);
    io.to(`chef:${order.assigned_chef_id}`).emit('order:updated', order);
    io.to(`session:${order.session_id}`).emit('order:updated', order);
    io.to('waiter').to('helper').to('admin').emit('order:ready', order);
    emitTablesUpdated();
    res.json({ order });
  }));

  app.post('/api/chef/orders/:id/reject', requireStaff, requireRole('chef'), asyncHandler(async (req, res) => {
    const order = await svc.rejectQueuedOrder(
      pool,
      Number(req.params.id),
      req.staff.id,
      req.body?.reason
    );
    io.to(`chef:${order.assigned_chef_id}`).emit('order:updated', order);
    io.to(`session:${order.session_id}`).emit('order:rejected', order);
    emitMenuUpdated();
    emitTablesUpdated();
    res.json({ order });
  }));

  app.patch('/api/chef/menu/:id/stock', requireStaff, requireRole('chef', 'admin'), asyncHandler(async (req, res) => {
    const { item, affectedOrders } = await svc.updateMenuItemStock(pool, Number(req.params.id), req.body || {});
    emitMenuUpdated();
    io.to('admin').emit('stock:updated', item);
    for (const ord of affectedOrders) {
      io.to(`chef:${ord.assigned_chef_id}`).emit('order:blocked_item', {
        orderId: ord.id,
        menuItemId: item.id,
        menuItemName: item.name,
      });
    }
    res.json({ item, affectedOrders });
  }));

  app.post('/api/chef/empty-items', requireStaff, requireRole('chef', 'admin'), asyncHandler(async (req, res) => {
    const report = await svc.reportEmptyItem(
      pool,
      req.staff.id,
      Number(req.body?.menu_item_id),
      req.body?.note
    );
    io.to('admin').emit('empty_item:reported', report);
    res.status(201).json({ report });
  }));

  // --- Chef -> Helper Task Requests ---
  app.post('/api/chef/helper-requests', requireStaff, requireRole('chef', 'admin'), asyncHandler(async (req, res) => {
    const request = await svc.createHelperRequest(pool, req.staff.id, req.body?.message);
    io.to('helper').to('chef').to('admin').emit('helper_request:open', request);
    res.status(201).json({ request });
  }));

  app.get('/api/helper/requests', requireStaff, requireRole('helper', 'chef', 'admin'), asyncHandler(async (_req, res) => {
    const requests = await svc.listHelperRequests(pool);
    res.json({ requests });
  }));

  app.post('/api/helper/requests/:id/accept', requireStaff, requireRole('helper'), asyncHandler(async (req, res) => {
    const request = await svc.acceptHelperRequest(pool, Number(req.params.id), req.staff.id);
    io.to('helper').to('chef').to('admin').emit('helper_request:updated', request);
    res.json({ request });
  }));

  app.post('/api/helper/requests/:id/done', requireStaff, requireRole('helper'), asyncHandler(async (req, res) => {
    const request = await svc.completeHelperRequest(pool, Number(req.params.id), req.staff.id);
    io.to('helper').to('chef').to('admin').emit('helper_request:updated', request);
    res.json({ request });
  }));

  // --- Staff Void Order (queued only, fake-order protection) ---
  app.post('/api/staff/orders/:id/void', requireStaff, requireRole('waiter', 'admin'), asyncHandler(async (req, res) => {
    const order = await svc.voidQueuedOrderByStaff(
      pool,
      Number(req.params.id),
      req.staff.name,
      req.body?.reason
    );
    io.to(`chef:${order.assigned_chef_id}`).emit('order:updated', order);
    io.to(`session:${order.session_id}`).emit('order:rejected', order);
    emitMenuUpdated();
    emitTablesUpdated();
    res.json({ order });
  }));

  // --- Helper Routes (minimal scope: ready tickets -> handed to waiter) ---
  app.get('/api/helper/ready', requireStaff, requireRole('helper', 'waiter', 'admin'), asyncHandler(async (_req, res) => {
    const orders = await svc.getReadyOrdersForHelperOrWaiter(pool);
    res.json({ orders });
  }));

  app.post('/api/helper/orders/:id/handoff', requireStaff, requireRole('helper'), asyncHandler(async (req, res) => {
    const order = await svc.helperHandoffOrder(pool, Number(req.params.id), req.staff.id);
    io.to('helper').to('waiter').to('admin').emit('order:handed_off', order);
    io.to(`session:${order.session_id}`).emit('order:updated', order);
    res.json({ order });
  }));

  // --- Waiter Routes ---
  app.get('/api/tables', requireStaff, requireRole('waiter', 'admin'), asyncHandler(async (_req, res) => {
    const tables = await svc.getTablesOverview(pool);
    res.json({ tables });
  }));

  app.post('/api/waiter/tables/:id/seat', requireStaff, requireRole('waiter', 'admin'), asyncHandler(async (req, res) => {
    const session = await svc.seatTable(pool, Number(req.params.id), req.staff.id);
    emitTablesUpdated();
    res.status(201).json({ session });
  }));

  app.get('/api/waiter/calls', requireStaff, requireRole('waiter', 'admin'), asyncHandler(async (_req, res) => {
    const calls = await svc.getOpenWaiterCalls(pool);
    res.json({ calls });
  }));

  app.post('/api/waiter/calls/:id/accept', requireStaff, requireRole('waiter', 'admin'), asyncHandler(async (req, res) => {
    const call = await svc.acceptWaiterCall(pool, Number(req.params.id), req.staff.id);
    escalator.cancelCall(call.id);
    io.to('waiter').to('admin').emit('call:accepted', call);
    io.to(`session:${call.session_id}`).emit('call:updated', call);
    emitTablesUpdated();
    res.json({ call });
  }));

  app.post('/api/waiter/orders/:id/served', requireStaff, requireRole('waiter', 'admin'), asyncHandler(async (req, res) => {
    const { order, autoClosed } = await svc.markOrderServed(pool, Number(req.params.id));
    io.to('waiter').to('helper').to('admin').emit('order:updated', order);
    io.to(`session:${order.session_id}`).emit('order:updated', order);
    if (autoClosed) {
      io.to(`session:${order.session_id}`).emit('session:closed', autoClosed);
    }
    emitTablesUpdated();
    res.json({ order, autoClosed });
  }));

  app.post('/api/waiter/sessions/:id/collect', requireStaff, requireRole('waiter', 'admin'), asyncHandler(async (req, res) => {
    const result = await svc.collectCashOrCard(
      pool,
      Number(req.params.id),
      req.body?.mode,
      paymentProvider,
      req.staff.id
    );
    io.to(`session:${req.params.id}`).emit('bill:updated', result.bill);
    emitTablesUpdated();
    res.json(result);
  }));

  // --- Admin Routes ---
  app.post('/api/admin/sessions/:id/close', requireStaff, requireRole('admin'), asyncHandler(async (req, res) => {
    const closed = await svc.adminCloseSession(pool, Number(req.params.id));
    io.to(`session:${closed.sessionId}`).emit('session:closed', closed);
    emitTablesUpdated();
    res.json({ closed });
  }));

  app.get('/api/admin/payments', requireStaff, requireRole('admin'), asyncHandler(async (_req, res) => {
    const payments = await svc.getPaymentHistory(pool);
    res.json({ payments });
  }));

  app.get('/api/admin/alerts', requireStaff, requireRole('admin'), asyncHandler(async (_req, res) => {
    const [emptyItems, calls] = await Promise.all([
      svc.getEmptyItemReports(pool),
      svc.getOpenWaiterCalls(pool),
    ]);
    const escalatedCalls = calls.filter((c) => c.escalated);
    res.json({ empty_items: emptyItems, escalated_calls: escalatedCalls, open_calls: calls });
  }));

  app.post('/api/admin/alerts/empty-items/:id/ack', requireStaff, requireRole('admin'), asyncHandler(async (req, res) => {
    const report = await svc.acknowledgeEmptyItemReport(pool, Number(req.params.id));
    res.json({ report });
  }));

  app.get('/api/admin/export', requireStaff, requireRole('admin'), asyncHandler(async (req, res) => {
    const format = String(req.query.format || 'xlsx').toLowerCase();
    const rows = await svc.getOrdersExportRows(pool);
    const stamp = new Date().toISOString().slice(0, 10);

    if (format === 'csv') {
      const csv = buildOrdersCsv(rows);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="orders-${stamp}.csv"`);
      return res.send(csv);
    }

    const buffer = await buildOrdersXlsxBuffer(rows);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="orders-${stamp}.xlsx"`);
    return res.send(Buffer.from(buffer));
  }));

  // Admin Setup CRUD
  app.post('/api/admin/tables', requireStaff, requireRole('admin'), asyncHandler(async (req, res) => {
    const table = await svc.createTable(pool, req.body?.label, config.publicUrl);
    emitTablesUpdated();
    res.status(201).json({ table });
  }));

  app.delete('/api/admin/tables/:id', requireStaff, requireRole('admin'), asyncHandler(async (req, res) => {
    const result = await svc.deleteTable(pool, Number(req.params.id));
    emitTablesUpdated();
    res.json(result);
  }));

  app.post('/api/admin/staff', requireStaff, requireRole('admin'), asyncHandler(async (req, res) => {
    const staff = await svc.createStaff(pool, req.body || {});
    res.status(201).json({ staff });
  }));

  app.patch('/api/admin/staff/:id', requireStaff, requireRole('admin'), asyncHandler(async (req, res) => {
    const staff = await svc.updateStaff(pool, Number(req.params.id), req.body || {});
    res.json({ staff });
  }));

  app.delete('/api/admin/staff/:id', requireStaff, requireRole('admin'), asyncHandler(async (req, res) => {
    const result = await svc.deleteStaff(pool, Number(req.params.id), req.staff.id);
    emitMenuUpdated();
    res.json(result);
  }));

  app.get('/api/admin/stations', requireStaff, requireRole('admin'), asyncHandler(async (_req, res) => {
    const data = await svc.listStations(pool);
    res.json(data);
  }));

  app.post('/api/admin/stations', requireStaff, requireRole('admin'), asyncHandler(async (req, res) => {
    const station = await svc.createStation(pool, req.body?.name, req.body?.label);
    res.status(201).json({ station });
  }));

  app.put('/api/admin/chefs/:id/stations', requireStaff, requireRole('admin'), asyncHandler(async (req, res) => {
    const result = await svc.setChefStations(pool, Number(req.params.id), req.body?.stations);
    emitMenuUpdated();
    res.json(result);
  }));

  app.post('/api/admin/menu', requireStaff, requireRole('admin'), asyncHandler(async (req, res) => {
    const item = await svc.createMenuItem(pool, req.body || {});
    emitMenuUpdated();
    res.status(201).json({ item });
  }));

  app.patch('/api/admin/menu/:id', requireStaff, requireRole('admin'), asyncHandler(async (req, res) => {
    const { item, affectedOrders } = await svc.updateMenuItem(pool, Number(req.params.id), req.body || {});
    emitMenuUpdated();
    io.to('admin').emit('stock:updated', item);
    for (const ord of affectedOrders) {
      io.to(`chef:${ord.assigned_chef_id}`).emit('order:blocked_item', {
        orderId: ord.id,
        menuItemId: item.id,
        menuItemName: item.name,
      });
    }
    res.json({ item, affectedOrders });
  }));

  // Trigger manual rebalance (also used by scheduler & tests)
  app.post('/api/admin/rebalance', requireStaff, requireRole('admin'), asyncHandler(async (_req, res) => {
    const moved = await rebalanceQueuedOrders(pool, rebalanceAfterMinutes, (evt) => {
      io.to(`chef:${evt.fromChefId}`).emit('order:rebalanced_out', evt);
      io.to(`chef:${evt.toChefId}`).emit('order:rebalanced_in', evt);
      io.to('admin').emit('order:updated', evt);
    });
    res.json({ moved });
  }));

  // Serve built React frontend in single-container production deploys (Dockerfile)
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const publicDir = path.resolve(__dirname, '../public');
  if (fs.existsSync(publicDir)) {
    app.use(express.static(publicDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
      return res.sendFile(path.join(publicDir, 'index.html'));
    });
  }

  // Error handler
  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    if (status >= 500) {
      console.error('Server error:', err);
    }
    res.status(status).json({
      error: status >= 500 ? 'Internal server error.' : err.message,
      ...(err.details ? { details: err.details } : {}),
    });
  });

  // Expose helper to start/stop background jobs cleanly
  let rebalanceTimer = null;
  async function startBackgroundJobs() {
    await escalator.rescheduleOpenCalls();
    rebalanceTimer = setInterval(() => {
      rebalanceQueuedOrders(pool, rebalanceAfterMinutes, (evt) => {
        io.to(`chef:${evt.fromChefId}`).emit('order:rebalanced_out', evt);
        io.to(`chef:${evt.toChefId}`).emit('order:rebalanced_in', evt);
        io.to('admin').emit('order:updated', evt);
      }).catch((err) => console.error('Rebalance error:', err));
    }, config.rebalanceIntervalSeconds * 1000);
    if (typeof rebalanceTimer.unref === 'function') rebalanceTimer.unref();
  }

  function stopBackgroundJobs() {
    escalator.stopAll();
    if (rebalanceTimer) {
      clearInterval(rebalanceTimer);
      rebalanceTimer = null;
    }
  }

  return { app, server, io, escalator, throttle, staffLoginThrottle, startBackgroundJobs, stopBackgroundJobs };
}
