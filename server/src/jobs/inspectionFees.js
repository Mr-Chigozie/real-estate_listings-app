import { runInspectionFeeSweep } from '../services/inspectionFees.js';

// Settles inspection fees nobody acted on (see services/inspectionFees.js). Hourly on a
// long-running server; on Vercel the daily cron (/api/cron/daily) runs the sweep instead.
export function startInspectionFeeJob(intervalMs = 60 * 60 * 1000) {
  const tick = () =>
    runInspectionFeeSweep()
      .then((r) => {
        if (r.released || r.refunded || r.abandoned) console.log('[inspection fees]', r);
      })
      .catch((err) => console.error('[inspection fees] failed:', err.message));
  tick();
  return setInterval(tick, intervalMs);
}
