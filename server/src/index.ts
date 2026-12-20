import { config } from './config.js';
import { buildApp } from './app.js';
import { migrate, pool } from './db.js';
import { ensureStorage } from './storage.js';
import { attachRealtime, closeRealtime } from './realtime.js';
import { startWorkers, stopWorkers } from './expiry.js';

async function main() {
  await migrate();
  await ensureStorage();
  const app = await buildApp({ logger: true });
  attachRealtime(app.server, config.CORS_ORIGIN ?? '*');
  await app.listen({ port: config.PORT, host: config.HOST });
  startWorkers(app.log);

  const shutdown = async () => {
    stopWorkers();
    await closeRealtime();
    await app.close();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
