import { createPool, migrate } from './db.js';
import { seed } from './seed.js';

const pool = createPool();
await migrate(pool);
console.log((await seed(pool)) ? 'Seeded.' : 'Already seeded; nothing to do.');
await pool.end();
