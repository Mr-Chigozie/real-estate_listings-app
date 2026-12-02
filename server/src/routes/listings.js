import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { authOptional, requireAuth, requireRole } from '../middleware/auth.js';
import { imageUpload, privateUpload } from '../upload.js';
import {
  CARD_FIELDS, assertWithinPlanLimit, buildSearchWhere, effectivePlan, publicWhere, toCard,
} from '../services/listings.js';
import { assertNoBlockedPhrases, getSettings } from '../services/settings.js';
import { agentStats } from '../services/reputation.js';
import { assertNotOwnDuplicate, flagAddressDuplicates, flagPhotoDuplicates } from '../services/duplicates.js';
import { diffColumns, logListingEvent } from '../services/listingEvents.js';
import { deleteFile } from '../services/storage.js';
import { activeDealForListing } from '../services/deals.js';
import { PRICE_CHECK_REASON, findPriceAnomaly } from '../services/priceCheck.js';
import { HttpError, moveInCost, naira as formatNaira, parseId, parseJsonArray } from '../utils.js';

const router = Router();

const FURNISHING = z.enum(['unfurnished', 'semi_furnished', 'furnished']);
const TITLE_DOCUMENTS = z.enum([
  'c_of_o', 'governors_consent', 'deed_of_assignment', 'registered_survey', 'gazette', 'excision',
  'allocation_letter', 'receipt_only', 'none',
]);
const naira = z.coerce.number().int().min(0).max(100_000_000_000);

const listingSchema = z
  .object({
    title: z.string().trim().min(10).max(160),
    description: z.string().trim().min(30).max(5000),
    listingType: z.enum(['rent', 'sale', 'shortlet']),
    propertyType: z.enum(['flat', 'duplex', 'bungalow', 'terrace', 'self_contain', 'room', 'land', 'commercial']),
    bedrooms: z.coerce.number().int().min(0).max(50),
    bathrooms: z.coerce.number().int().min(0).max(50),
    furnishing: z.preprocess((v) => (v === '' ? null : v), FURNISHING.nullable().default(null)),
    state: z.string().trim().min(2).max(60),
    city: z.string().trim().min(2).max(80),
    area: z.string().trim().min(2).max(120),
    address: z.string().trim().min(5).max(255),
    // Map pin, optional. Both or neither; must fall inside Nigeria.
    lat: z.preprocess((v) => (v === '' || v == null ? null : v), z.coerce.number().min(4).max(14).nullable().default(null)),
    lng: z.preprocess((v) => (v === '' || v == null ? null : v), z.coerce.number().min(2.6).max(14.7).nullable().default(null)),
    price: naira.refine((v) => v > 0, 'Price is required'),
    pricePeriod: z.enum(['year', 'month', 'night', 'total']),
    agencyFee: naira.default(0),
    legalFee: naira.default(0),
    cautionDeposit: naira.default(0),
    serviceCharge: naira.default(0),
    // Optional viewing fee, paid through the platform and held until the inspection happens.
    inspectionFee: naira.default(0),
    otherCharges: z
      .array(z.object({ label: z.string().trim().min(2).max(60), amount: naira }))
      .max(10)
      .default([]),
    titleDocument: z.preprocess((v) => (v === '' ? null : v), TITLE_DOCUMENTS.nullable().default(null)),
  })
  .refine(
    (d) =>
      (d.listingType === 'sale' && d.pricePeriod === 'total') ||
      (d.listingType === 'rent' && ['year', 'month'].includes(d.pricePeriod)) ||
      (d.listingType === 'shortlet' && d.pricePeriod === 'night'),
    { message: 'Price period does not match listing type', path: ['pricePeriod'] },
  )
  .refine((d) => (d.lat == null) === (d.lng == null), { message: 'Map pin needs both latitude and longitude', path: ['lat'] })
  // Buyers must see what title they would get. "No registered title" is an allowed, honest answer.
  .refine((d) => !(d.listingType === 'sale' || d.propertyType === 'land') || d.titleDocument, {
    message: 'Choose the title document for properties and land for sale', path: ['titleDocument'],
  });

