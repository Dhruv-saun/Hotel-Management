import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function applySchema(targetPool = pool) {
  const sql = await fs.readFile(path.join(__dirname, 'schema.sql'), 'utf8');
  await targetPool.query(sql);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  applySchema()
    .then(() => {
      console.log('Schema applied successfully.');
      return pool.end();
    })
    .catch((err) => {
      console.error('Failed to apply schema:', err);
      process.exit(1);
    });
}
