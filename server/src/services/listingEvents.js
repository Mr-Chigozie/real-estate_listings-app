import { query } from '../db.js';

// Per-listing history: who created, changed, confirmed, closed or moderated it, and what changed.
// Never throws: a failed history write must not fail the user's action.
export async function logListingEvent(listingId, actorId, action, details = null) {
  try {
    await query('INSERT INTO listing_events (listing_id, actor_id, action, details) VALUES (?, ?, ?, ?)', [
      listingId, actorId ?? null, action, details == null ? null : JSON.stringify(details),
    ]);
  } catch (err) {
    console.error('[listing-event]', action, listingId, err.message);
  }
}

const clip = (v) => {
  if (v == null) return null;
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > 300 ? s.slice(0, 300) + '…' : s;
};

// Compares the stored row with the new column values: { field: [before, after] } for changes only.
export function diffColumns(row, cols) {
  const changes = {};
  for (const [key, after] of Object.entries(cols)) {
    let before = row[key];
    if (key === 'other_charges' && before != null && typeof before !== 'string') before = JSON.stringify(before);
    const same = before == null || after == null
      ? (before ?? null) === (after ?? null)
      : String(before) === String(after) || (isNumeric(before) && isNumeric(after) && Number(before) === Number(after));
    if (!same) changes[key] = [clip(before), clip(after)];
  }
  return changes;
}

const isNumeric = (v) => v !== '' && !Number.isNaN(Number(v));