function toColumns(d) {
  return {
    title: d.title,
    description: d.description,
    listing_type: d.listingType,
    property_type: d.propertyType,
    bedrooms: d.bedrooms,
    bathrooms: d.bathrooms,
    furnishing: d.furnishing,
    state: d.state,
    city: d.city,
    area: d.area,
    address: d.address,
    lat: d.lat,
    lng: d.lng,
    price: d.price,
    price_period: d.pricePeriod,
    agency_fee: d.agencyFee,
    legal_fee: d.legalFee,
    caution_deposit: d.cautionDeposit,
    service_charge: d.serviceCharge,
    inspection_fee: d.inspectionFee,
    other_charges: JSON.stringify(d.otherCharges),
    title_document: d.titleDocument,
  };
}

function assertInspectionFee(data) {
  if (!data.inspectionFee) return;
  if (!getSettings().features.inspectionFees) throw new HttpError(400, 'Inspection fees are turned off at the moment. Set it to ₦0.');
  const max = getSettings().payments.inspectionFees.maxAmount;
  if (data.inspectionFee > max) throw new HttpError(400, `The inspection fee can be at most ${formatNaira(max)}`);
}

// Status a listing should have when nothing is holding it back.
async function liveStatusFor(ownerId) {
  const [owner] = await query('SELECT identity_status FROM users WHERE id = ?', [ownerId]);
  const mustVerify = getSettings().listings.requireIdentityToPublish;
  return owner.identity_status === 'verified' || !mustVerify ? 'active' : 'pending_identity';
}

async function loadOwned(id, user) {
  const [listing] = await query('SELECT * FROM listings WHERE id = ?', [id]);
  if (!listing) throw new HttpError(404, 'Listing not found');
  if (listing.owner_id !== user.id && user.role !== 'admin') throw new HttpError(403, 'This is not your listing');
  return listing;
}

