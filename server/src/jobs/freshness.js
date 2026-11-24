import { query } from '../db.js';
import { sendFreshnessReminder, sendStaleNotice } from '../services/notifications.js';
import { getSettings } from '../services/settings.js';

const OWNER_FIELDS = 'l.id, l.title, u.name, u.email';

// Reminds advertisers before a listing goes stale, hides listings that weren't
// re-confirmed in time, and downgrades lapsed subscriptions.
export async function runFreshnessSweep() {
  const { freshnessDays, freshnessReminderDays } = getSettings().listings;
  // One reminder per confirmation period: due again once the listing is re-confirmed.
  const due = await query(
    `SELECT ${OWNER_FIELDS} FROM listings l JOIN users u ON u.id = l.owner_id
     WHERE l.status = 'active'
       AND l.last_confirmed_at < NOW() - INTERVAL ? DAY
       AND l.last_confirmed_at >= NOW() - INTERVAL ? DAY
       AND (l.reminder_sent_at IS NULL OR l.reminder_sent_at < l.last_confirmed_at)`,
    [freshnessDays - freshnessReminderDays, freshnessDays],
  );
  for (const listing of due) {
    try {
      await sendFreshnessReminder(listing);
      await query('UPDATE listings SET reminder_sent_at = NOW() WHERE id = ?', [listing.id]);
    } catch (err) {
      console.error('[freshness] reminder failed for listing', listing.id, err.message);
    }
  }

  const expiring = await query(
    `SELECT ${OWNER_FIELDS} FROM listings l JOIN users u ON u.id = l.owner_id
     WHERE l.status = 'active' AND l.last_confirmed_at < NOW() - INTERVAL ? DAY`,
    [freshnessDays],
  );
  for (const listing of expiring) {
    const result = await query(`UPDATE listings SET status = 'stale' WHERE id = ? AND status = 'active'`, [listing.id]);
    if (result.affectedRows) await sendStaleNotice(listing).catch((err) => console.error('[freshness] mail:', err.message));
  }

  const lapsed = await query(
    `UPDATE users SET plan = 'free', plan_expires_at = NULL
     WHERE plan <> 'free' AND plan_expires_at IS NOT NULL AND plan_expires_at < NOW()`,
  );
  return { reminders: due.length, staleListings: expiring.length, lapsedPlans: lapsed.affectedRows };
}

export function startFreshnessJob(intervalMs = 60 * 60 * 1000) {
  const tick = () =>
    runFreshnessSweep()
      .then((r) => {
        if (r.reminders || r.staleListings || r.lapsedPlans) console.log('[freshness]', r);
      })
      .catch((err) => console.error('[freshness] failed:', err.message));
  tick();
  return setInterval(tick, intervalMs);
}
