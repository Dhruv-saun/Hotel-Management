import crypto from 'node:crypto';

export function hashPin(pin, salt = crypto.randomBytes(8).toString('hex')) {
  const h = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return `${salt}:${h}`;
}

export function verifyPin(pin, stored) {
  const [salt, h] = stored.split(':');
  const cand = crypto.scryptSync(String(pin), salt, 32);
  return crypto.timingSafeEqual(cand, Buffer.from(h, 'hex'));
}

export function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** In-memory staff tokens: dev-grade. Restarting the server logs everyone out. */
export class TokenStore {
  constructor() { this.tokens = new Map(); }
  issue(staff) {
    const t = crypto.randomBytes(24).toString('hex');
    this.tokens.set(t, { id: staff.id, name: staff.name, role: staff.role });
    return t;
  }
  get(t) { return this.tokens.get(t); }
}