// ---------- Search ----------
const searchSchema = z.object({
  type: z.enum(['rent', 'sale', 'shortlet']).optional(),
  // These accept comma-separated lists.
  propertyType: z.string().max(200).optional(),
  state: z.string().trim().max(300).optional(),
  lga: z.string().trim().max(300).optional(),
  furnishing: FURNISHING.optional(),
  period: z.enum(['year', 'month']).optional(),
  q: z.string().trim().max(300).optional(),
  minPrice: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  beds: z.coerce.number().int().min(0).max(20).optional(),
  verifiedOnly: z.enum(['1', 'true']).optional(),
  direct: z.enum(['1', 'true']).optional(),
  sort: z.enum(['fresh', 'newest', 'price_asc', 'price_desc']).default('fresh'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

const SORTS = {
  fresh: 'l.last_confirmed_at DESC',
  newest: 'l.created_at DESC',
  price_asc: 'l.price ASC',
  price_desc: 'l.price DESC',
};

// "Lagos,FCT" -> ['Lagos', 'FCT']
const csv = (value) => (value ? value.split(',').map((v) => v.trim()).filter(Boolean).slice(0, 10) : []);

function searchFilters(f) {
  return {
    type: f.type,
    propertyTypes: csv(f.propertyType),
    states: csv(f.state),
    lgas: csv(f.lga),
    furnishing: f.furnishing,
    period: f.period,
    areas: csv(f.q),
    minPrice: f.minPrice,
    maxPrice: f.maxPrice,
    beds: f.beds,
    verifiedOnly: Boolean(f.verifiedOnly),
    direct: Boolean(f.direct),
  };
}

router.get('/', async (req, res) => {
  const f = searchSchema.parse(req.query);
  const { whereSql, params } = buildSearchWhere(searchFilters(f));
  const rows = await query(
    `SELECT ${CARD_FIELDS} FROM listings l JOIN users u ON u.id = l.owner_id
     WHERE ${whereSql} ORDER BY featured DESC, u.search_penalty ASC, ${SORTS[f.sort]} LIMIT ? OFFSET ?`,
    [...params, f.pageSize, (f.page - 1) * f.pageSize],
  );
  const [{ total }] = await query(`SELECT COUNT(*) AS total FROM listings l WHERE ${whereSql}`, params);
  res.json({ listings: rows.map(toCard), total: Number(total), page: f.page, pageSize: f.pageSize });
});

// Map view: every matching listing that has a pin (up to 500), with ~1 km precision only.
router.get('/map', async (req, res) => {
  const f = searchSchema.parse(req.query);
  const { whereSql, params } = buildSearchWhere(searchFilters(f));
  const rows = await query(
    `SELECT l.id, l.title, l.listing_type, l.price, l.price_period, l.bedrooms, l.area, l.city,
       ROUND(l.lat, 2) AS lat, ROUND(l.lng, 2) AS lng
     FROM listings l WHERE ${whereSql} AND l.lat IS NOT NULL AND l.lng IS NOT NULL
     ORDER BY l.last_confirmed_at DESC LIMIT 500`,
    params,
  );
  const [{ total }] = await query(`SELECT COUNT(*) AS total FROM listings l WHERE ${whereSql}`, params);
  res.json({
    points: rows.map((r) => ({ ...r, lat: Number(r.lat), lng: Number(r.lng) })),
    total: Number(total),
  });
});

// LGAs / cities that currently have live listings, for the search filter.
// Built from real listings rather than a fixed list, so every option returns results.
const locationsSchema = z.object({ state: z.string().trim().max(300).optional() });

router.get('/locations', async (req, res) => {
  const { state } = locationsSchema.parse(req.query);
  const states = csv(state);
  const rows = await query(
    `SELECT l.city AS name, COUNT(*) AS count FROM listings l
     WHERE ${publicWhere()} ${states.length ? 'AND l.state IN (?)' : ''}
     GROUP BY l.city ORDER BY l.city LIMIT 300`,
    states.length ? [states] : [],
  );
  res.json({ lgas: rows.map((r) => ({ name: r.name, count: Number(r.count) })) });
});

// ---------- Saved listings ----------
router.get('/saved', requireAuth, async (req, res) => {
  const rows = await query(
    `SELECT ${CARD_FIELDS}, (${publicWhere()}) AS available, s.created_at AS saved_at
     FROM saved_listings s JOIN listings l ON l.id = s.listing_id JOIN users u ON u.id = l.owner_id
     WHERE s.user_id = ? ORDER BY s.created_at DESC LIMIT 200`,
    [req.user.id],
  );
  res.json({ listings: rows.map((r) => ({ ...toCard(r), available: Boolean(r.available) })) });
});

router.get('/saved/ids', requireAuth, async (req, res) => {
  const rows = await query('SELECT listing_id FROM saved_listings WHERE user_id = ?', [req.user.id]);
  res.json({ ids: rows.map((r) => r.listing_id) });
});

router.post('/:id/save', requireAuth, async (req, res) => {
  const id = parseId(req.params.id);
  const [listing] = await query(`SELECT id FROM listings l WHERE l.id = ? AND ${publicWhere()}`, [id]);
  if (!listing) throw new HttpError(404, 'Listing not found or no longer available');
  const [{ count }] = await query('SELECT COUNT(*) AS count FROM saved_listings WHERE user_id = ?', [req.user.id]);
  if (Number(count) >= 200) throw new HttpError(400, 'You can save up to 200 listings. Remove some to save more.');
  await query('INSERT IGNORE INTO saved_listings (user_id, listing_id) VALUES (?, ?)', [req.user.id, id]);
  res.json({ ok: true, saved: true });
});

router.delete('/:id/save', requireAuth, async (req, res) => {
  await query('DELETE FROM saved_listings WHERE user_id = ? AND listing_id = ?', [req.user.id, parseId(req.params.id)]);
  res.json({ ok: true, saved: false });
});

// ---------- Advertiser's own listings ----------
router.get('/mine', requireAuth, async (req, res) => {
  const rows = await query(
    `SELECT ${CARD_FIELDS}, l.views, l.featured_until, l.authority_note, l.review_reason,
       (SELECT COUNT(*) FROM inspections i WHERE i.listing_id = l.id) AS inspection_count,
       (SELECT COUNT(DISTINCT m.sender_id) FROM messages m WHERE m.listing_id = l.id AND m.sender_id <> l.owner_id) AS enquiry_count,
       (SELECT COUNT(*) FROM reports r WHERE r.listing_id = l.id AND r.status = 'open') AS open_reports
     FROM listings l JOIN users u ON u.id = l.owner_id
     WHERE l.owner_id = ? AND l.status <> 'removed' ORDER BY l.created_at DESC`,
    [req.user.id],
  );
  const plan = await effectivePlan(req.user.id);
  const showAnalytics = plan !== 'free';
  const limit = await assertWithinPlanLimit(req.user.id);
  res.json({
    plan,
    limit: { used: limit.count, max: limit.limit },
    listings: rows.map((r) => ({
      ...toCard(r),
      views: showAnalytics ? r.views : null,
      inspection_count: Number(r.inspection_count),
      enquiry_count: Number(r.enquiry_count),
      open_reports: Number(r.open_reports),
    })),
  });
});

// ---------- Listing detail ----------
router.get('/:id', authOptional, async (req, res) => {
  const id = parseId(req.params.id);
  const [listing] = await query(
    `SELECT l.*, (l.featured_until IS NOT NULL AND l.featured_until > NOW()) AS featured,
       (${publicWhere()}) AS is_public,
       u.name AS owner_name, u.business_name AS owner_business, u.role AS owner_role,
       u.identity_status AS owner_identity, u.phone AS owner_phone,
       u.created_at AS owner_since
     FROM listings l JOIN users u ON u.id = l.owner_id WHERE l.id = ?`,
    [id],
  );
  const isOwner = req.user && (req.user.id === listing?.owner_id || req.user.role === 'admin');
  if (!listing || (!listing.is_public && !isOwner)) throw new HttpError(404, 'Listing not found or no longer available');

  if (!isOwner) await query('UPDATE listings SET views = views + 1 WHERE id = ?', [id]);

  const images = await query('SELECT id, url FROM listing_images WHERE listing_id = ? ORDER BY position, id', [id]);

  // Exact address is shared only after the advertiser confirms an inspection.
  let addressVisible = isOwner;
  let myInspection = null;
  if (req.user && !isOwner) {
    [myInspection] = await query(
      `SELECT id, status, preferred_date, preferred_time FROM inspections
       WHERE listing_id = ? AND requester_id = ? ORDER BY id DESC LIMIT 1`,
      [id, req.user.id],
    );
    addressVisible = ['confirmed', 'completed'].includes(myInspection?.status);
  }

  // Phone number is shown only to signed-in users, to deter scraping.
  const owner = {
    id: listing.owner_id,
    name: listing.owner_name,
    business: listing.owner_business,
    role: listing.owner_role,
    identity: listing.owner_identity,
    since: listing.owner_since,
    phone: req.user ? listing.owner_phone : null,
    stats: await agentStats(listing.owner_id),
  };

  const {
    authority_doc_file, owner_phone, owner_name, owner_business, owner_role, owner_identity, owner_since,
    is_public, ...rest
  } = listing;

  res.json({
    listing: {
      ...rest,
      other_charges: parseJsonArray(rest.other_charges),
      featured: Boolean(rest.featured),
      under_offer: Boolean(await activeDealForListing(listing.id)),
      direct: listing.owner_role === 'landlord' && Number(listing.agency_fee) === 0,
      address: addressVisible ? listing.address : null,
      // Exact pin only where the address is visible; otherwise ~1 km (2 decimal places).
      lat: listing.lat == null ? null : Number(addressVisible ? listing.lat : Number(listing.lat).toFixed(2)),
      lng: listing.lng == null ? null : Number(addressVisible ? listing.lng : Number(listing.lng).toFixed(2)),
      exact_location: Boolean(addressVisible),
      title_checked: Boolean(listing.title_checked_at),
      title_checked_at: undefined,
      review_reason: isOwner ? listing.review_reason : undefined,
      views: isOwner ? listing.views : undefined,
      authority_note: isOwner ? listing.authority_note : undefined,
      images,
      moveIn: moveInCost(listing),
    },
    owner,
    myInspection: myInspection || null,
    saved: req.user
      ? Boolean((await query('SELECT 1 FROM saved_listings WHERE user_id = ? AND listing_id = ?', [req.user.id, id])).length)
      : false,
    isOwner: Boolean(isOwner),
  });
});

// ---------- Create / edit ----------
router.post('/', requireRole('agent', 'landlord'), async (req, res) => {
  const data = listingSchema.parse(req.body);
  assertInspectionFee(data);
  assertNoBlockedPhrases(data.title, data.description);
  const limit = await assertWithinPlanLimit(req.user.id);
  if (!limit.ok) {
    throw new HttpError(402, `Your ${limit.plan} plan allows ${limit.limit} live listings. Upgrade to add more.`);
  }
  const [user] = await query('SELECT identity_status FROM users WHERE id = ?', [req.user.id]);
  const cols = { ...toColumns(data), owner_id: req.user.id };
  await assertNotOwnDuplicate({ ownerId: req.user.id, cols });
  const mustVerify = getSettings().listings.requireIdentityToPublish;
  cols.status = user.identity_status === 'verified' || !mustVerify ? 'active' : 'pending_identity';
  const anomaly = await findPriceAnomaly(cols);
  if (anomaly) Object.assign(cols, { status: 'under_review', review_reason: PRICE_CHECK_REASON });

  const result = await query('INSERT INTO listings SET ?, last_confirmed_at = NOW()', [cols]);
  await logListingEvent(result.insertId, req.user.id, 'created', { status: cols.status, title: cols.title });
  if (anomaly) await logListingEvent(result.insertId, null, 'price_held', { price: cols.price, typical: anomaly.median });
  await flagAddressDuplicates({ listingId: result.insertId, ownerId: req.user.id, cols });
  res.status(201).json({ id: result.insertId, status: cols.status, priceHeld: Boolean(anomaly) });
});

router.put('/:id', requireAuth, async (req, res) => {
  const listing = await loadOwned(parseId(req.params.id), req.user);
  const priceHeld = listing.status === 'under_review' && listing.review_reason === PRICE_CHECK_REASON;
  if (listing.status === 'removed' || (listing.status === 'under_review' && !priceHeld)) {
    throw new HttpError(409, 'This listing is under review and cannot be edited right now');
  }
  const data = listingSchema.parse(req.body);
  assertInspectionFee(data);
  assertNoBlockedPhrases(data.title, data.description);
  const cols = toColumns(data);
  await assertNotOwnDuplicate({ ownerId: listing.owner_id, cols, excludeId: listing.id });

  // Proof of authority covers one specific property. If the location changes, the old
  // document no longer applies, so the check (verified or pending) starts over.
  const norm = (v) => String(v ?? '').trim().toLowerCase();
  const locationChanged = ['state', 'city', 'area', 'address'].some((k) => norm(cols[k]) !== norm(listing[k]));
  const authorityReset = locationChanged && listing.authority_status !== 'unverified';
  if (authorityReset) {
    Object.assign(cols, { authority_status: 'unverified', authority_doc_file: null, authority_note: null });
  }
  // A moderator's title check applies to one declared title at one location.
  if (listing.title_checked_at && (locationChanged || cols.title_document !== listing.title_document)) {
    cols.title_checked_at = null;
  }

  // Price check: hold a live listing whose new price looks like bait; release a held one once fixed.
  let priceStatus = null;
  if (priceHeld || ['active', 'stale', 'pending_identity'].includes(listing.status)) {
    const anomaly = await findPriceAnomaly(cols, listing.id);
    if (anomaly && !priceHeld) {
      Object.assign(cols, { status: 'under_review', review_reason: PRICE_CHECK_REASON });
      priceStatus = 'held';
    } else if (!anomaly && priceHeld) {
      Object.assign(cols, { status: await liveStatusFor(listing.owner_id), review_reason: null });
      priceStatus = 'released';
    }
  }

  const changes = diffColumns(listing, cols);
  await query('UPDATE listings SET ? WHERE id = ?', [cols, listing.id]);
  if (Object.keys(changes).length) {
    await logListingEvent(listing.id, req.user.id, 'updated', { changes, ...(authorityReset && { authorityReset: true }) });
  }
  if (priceStatus) await logListingEvent(listing.id, null, priceStatus === 'held' ? 'price_held' : 'price_released', { price: cols.price });
  if (locationChanged) await flagAddressDuplicates({ listingId: listing.id, ownerId: listing.owner_id, cols });
  res.json({ ok: true, authorityReset, priceStatus, status: cols.status || listing.status });
});

// ---------- Photos ----------
router.post('/:id/images', requireAuth, imageUpload.array('images', 8), async (req, res) => {
  const listing = await loadOwned(parseId(req.params.id), req.user);
  const files = req.files || [];
  if (!files.length) throw new HttpError(400, 'No images uploaded');
  const [{ count }] = await query('SELECT COUNT(*) AS count FROM listing_images WHERE listing_id = ?', [listing.id]);
  const maxPhotos = getSettings().listings.maxPhotos;
  if (Number(count) + files.length > maxPhotos) throw new HttpError(400, `A listing can have at most ${maxPhotos} photos`);

  const values = files.map((f, i) => [listing.id, `/uploads/public/${f.filename}`, Number(count) + i, f.hash, f.phash ?? null]);
  await query('INSERT INTO listing_images (listing_id, url, position, hash, phash) VALUES ?', [values]);
  await logListingEvent(listing.id, req.user.id, 'photos_added', { count: files.length });
  await flagPhotoDuplicates({
    listingId: listing.id, ownerId: listing.owner_id, hashes: files.map((f) => f.hash), phashes: files.map((f) => f.phash).filter(Boolean),
  });
  const images = await query('SELECT id, url FROM listing_images WHERE listing_id = ? ORDER BY position, id', [listing.id]);
  res.json({ images });
});

router.delete('/:id/images/:imageId', requireAuth, async (req, res) => {
  const listing = await loadOwned(parseId(req.params.id), req.user);
  const imageId = parseId(req.params.imageId);
  const [image] = await query('SELECT url FROM listing_images WHERE id = ? AND listing_id = ?', [imageId, listing.id]);
  if (!image) throw new HttpError(404, 'Photo not found');
  await query('DELETE FROM listing_images WHERE id = ?', [imageId]);
  // Remove the file too, so a deleted photo can't still be opened from its old link.
  const name = image.url.split('/').pop();
  const [{ inUse }] = await query('SELECT COUNT(*) AS inUse FROM listing_images WHERE url = ?', [image.url]);
  if (!Number(inUse)) await deleteFile(name, 'public');
  await logListingEvent(listing.id, req.user.id, 'photo_removed', { image: name });
  res.json({ ok: true });
});

// ---------- Freshness: "Still available" ----------
router.post('/:id/confirm', requireAuth, async (req, res) => {
  const listing = await loadOwned(parseId(req.params.id), req.user);
  if (!['active', 'stale'].includes(listing.status)) {
    throw new HttpError(409, 'Only live or stale listings can be confirmed as available');
  }
  await query(`UPDATE listings SET status = 'active', last_confirmed_at = NOW() WHERE id = ?`, [listing.id]);
  await logListingEvent(listing.id, req.user.id, 'confirmed', { from: listing.status });
  res.json({ ok: true });
});

const closeSchema = z.object({ outcome: z.enum(['let', 'sold', 'withdrawn']) });

router.post('/:id/close', requireAuth, async (req, res) => {
  const listing = await loadOwned(parseId(req.params.id), req.user);
  const { outcome } = closeSchema.parse(req.body);
  if (listing.status === 'removed') throw new HttpError(409, 'This listing was removed by moderators');
  if (listing.status === 'under_review') {
    throw new HttpError(409, 'This listing is under review. You can close it once moderators have finished.');
  }
  await query('UPDATE listings SET status = ?, featured_until = NULL WHERE id = ?', [outcome, listing.id]);
  await logListingEvent(listing.id, req.user.id, 'closed', { from: listing.status, to: outcome });
  res.json({ ok: true });
});

// ---------- Authority to advertise ----------
const authoritySchema = z.object({
  authorityType: z.enum(['owner', 'landlord_mandate', 'agency_agreement', 'developer']),
});

router.post('/:id/authority', requireAuth, privateUpload.single('document'), async (req, res) => {
  const listing = await loadOwned(parseId(req.params.id), req.user);
  const { authorityType } = authoritySchema.parse(req.body);
  if (!req.file) throw new HttpError(400, 'Upload a title document, mandate letter or agency agreement');
  if (listing.authority_status === 'verified') throw new HttpError(409, 'Authority already verified');
  await query(
    `UPDATE listings SET authority_status = 'pending', authority_type = ?, authority_doc_file = ?, authority_note = NULL
     WHERE id = ?`,
    [authorityType, req.file.filename, listing.id],
  );
  await logListingEvent(listing.id, req.user.id, 'authority_submitted', { authorityType });
  res.json({ ok: true });
});

// ---------- History (owner or admin) ----------
router.get('/:id/history', requireAuth, async (req, res) => {
  const listing = await loadOwned(parseId(req.params.id), req.user);
  const rows = await query(
    `SELECT e.id, e.action, e.details, e.created_at, e.actor_id, u.name AS actor_name, u.role AS actor_role
     FROM listing_events e LEFT JOIN users u ON u.id = e.actor_id
     WHERE e.listing_id = ? ORDER BY e.id DESC LIMIT 200`,
    [listing.id],
  );
  res.json({
    events: rows.map((r) => ({ ...r, details: typeof r.details === 'string' ? JSON.parse(r.details) : r.details })),
  });
});

export default router;
