/**
 * Runs the product-data refresh once, then exits. Use it to test, or from a
 * server cron job instead of the in-app scheduler (set REFRESH_SCHEDULER=false):
 *
 *   npm run refresh
 *   # crontab, every 48 hours at 03:00:  0 3 *\/2 * *  cd /srv/trendburst-api && npm run refresh
 */
import { connectDB, disconnectDB } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { runRefresh } from '../src/modules/catalog/refresh.service.js';

await connectDB(env.MONGODB_URI);
try {
  const run = await runRefresh({ trigger: 'script' });
  console.info(`Refresh ${run.status} with provider "${run.provider}".`);
  for (const stat of run.stats) {
    console.info(`  ${stat.marketplace}: ${stat.lists} lists, ${stat.products} products, ${stat.failedLists} failed`);
  }
  for (const failure of run.failures ?? []) {
    console.warn(`  ! ${failure.marketplace ?? ''} ${failure.category ?? ''}: ${failure.message}`);
  }
  process.exitCode = run.status === 'failed' ? 1 : 0;
} catch (error) {
  console.error('Refresh failed:', error.message);
  process.exitCode = 1;
} finally {
  await disconnectDB();
}
