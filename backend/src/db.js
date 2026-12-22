import pg from 'pg';
import fs from 'node:fs';
import { config } from './config.js';

// NUMERIC -> JS number. Fine for rupee amounts with 2 decimals at this scale.
pg.types.setTypeParser(1700, (v) => parseFloat(v));

export function createPool(url = config.databaseUrl) {
  return new pg.Pool({ connectionString: url });
}

export async function migrate(pool) {
  const sql = fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
  await pool.query(sql);
}

/** Run fn inside a transaction; commit on success, roll back on error. */
export async function tx(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
