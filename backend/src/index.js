import { config } from './config.js';
import { createPool, migrate } from './db.js';
import { seed } from './seed.js';
import { createApp } from './app.js';

const pool = createPool();
await migrate(pool);
if (await seed(pool)) console.log('Seeded demo staff, tables and menu (dev PIN 1234).');
const { server } = createApp(pool);
server.listen(config.port, () => console.log(`API + Socket.IO on :${config.port}`));
