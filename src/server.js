import { createApp } from './app.js';
import { connectDB, disconnectDB } from './config/db.js';
import { env } from './config/env.js';
import { startScheduler } from './modules/catalog/scheduler.js';
import { closeRealtime, initRealtime } from './realtime/socket.js';

async function start() {
  await connectDB(env.MONGODB_URI);
  console.info('[db] connected to MongoDB');

  if (env.REFRESH_SCHEDULER) startScheduler();

  const server = createApp().listen(env.PORT, () => {
    console.info(`[api] listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  });
  initRealtime(server);
  console.info('[realtime] Socket.IO ready');

  const shutdown = (signal) => {
    console.info(`[api] ${signal} received, shutting down`);
    closeRealtime();
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
    // Force exit if connections do not drain in time.
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

process.on('unhandledRejection', (reason) => {
  console.error('[api] unhandled rejection', reason);
});

start().catch((error) => {
  console.error('[api] failed to start:', error.message);
  process.exit(1);
});
