import { query } from '../db.js';
import { CARD_FIELDS, buildSearchWhere, filtersFromAnswers } from '../services/listings.js';
import { sendListingAlert } from '../services/notifications.js';
import { getSettings } from '../services/settings.js';

// At most one email per user per day, listing what's new since their last check.
export async function runListingAlerts() {
  if (!getSettings().features.alerts) return { checked: 0, sent: 0, disabled: true };
  const subscribers = await query(
    `SELECT o.user_id, o.answers, COALESCE(o.last_alert_at, o.completed_at) AS since, u.name, u.email
     FROM onboarding o JOIN users u ON u.id = o.user_id
     WHERE o.alerts_enabled = 1 AND o.completed_at IS NOT NULL AND u.status = 'active'
       AND (o.last_alert_at IS NULL OR o.last_alert_at < NOW() - INTERVAL 23 HOUR)`,
    // 23 h, not 24: Vercel Cron runs exactly a day apart, and last_alert_at is stamped a few
    // seconds into each run, so a strict 1-day check skipped every other day.
  );
  let sent = 0;
  for (const sub of subscribers) {
    try {
      const answers = JSON.parse(sub.answers);
      const { whereSql, params } = buildSearchWhere({ ...filtersFromAnswers(answers), createdAfter: sub.since });
      const listings = await query(
        `SELECT ${CARD_FIELDS} FROM listings l JOIN users u ON u.id = l.owner_id
         WHERE ${whereSql} AND l.owner_id <> ? ORDER BY featured DESC, l.created_at DESC LIMIT 8`,
        [...params, sub.user_id],
      );
      if (listings.length) {
        await sendListingAlert(sub, listings);
        sent += 1;
      }
      // Move the window forward even when nothing matched, so the next email only has new listings.
      await query('UPDATE onboarding SET last_alert_at = NOW() WHERE user_id = ?', [sub.user_id]);
    } catch (err) {
      console.error('[alerts] failed for user', sub.user_id, err.message);
    }
  }
  return { checked: subscribers.length, sent };
}

export function startAlertsJob(intervalMs = 60 * 60 * 1000) {
  const tick = () =>
    runListingAlerts()
      .then((r) => r.sent && console.log('[alerts]', r))
      .catch((err) => console.error('[alerts] failed:', err.message));
  tick();
  return setInterval(tick, intervalMs);
}
