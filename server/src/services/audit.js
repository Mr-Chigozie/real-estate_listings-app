import { query } from '../db.js';

// Records an admin action. Never throws: a logging failure must not undo the action itself.
export async function audit(adminId, action, target = null, details = null) {
  try {
    await query('INSERT INTO admin_audit (admin_id, action, target, details) VALUES (?, ?, ?, ?)', [
      adminId, action, target, typeof details === 'string' ? details : details && JSON.stringify(details),
    ]);
  } catch (err) {
    console.error('[audit] failed to record', action, err.message);
  }
}

const show = (v) => (typeof v === 'string' ? `“${v}”` : JSON.stringify(v));

// Human-readable list of what changed between two settings objects,
// e.g. ['listings.freshnessDays: 14 → 10', 'blocklist.keywords: added “wire transfer”'].
export function describeChanges(before, after, prefix = '') {
  const changes = [];
  for (const key of new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) {
    const path = prefix ? `${prefix}.${key}` : key;
    const a = before?.[key];
    const b = after?.[key];
    if (Array.isArray(a) || Array.isArray(b)) {
      const added = (b || []).filter((x) => !(a || []).includes(x));
      const removed = (a || []).filter((x) => !(b || []).includes(x));
      if (added.length) changes.push(`${path}: added ${added.map(show).join(', ')}`);
      if (removed.length) changes.push(`${path}: removed ${removed.map(show).join(', ')}`);
    } else if (a && b && typeof a === 'object') {
      changes.push(...describeChanges(a, b, path));
    } else if (a !== b) {
      changes.push(`${path}: ${show(a)} → ${show(b)}`);
    }
  }
  return changes;
}
