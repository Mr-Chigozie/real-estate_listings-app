import { query } from '../db.js';
import { getSettings } from './settings.js';
import { moveInCost, parseJsonArray } from '../utils.js';

// "Direct from landlord": advertised by a landlord account with no agency fee.
// Derived, not self-declared, so it can't be ticked by an agent.
export const DIRECT_SQL = `u.role = 'landlord' AND l.agency_fee = 0`;

export const CARD_FIELDS = `
  l.id, l.title, l.listing_type, l.property_type, l.bedrooms, l.bathrooms, l.furnishing,
  l.state, l.city, l.area, ROUND(l.lat, 2) AS lat, ROUND(l.lng, 2) AS lng, l.price, l.price_period, l.agency_fee, l.legal_fee,
  l.caution_deposit, l.service_charge, l.other_charges, l.status,
  l.authority_status, l.last_confirmed_at, l.created_at,
  (l.featured_until IS NOT NULL AND l.featured_until > NOW()) AS featured,
  u.id AS owner_id, u.name AS owner_name, u.business_name AS owner_business,
  u.identity_status AS owner_identity, u.response_minutes AS owner_response_minutes,
  l.title_document, (l.title_checked_at IS NOT NULL) AS title_checked,
  (${DIRECT_SQL}) AS direct,
  (SELECT url FROM listing_images i WHERE i.listing_id = l.id ORDER BY i.position, i.id LIMIT 1) AS cover`;

export function toCard(row) {
  return { ...row, other_charges: parseJsonArray(row.other_charges), featured: Boolean(row.featured), direct: Boolean(row.direct), title_checked: Boolean(Number(row.title_checked)), moveIn: moveInCost(row) };
}

// Visible to the public: active, confirmed recently enough, and the advertiser isn't blocked.
// A function because the freshness window is an admin setting.
export function publicWhere() {
  const days = Number(getSettings().listings.freshnessDays);
  return `l.status = 'active' AND l.last_confirmed_at >= NOW() - INTERVAL ${days} DAY
    AND l.owner_id NOT IN (SELECT id FROM users WHERE status = 'suspended')`;
}

// Shared by search, the onboarding match counter and email alerts.
// Array filters match any of their values (e.g. Lagos OR FCT).
export function buildSearchWhere(f) {
  const where = [publicWhere()];
  const params = [];
  if (f.type) { where.push('l.listing_type = ?'); params.push(f.type); }
  if (f.propertyTypes?.length) { where.push('l.property_type IN (?)'); params.push(f.propertyTypes); }
  if (f.states?.length) { where.push('l.state IN (?)'); params.push(f.states); }
  if (f.lgas?.length) { where.push('l.city IN (?)'); params.push(f.lgas); }
  if (f.furnishing) { where.push('l.furnishing = ?'); params.push(f.furnishing); }
  if (f.period) { where.push('l.price_period = ?'); params.push(f.period); }
  if (f.areas?.length) {
    where.push(`(${f.areas.map(() => '(l.city LIKE ? OR l.area LIKE ? OR l.title LIKE ?)').join(' OR ')})`);
    for (const area of f.areas) params.push(`%${area}%`, `%${area}%`, `%${area}%`);
  }
  if (f.minPrice) { where.push('l.price >= ?'); params.push(f.minPrice); }
  if (f.maxPrice) { where.push('l.price <= ?'); params.push(f.maxPrice); }
  if (f.beds) { where.push('l.bedrooms >= ?'); params.push(f.beds); }
  if (f.verifiedOnly) where.push(`l.authority_status = 'verified'`);
  if (f.direct) where.push(`l.agency_fee = 0 AND l.owner_id IN (SELECT id FROM users WHERE role = 'landlord')`);
  if (f.createdAfter) { where.push('l.created_at > ?'); params.push(f.createdAfter); }
  return { whereSql: where.join(' AND '), params };
}

const INTENT_TYPES = { rent: 'rent', buy: 'sale', shortlet: 'shortlet' };

// Turns a renter/buyer's onboarding answers into search filters.
export function filtersFromAnswers(a) {
  return {
    type: INTENT_TYPES[a.intent],
    states: a.anywhere ? [] : a.states,
    areas: a.areas,
    propertyTypes: a.propertyTypes,
    minPrice: a.budgetMin || undefined,
    maxPrice: a.budgetMax || undefined,
    beds: a.beds || undefined,
  };
}

export async function activeListingsByOwner(ownerId) {
  const rows = await query(
    `SELECT ${CARD_FIELDS} FROM listings l JOIN users u ON u.id = l.owner_id
     WHERE l.owner_id = ? AND ${publicWhere()} ORDER BY l.last_confirmed_at DESC LIMIT 50`,
    [ownerId],
  );
  return rows.map(toCard);
}

// Statuses that count against the plan's listing limit.
export const LIVE_STATUSES = ['pending_identity', 'active', 'stale', 'under_review'];

export async function effectivePlan(userId) {
  // Compared in SQL so the database's clock and time zone are used on both sides
  // (comparing in Node breaks when Node and MySQL run in different time zones).
  const [user] = await query(
    'SELECT plan, (plan_expires_at IS NOT NULL AND plan_expires_at < NOW()) AS expired FROM users WHERE id = ?',
    [userId],
  );
  if (!user) return 'free';
  if (user.plan !== 'free' && Number(user.expired)) return 'free';
  return user.plan;
}

export async function assertWithinPlanLimit(userId) {
  const plan = await effectivePlan(userId);
  const [{ count }] = await query(
    'SELECT COUNT(*) AS count FROM listings WHERE owner_id = ? AND status IN (?)',
    [userId, LIVE_STATUSES],
  );
  const limit = getSettings().payments.subscriptions[plan].maxListings;
  return { plan, limit, count, ok: count < limit };
}

// Extends an active subscription on the same plan; otherwise starts it fresh from today.
// plan_expires_at is assigned before plan so it reads the old plan value.
export async function extendPlan(userId, plan, days) {
  await query(
    `UPDATE users SET
       plan_expires_at = DATE_ADD(IF(plan = ? AND plan_expires_at > NOW(), plan_expires_at, NOW()), INTERVAL ? DAY),
       plan = ?
     WHERE id = ?`,
    [plan, days, plan, userId],
  );
}
