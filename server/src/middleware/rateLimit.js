import { query } from '../db.js';

// Fixed-window rate limiting stored in MySQL, so limits hold across every server process
// (Vercel runs many short-lived instances, which an in-memory counter would not cover).
//
//   rateLimit({ name: 'login', max: 10, windowSec: 900 })
//   rateLimit({ name: 'login-email', max: 5, windowSec: 900, key: (req) => req.body?.email })
//
// `key` picks what is counted (default: client IP). Returning a falsy key skips the check.
export function rateLimit({ name, max, windowSec, key = (req) => req.ip, message }) {
  return async (req, res, next) => {
    const raw = key(req);
    if (!raw) return next();
    const bucket = `${name}:${String(raw).trim().toLowerCase()}`.slice(0, 191);
    const now = Math.floor(Date.now() / 1000);
    const windowStart = now - (now % windowSec);

    let hits;
    try {
      // Assignments run left to right: `hits` is computed against the old window_start.
      await query(
        `INSERT INTO rate_limits (bucket, window_start, hits) VALUES (?, ?, 1)
         ON DUPLICATE KEY UPDATE hits = IF(window_start = VALUES(window_start), hits + 1, 1),
                                 window_start = VALUES(window_start)`,
        [bucket, windowStart],
      );
      [{ hits }] = await query('SELECT hits FROM rate_limits WHERE bucket = ?', [bucket]);
      // Occasionally clear out expired buckets so the table stays small.
      if (Math.random() < 0.01) {
        query('DELETE FROM rate_limits WHERE window_start < ?', [now - 86400]).catch(() => {});
      }
    } catch (err) {
      // A limiter failure should never lock people out of the site.
      console.error('[rateLimit]', err.message);
      return next();
    }

    if (hits > max) {
      res.set('Retry-After', String(windowStart + windowSec - now));
      return res.status(429).json({ error: message || 'Too many attempts. Please wait a few minutes and try again.' });
    }
    next();
  };
}
