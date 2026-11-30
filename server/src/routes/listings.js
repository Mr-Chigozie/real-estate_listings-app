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
import { HttpError, moveInCost, parseId, parseJsonArray } from '../utils.js';

const router = Router();

const FURNISHING = z.enum(['unfurnished', 'semi_furnished', 'furnished']);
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
    price: naira.refine((v) => v > 0, 'Price is required'),
    pricePeriod: z.enum(['year', 'month', 'night', 'total']),
    agencyFee: naira.default(0),
    legalFee: naira.default(0),
    cautionDeposit: naira.default(0),
    serviceCharge: naira.default(0),
    otherCharges: z
      .array(z.object({ label: z.string().trim().min(2).max(60), amount: naira }))
      .max(10)
      .default([]),
  })
  .refine(
    (d) =>
      (d.listingType === 'sale' && d.pricePeriod === 'total') ||
      (d.listingType === 'rent' && ['year', 'month'].includes(d.pricePeriod)) ||
      (d.listingType === 'shortlet' && d.pricePeriod === 'night'),
    { message: 'Price period does not match listing type', path: ['pricePeriod'] },
  );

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
    price: d.price,
    price_period: d.pricePeriod,
    agency_fee: d.agencyFee,
    legal_fee: d.legalFee,
    caution_deposit: d.cautionDeposit,
    service_charge: d.serviceCharge,
    other_charges: JSON.stringify(d.otherCharges),
  };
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

router.get('/', async (req, res) => {
  const f = searchSchema.parse(req.query);
  const { whereSql, params } = buildSearchWhere({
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
  });
  const rows = await query(
    `SELECT ${CARD_FIELDS} FROM listings l JOIN users u ON u.id = l.owner_id
     WHERE ${whereSql} ORDER BY featured DESC, ${SORTS[f.sort]} LIMIT ? OFFSET ?`,
    [...params, f.pageSize, (f.page - 1) * f.pageSize],
  );
  const [{ total }] = await query(`SELECT COUNT(*) AS total FROM listings l WHERE ${whereSql}`, params);
  res.json({ listings: rows.map(toCard), total: Number(total), page: f.page, pageSize: f.pageSize });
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
    `SELECT ${CARD_FIELDS}, l.views, l.featured_until, l.authority_note,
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
       u.identity_status AS owner_identity, u.phone AS owner_phone, u.whatsapp AS owner_whatsapp,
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
    whatsapp: req.user ? Boolean(listing.owner_whatsapp) : false,
    stats: await agentStats(listing.owner_id),
  };

  const {
    authority_doc_file, owner_phone, owner_whatsapp, owner_name, owner_business, owner_role, owner_identity, owner_since,
    is_public, ...rest
  } = listing;

  res.json({
    listing: {
      ...rest,
      other_charges: parseJsonArray(rest.other_charges),
      featured: Boolean(rest.featured),
      direct: listing.owner_role === 'landlord' && Number(listing.agency_fee) === 0,
      address: addressVisible ? listing.address : null,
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
  assertNoBlockedPhrases(data.title, data.description);
  const limit = await assertWithinPlanLimit(req.user.id);
  if (!limit.ok) {
    throw new HttpError(402, `Your ${limit.plan} plan allows ${limit.limit} live listings. Upgrade to add more.`);
  }
  const [user] = await query('SELECT identity_status FROM users WHERE id = ?', [req.user.id]);
  const cols = { ...toColumns(data), owner_id: req.user.id };
  const mustVerify = getSettings().listings.requireIdentityToPublish;
  cols.status = user.identity_status === 'verified' || !mustVerify ? 'active' : 'pending_identity';

  const result = await query('INSERT INTO listings SET ?, last_confirmed_at = NOW()', [cols]);
  res.status(201).json({ id: result.insertId, status: cols.status });
});

router.put('/:id', requireAuth, async (req, res) => {
  const listing = await loadOwned(parseId(req.params.id), req.user);
  if (['removed', 'under_review'].includes(listing.status)) {
    throw new HttpError(409, 'This listing is under review and cannot be edited right now');
  }
  const data = listingSchema.parse(req.body);
  assertNoBlockedPhrases(data.title, data.description);
  const cols = toColumns(data);

  // Proof of authority covers one specific property. If the location changes, the old
  // document no longer applies, so the check (verified or pending) starts over.
  const norm = (v) => String(v ?? '').trim().toLowerCase();
  const locationChanged = ['state', 'city', 'area', 'address'].some((k) => norm(cols[k]) !== norm(listing[k]));
  const authorityReset = locationChanged && listing.authority_status !== 'unverified';
  if (authorityReset) {
    Object.assign(cols, { authority_status: 'unverified', authority_doc_file: null, authority_note: null });
  }

  await query('UPDATE listings SET ? WHERE id = ?', [cols, listing.id]);
  res.json({ ok: true, authorityReset });
});

// ---------- Photos ----------
router.post('/:id/images', requireAuth, imageUpload.array('images', 8), async (req, res) => {
  const listing = await loadOwned(parseId(req.params.id), req.user);
  const files = req.files || [];
  if (!files.length) throw new HttpError(400, 'No images uploaded');
  const [{ count }] = await query('SELECT COUNT(*) AS count FROM listing_images WHERE listing_id = ?', [listing.id]);
  const maxPhotos = getSettings().listings.maxPhotos;
  if (Number(count) + files.length > maxPhotos) throw new HttpError(400, `A listing can have at most ${maxPhotos} photos`);

  const values = files.map((f, i) => [listing.id, `/uploads/public/${f.filename}`, Number(count) + i]);
  await query('INSERT INTO listing_images (listing_id, url, position) VALUES ?', [values]);
  const images = await query('SELECT id, url FROM listing_images WHERE listing_id = ? ORDER BY position, id', [listing.id]);
  res.json({ images });
});

router.delete('/:id/images/:imageId', requireAuth, async (req, res) => {
  const listing = await loadOwned(parseId(req.params.id), req.user);
  await query('DELETE FROM listing_images WHERE id = ? AND listing_id = ?', [parseId(req.params.imageId), listing.id]);
  res.json({ ok: true });
});

// ---------- Freshness: "Still available" ----------
router.post('/:id/confirm', requireAuth, async (req, res) => {
  const listing = await loadOwned(parseId(req.params.id), req.user);
  if (!['active', 'stale'].includes(listing.status)) {
    throw new HttpError(409, 'Only live or stale listings can be confirmed as available');
  }
  await query(`UPDATE listings SET status = 'active', last_confirmed_at = NOW() WHERE id = ?`, [listing.id]);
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
  res.json({ ok: true });
});

export default router;
