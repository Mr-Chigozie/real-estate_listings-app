import { runDealSweep } from '../services/deals.js';

// Settles deals nobody acted on (see services/deals.js). Hourly on a long-running server;
// on Vercel the daily cron (/api/cron/daily) runs the sweep instead.
export function startDealJob(intervalMs = 60 * 60 * 1000) {
  const tick = () =>
    runDealSweep()
      .then((r) => {
        if (r.released || r.refunded || r.cancelled) console.log('[deals]', r);
      })
      .catch((err) => console.error('[deals] failed:', err.message));
  tick();
  return setInterval(tick, intervalMs);
}
