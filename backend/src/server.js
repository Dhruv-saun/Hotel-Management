import { assertConfigValid, config } from './config.js';
import { createApp } from './app.js';
import { pool } from './db.js';
import { applySchema } from './initDb.js';

async function main() {
  assertConfigValid();
  await applySchema(pool);

  const { server, startBackgroundJobs, stopBackgroundJobs } = createApp({ pool });
  await startBackgroundJobs();

  server.listen(config.port, () => {
    console.log(`Hotel Table Manager API listening on http://localhost:${config.port} (${config.nodeEnv})`);
  });

  const shutdown = () => {
    stopBackgroundJobs();
    server.close(() => {
      pool.end().finally(() => process.exit(0));
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
