import { query } from '../db.js';

// How quickly advertisers answer new enquiries, from the last 90 days of in-app messages.
// A "conversation" is one person writing to the advertiser about one listing; its response time
// is the gap until the advertiser's first reply. Stored on the user so search can use it cheaply.
//
// search_penalty = 1 ranks an advertiser's listings lower (after featured listings) when:
//  - with at least 3 conversations, their median reply takes over 2 hours or they answer under half; or
//  - a moderator upheld an "already taken" or "bait-and-switch" report against them in 90 days.
const MIN_CONVERSATIONS = 3;
const SLOW_MINUTES = 120;
const MIN_RATE = 0.5;
// Unanswered conversations younger than this don't count against anyone yet.
const GRACE_MINUTES = 24 * 60;

export async function runResponsivenessUpdate() {
  const rows = await query(
    `SELECT f.agent_id,
       TIMESTAMPDIFF(MINUTE, f.first_at, NOW()) AS age_minutes,
       TIMESTAMPDIFF(MINUTE, f.first_at, (
         SELECT MIN(r.created_at) FROM messages r
         WHERE r.listing_id = f.listing_id AND r.sender_id = f.agent_id AND r.recipient_id = f.sender_id AND r.created_at >= f.first_at
       )) AS reply_minutes
     FROM (
       SELECT m.recipient_id AS agent_id, m.listing_id, m.sender_id, MIN(m.created_at) AS first_at
       FROM messages m JOIN listings l ON l.id = m.listing_id
       WHERE l.owner_id = m.recipient_id AND m.created_at > NOW() - INTERVAL 90 DAY
       GROUP BY m.recipient_id, m.listing_id, m.sender_id
     ) f`,
  );

  const byAgent = new Map();
  for (const r of rows) {
    const replied = r.reply_minutes !== null;
    if (!replied && Number(r.age_minutes) < GRACE_MINUTES) continue;
    const a = byAgent.get(r.agent_id) || { total: 0, times: [] };
    a.total += 1;
    if (replied) a.times.push(Number(r.reply_minutes));
    byAgent.set(r.agent_id, a);
  }

  const baited = new Set((await query(
    `SELECT DISTINCT agent_id FROM reports
     WHERE status = 'upheld' AND reason IN ('already_taken', 'bait_and_switch') AND agent_id IS NOT NULL
       AND resolved_at > NOW() - INTERVAL 90 DAY`,
  )).map((r) => r.agent_id));

  const advertisers = await query(`SELECT id FROM users WHERE role IN ('agent', 'landlord')`);
  let penalised = 0;
  for (const { id } of advertisers) {
    const a = byAgent.get(id);
    let minutes = null;
    let rate = null;
    if (a && a.total >= MIN_CONVERSATIONS) {
      rate = a.times.length / a.total;
      const t = [...a.times].sort((x, y) => x - y);
      if (t.length) minutes = t.length % 2 ? t[(t.length - 1) / 2] : Math.round((t[t.length / 2 - 1] + t[t.length / 2]) / 2);
    }
    const slow = rate !== null && (rate < MIN_RATE || (minutes !== null && minutes > SLOW_MINUTES));
    const penalty = slow || baited.has(id) ? 1 : 0;
    penalised += penalty;
    await query('UPDATE users SET response_minutes = ?, response_rate = ?, search_penalty = ? WHERE id = ?', [
      minutes, rate === null ? null : Math.round(rate * 1000) / 1000, penalty, id,
    ]);
  }
  return { advertisers: advertisers.length, measured: [...byAgent.values()].filter((a) => a.total >= MIN_CONVERSATIONS).length, penalised };
}

export function startResponsivenessJob(intervalMs = 60 * 60 * 1000) {
  const tick = () => runResponsivenessUpdate().catch((err) => console.error('[responsiveness]', err.message));
  tick();
  return setInterval(tick, intervalMs);
}
