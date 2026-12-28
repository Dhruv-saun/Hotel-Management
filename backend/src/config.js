import dotenv from 'dotenv';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

const isProd = process.env.NODE_ENV === 'production';

// Generate an ephemeral dev-only secret if unset in non-production so tokens stay signed
// without hard-coding a predictable static secret.
const devFallbackSecret = isProd
  ? null
  : crypto.createHash('sha256').update(`htm-dev-${process.cwd()}`).digest('hex');

const authSecret = process.env.AUTH_SECRET || devFallbackSecret;

export const config = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd,
  port: Number(process.env.PORT || 4000),
  publicUrl: process.env.PUBLIC_URL || 'http://localhost:5173',
  apiUrl: process.env.API_URL || 'http://localhost:4000',
  // Comma-separated allowed CORS origins; PUBLIC_URL is always included
  corsOrigins: (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  // Reverse proxy hops for accurate req.ip behind Cloudflare / Nginx
  trustProxy: Number(process.env.TRUST_PROXY ?? 1),
  databaseUrl: process.env.DATABASE_URL || 'postgres://htm:htm_dev_password@localhost:5432/htm',
  testDatabaseUrl: process.env.TEST_DATABASE_URL || 'postgres://htm:htm_dev_password@localhost:5432/htm_test',
  authSecret,
  authTokenTtlHours: Number(process.env.AUTH_TOKEN_TTL_HOURS || 12),
  // In production, never fall back to a default PIN.
  devSeedPin: isProd ? null : (process.env.DEV_SEED_PIN || '1234'),
  tableCodeLength: Math.min(6, Math.max(4, Number(process.env.TABLE_CODE_LENGTH || 4))),
  staffLoginMaxAttempts: Math.max(1, Number(process.env.STAFF_LOGIN_MAX_ATTEMPTS || 5)),
  staffLoginWindowMinutes: Math.max(1, Number(process.env.STAFF_LOGIN_WINDOW_MINUTES || 15)),
  callEscalationSeconds: Math.max(1, Number(process.env.CALL_ESCALATION_SECONDS || 60)),
  rebalanceAfterMinutes: Math.max(0.05, Number(process.env.REBALANCE_AFTER_MINUTES || 5)),
  rebalanceIntervalSeconds: Math.max(5, Number(process.env.REBALANCE_INTERVAL_SECONDS || 30)),
};

export function assertConfigValid() {
  if (config.isProd) {
    if (!config.authSecret || config.authSecret.length < 16) {
      throw new Error('AUTH_SECRET must be set (min 16 characters) when NODE_ENV=production');
    }
    if (!process.env.DATABASE_URL) {
      throw new Error('DATABASE_URL must be set when NODE_ENV=production');
    }
  }
}
