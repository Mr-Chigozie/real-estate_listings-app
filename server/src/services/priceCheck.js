import { query } from '../db.js';

// "Too cheap to be true" check. Bait listings are usually priced far below the market to pull in
// enquiries. A listing is held for a moderator when its price is under 40% of the median of at
// least 5 similar live listings (same state, LGA/city, type, property type, bedrooms and period).
// With fewer comparables there is not enough data to judge, so nothing is held.
export const PRICE_CHECK_REASON = 'price_check';
const MIN_COMPARABLES = 5;
const LOW_RATIO = 0.4;

export async function findPriceAnomaly(cols, excludeId = 0) {
  const rows = await query(
    `SELECT price FROM listings
     WHERE state = ? AND city = ? AND listing_type = ? AND property_type = ? AND bedrooms = ? AND price_period = ?
       AND status IN ('active', 'stale') AND id <> ?
     ORDER BY last_confirmed_at DESC LIMIT 200`,
    [cols.state, cols.city, cols.listing_type, cols.property_type, cols.bedrooms, cols.price_period, excludeId],
  );
  if (rows.length < MIN_COMPARABLES) return null;
  const prices = rows.map((r) => Number(r.price)).sort((a, b) => a - b);
  const mid = Math.floor(prices.length / 2);
  const median = prices.length % 2 ? prices[mid] : Math.round((prices[mid - 1] + prices[mid]) / 2);
  if (Number(cols.price) >= median * LOW_RATIO) return null;
  return { median, comparables: prices.length };
}
