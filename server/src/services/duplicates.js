import { query } from '../db.js';
import { SIMILAR_BITS } from './photoHash.js';
import { HttpError } from '../utils.js';

// Statuses where a listing still "occupies" its address: an advertiser can't post it again.
const OPEN_STATUSES = ['pending_identity', 'active', 'stale', 'under_review'];

const ABBREVIATIONS = {
  st: 'street', str: 'street', rd: 'road', ave: 'avenue', av: 'avenue', cl: 'close', cres: 'crescent',
  est: 'estate', blk: 'block', no: '', num: '', off: 'off',
};

// "No. 12, Admiralty Rd." and "12 admiralty road" compare equal.
export function normalizeAddress(address) {
  return String(address || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map((w) => (w in ABBREVIATIONS ? ABBREVIATIONS[w] : w))
    .filter(Boolean)
    .join(' ');
}

async function sameAddressListings({ state, city, address, excludeId }) {
  const target = normalizeAddress(address);
  if (!target) return [];
  const rows = await query(
    `SELECT id, owner_id, address, listing_type, property_type, bedrooms FROM listings
     WHERE state = ? AND city = ? AND status IN (?) AND id <> ?`,
    [state, city, OPEN_STATUSES, excludeId || 0],
  );
  return rows.filter((r) => normalizeAddress(r.address) === target);
}

// Same advertiser, same property: block it. A different unit in the same building is fine
// as long as something tells them apart (type, bedrooms, or a flat number in the address).
export async function assertNotOwnDuplicate({ ownerId, cols, excludeId }) {
  const matches = await sameAddressListings({ ...cols, excludeId });
  const own = matches.find((m) => m.owner_id === ownerId
    && m.listing_type === cols.listing_type
    && m.property_type === cols.property_type
    && Number(m.bedrooms) === Number(cols.bedrooms));
  if (own) {
    throw new HttpError(409,
      `You already have this property listed (listing #${own.id}). Edit that listing instead, `
      + 'or add the flat or unit number to the address if this is a different unit.');
  }
}

async function flag(listingId, otherId, reason) {
  // Store each pair once, lowest id first, whichever listing came later.
  const [a, b] = listingId < otherId ? [listingId, otherId] : [otherId, listingId];
  await query(
    `INSERT INTO listing_flags (listing_id, other_listing_id, reason) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE id = id`,
    [a, b, reason],
  );
}

// Another advertiser already lists this address: flag the pair for moderators.
export async function flagAddressDuplicates({ listingId, ownerId, cols }) {
  try {
    const matches = await sameAddressListings({ ...cols, excludeId: listingId });
    for (const m of matches) if (m.owner_id !== ownerId) await flag(listingId, m.id, 'same_address');
  } catch (err) {
    console.error('[duplicates] address check failed', err.message);
  }
}

// The exact same photo file appears on another advertiser's listing: a common sign of stolen photos.
// Same photo on another advertiser's listing: an identical file (SHA-256), or a visually matching
// one (perceptual hash within SIMILAR_BITS), which catches resized, re-saved or screenshotted copies.
export async function flagPhotoDuplicates({ listingId, ownerId, hashes, phashes = [] }) {
  if (!hashes.length && !phashes.length) return;
  try {
    const matches = new Set();
    if (hashes.length) {
      const rows = await query(
        `SELECT DISTINCT i.listing_id FROM listing_images i JOIN listings l ON l.id = i.listing_id
         WHERE i.hash IN (?) AND i.listing_id <> ? AND l.owner_id <> ?`,
        [hashes, listingId, ownerId],
      );
      for (const r of rows) matches.add(r.listing_id);
    }
    for (const phash of phashes) {
      // CAST keeps all 64 bits exact (a plain string would be compared as a floating-point number).
      const rows = await query(
        `SELECT DISTINCT i.listing_id FROM listing_images i JOIN listings l ON l.id = i.listing_id
         WHERE i.phash IS NOT NULL AND i.listing_id <> ? AND l.owner_id <> ?
           AND BIT_COUNT(i.phash ^ CAST(? AS UNSIGNED)) <= ?`,
        [listingId, ownerId, phash, SIMILAR_BITS],
      );
      for (const r of rows) matches.add(r.listing_id);
    }
    for (const other of matches) await flag(listingId, other, 'same_photo');
  } catch (err) {
    console.error('[duplicates] photo check failed', err.message);
  }
}
