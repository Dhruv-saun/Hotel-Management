import pg from 'pg';
import { config } from './config.js';

const { Pool } = pg;

export function createPool(connectionString = config.databaseUrl) {
  return new Pool({ connectionString });
}

export const pool = createPool();

/**
 * Run `fn(client)` inside a single PostgreSQL transaction.
 */
export async function withTx(fn, targetPool = pool) {
  const client = await targetPool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
