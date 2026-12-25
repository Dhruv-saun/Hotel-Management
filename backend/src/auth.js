import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { validatePinPolicy } from './rules.js';

const BCRYPT_ROUNDS = 10;

export async function hashPin(pin) {
  return bcrypt.hash(String(pin), BCRYPT_ROUNDS);
}

export async function verifyPin(pin, pinHash) {
  if (!pin || !pinHash) return false;
  if (config.isProd && String(pin) === '1234') {
    return false;
  }
  return bcrypt.compare(String(pin), pinHash);
}

export function signStaffToken(staff) {
  if (!config.authSecret) {
    throw new Error('AUTH_SECRET is not configured');
  }
  return jwt.sign(
    {
      sub: staff.id,
      role: staff.role,
      name: staff.name,
      typ: 'staff',
    },
    config.authSecret,
    { expiresIn: `${config.authTokenTtlHours}h` }
  );
}

export function signGuestToken(session) {
  if (!config.authSecret) {
    throw new Error('AUTH_SECRET is not configured');
  }
  return jwt.sign(
    {
      sid: session.id,
      tid: session.table_id,
      label: session.table_label,
      typ: 'guest',
    },
    config.authSecret,
    { expiresIn: '24h' }
  );
}

export function verifyToken(token) {
  if (!token || !config.authSecret) return null;
  try {
    return jwt.verify(token, config.authSecret);
  } catch {
    return null;
  }
}

export function extractBearerToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return null;
}

export function requireStaff(req, res, next) {
  const token = extractBearerToken(req);
  const payload = verifyToken(token);
  if (!payload || payload.typ !== 'staff') {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  req.staff = { id: Number(payload.sub), role: payload.role, name: payload.name };
  next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.staff) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!roles.includes(req.staff.role)) {
      return res.status(403).json({ error: 'Forbidden for your role.' });
    }
    next();
  };
}

export function requireGuest(req, res, next) {
  const token = extractBearerToken(req);
  const payload = verifyToken(token);
  if (!payload || payload.typ !== 'guest') {
    return res.status(401).json({ error: 'Valid table session token required.' });
  }
  req.guest = { sessionId: Number(payload.sid), tableId: Number(payload.tid), label: payload.label };
  next();
}

export function checkNewPin(pin) {
  return validatePinPolicy(String(pin || ''), config.isProd);
}
