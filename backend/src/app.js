import express from 'express';
import cors from 'cors';
import http from 'node:http';
import { Server } from 'socket.io';
import { config } from './config.js';
import { TokenStore, verifyPin, safeEqual } from './auth.js';
import { makeService, HttpError } from './service.js';

const MAX_ATTEMPTS = 5, WINDOW_MS = 60_000;

export function createApp(pool) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '50kb' }));
  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: true } });
  const tokens = new TokenStore();
  const attempts = new Map(); // table label -> {count, resetAt}: throttles guessing the 4-digit code

  const notify = ({ rooms, ...payload }) => { for (const r of rooms) io.to(r).emit('update', payload); };
  const svc = makeService(pool, notify);
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).then((v) => { if (!res.headersSent) res.json(v ?? { ok: true }); }, next);

  // ---- auth middleware ----
  async function guestSession(sessionId, code) {
    if (!sessionId || !code) return null;
    const key = `s:${sessionId}`, now = Date.now(), a = attempts.get(key);
    if (a && a.resetAt > now && a.count >= MAX_ATTEMPTS * 4) return null; // also throttle header guessing
    const s = (await pool.query('SELECT * FROM table_sessions WHERE id=$1 AND close_time IS NULL', [Number(sessionId) || 0])).rows[0];
    if (s && safeEqual(s.code, code)) return s;
    const cur = a && a.resetAt > now ? a : { count: 0, resetAt: now + WINDOW_MS };
    cur.count++; attempts.set(key, cur);
    return null;
  }
  const needGuest = async (req, res, next) => {
    try {
      const s = await guestSession(req.get('x-session-id'), req.get('x-session-code'));
      if (!s) return res.status(401).json({ error: 'Invalid or expired table code' });
      req.session = s; next();
    } catch (e) { next(e); }
  };
  const needRole = (...roles) => (req, res, next) => {
    const t = tokens.get((req.get('authorization') || '').replace(/^Bearer /, ''));
    if (!t || !roles.includes(t.role)) return res.status(t ? 403 : 401).json({ error: t ? 'Not allowed for your role' : 'Login required' });
    req.staff = t; next();
  };

  // ---- public ----
  app.get('/api/health', (_q, r) => r.json({ ok: true }));
  app.get('/api/menu', wrap(async () => (await pool.query(
    'SELECT id,name,description,price,category,station FROM menu_items WHERE NOT blocked ORDER BY category,id')).rows));
  app.get('/api/staff', wrap(async () => (await pool.query('SELECT id,name,role FROM staff ORDER BY role,id')).rows));
  app.post('/api/auth/login', wrap(async (req) => {
    const s = (await pool.query('SELECT * FROM staff WHERE id=$1', [Number(req.body.staff_id) || 0])).rows[0];
    if (!s || !verifyPin(req.body.pin ?? '', s.pin_hash)) throw new HttpError(401, 'Wrong staff or PIN');
    return { token: tokens.issue(s), staff: { id: s.id, name: s.name, role: s.role } };
  }));
  app.get('/api/tables/:label', wrap(async (req) => {
    const t = (await pool.query('SELECT label FROM restaurant_tables WHERE label=$1', [req.params.label])).rows[0];
    if (!t) throw new HttpError(404, 'Unknown table');
    return t;
  }));
  app.post('/api/guest/join', wrap(async (req) => {
    const { label, code } = req.body;
    const now = Date.now();
    const a = attempts.get(label);
    if (a && a.resetAt > now && a.count >= MAX_ATTEMPTS) throw new HttpError(429, 'Too many wrong codes. Ask your waiter.');
    const s = (await pool.query(`SELECT s.* FROM table_sessions s JOIN restaurant_tables t ON t.id=s.table_id
      WHERE t.label=$1 AND s.close_time IS NULL`, [label])).rows[0];
    if (!s || !safeEqual(s.code, code ?? '')) {
      const cur = a && a.resetAt > now ? a : { count: 0, resetAt: now + WINDOW_MS };
      cur.count++; attempts.set(label, cur);
      throw new HttpError(401, 'Wrong code, or the table has not been seated');
    }
    attempts.delete(label);
    return { session_id: s.id };
  }));

  // ---- guest ----
  app.get('/api/guest/state', needGuest, wrap((req) => svc.sessionState(req.session.id)));
  app.post('/api/guest/orders', needGuest, wrap(async (req) => ({ order_ids: await svc.placeOrder(req.session.id,
    (req.body.items || []).map((i) => ({ menu_item_id: i.menu_item_id, quantity: i.quantity, note: i.note }))) })));
  app.patch('/api/guest/orders/:oid/items/:iid', needGuest, wrap((req) =>
    svc.editItem(req.session.id, Number(req.params.oid), Number(req.params.iid), req.body.quantity)));
  app.post('/api/guest/orders/:oid/cancel', needGuest, wrap((req) => svc.cancelOrder(req.session.id, Number(req.params.oid))));
  app.post('/api/guest/bill', needGuest, wrap((req) => svc.createBill(req.session.id, req.body.payment_mode)));
  app.post('/api/guest/bill/pay', needGuest, wrap((req) => svc.markPaid(req.session.id, { by: 'guest' })));

  // ---- chef ----
  app.get('/api/chef/queue', needRole('chef'), wrap((req) => svc.chefQueue(req.staff.id)));
  app.post('/api/chef/orders/:id/start', needRole('chef'), wrap((req) => svc.startCooking(Number(req.params.id), req.staff.id)));
  app.post('/api/chef/orders/:id/ready', needRole('chef'), wrap((req) => svc.markReady(Number(req.params.id), req.staff.id)));

  // ---- waiter (admin may do the same) ----
  app.post('/api/waiter/tables/:id/seat', needRole('waiter', 'admin'), wrap((req) => svc.seatTable(Number(req.params.id), req.staff.id)));
  app.post('/api/waiter/orders/:id/served', needRole('waiter', 'admin'), wrap((req) => svc.markServed(Number(req.params.id))));
  app.post('/api/waiter/sessions/:id/collect', needRole('waiter', 'admin'), wrap((req) => svc.markPaid(Number(req.params.id), { by: 'staff' })));

  // ---- admin / dashboard ----
  app.get('/api/tables', needRole('waiter', 'admin'), wrap(() => svc.tablesOverview(config.publicUrl)));
  app.post('/api/admin/sessions/:id/close', needRole('admin'), wrap((req) => svc.adminClose(Number(req.params.id))));

  // ---- sockets ----
  io.use(async (socket, next) => {
    const a = socket.handshake.auth || {};
    const t = a.token && tokens.get(a.token);
    if (t) {
      socket.join(t.role); // 'waiter' | 'admin' | 'chef'
      if (t.role === 'chef') socket.join(`chef:${t.id}`);
      return next();
    }
    try {
      const s = await guestSession(a.sessionId, a.code);
      if (s) { socket.join(`session:${s.id}`); return next(); }
    } catch { /* fall through */ }
    next(new Error('unauthorised'));
  });

  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Internal error' });
  });
  return { app, server, io };
}
