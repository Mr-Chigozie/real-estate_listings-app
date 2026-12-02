import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { activeDealForListing } from '../services/deals.js';
import { publicWhere } from '../services/listings.js';
import { notifyNewMessage } from '../services/notifications.js';
import { assertFeature, assertNoBlockedPhrases } from '../services/settings.js';
import { HttpError, moveInCost, naira, parseId } from '../utils.js';

// Formal offers inside the chat. Each step also posts a chat message linked to the offer, so the
// conversation shows it as a card and the usual new-message email goes out.
const router = Router();
router.use(requireAuth);

const OFFER_DAYS = 7;
const PERIOD_WORDS = { year: ' a year', month: ' a month', night: ' a night', total: '' };

const newReference = () => `OFR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

export async function expireStaleOffers() {
  await query(`UPDATE offers SET status = 'expired' WHERE status = 'pending' AND expires_at < NOW()`);
}

const terms = {
  amount: z.coerce.number().int().positive('Enter an amount'),
  moveInDate: z.preprocess((v) => (v === '' ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  leaseMonths: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.coerce.number().int().min(1).max(120).optional()),
  conditions: z.string().trim().max(1000).optional(),
};

function checkTerms(data, listing) {
  if (data.moveInDate) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (new Date(`${data.moveInDate}T00:00:00`) < today) throw new HttpError(400, 'Pick a move-in date from today onwards');
  }
  if (data.leaseMonths && listing.listing_type !== 'rent') throw new HttpError(400, 'A lease length only applies to rentals');
  if (data.conditions) assertNoBlockedPhrases(data.conditions);
}

async function postOfferMessage(offer, senderId, body) {
  const recipientId = senderId === offer.client_id ? offer.owner_id : offer.client_id;
  await query('INSERT INTO messages (listing_id, sender_id, recipient_id, body, offer_id) VALUES (?, ?, ?, ?, ?)', [
    offer.listing_id, senderId, recipientId, body, offer.id,
  ]);
  notifyNewMessage({ listingId: offer.listing_id, senderId, recipientId });
}

async function insertOffer({ listing, clientId, senderId, parentId = null, data }) {
  const result = await query(
    `INSERT INTO offers (reference, listing_id, client_id, owner_id, sender_id, parent_id, amount, move_in_date, lease_months, conditions, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW() + INTERVAL ? DAY)`,
    [newReference(), listing.id, clientId, listing.owner_id, senderId, parentId, data.amount, data.moveInDate || null,
      data.leaseMonths || null, data.conditions || null, OFFER_DAYS],
  );
  const [offer] = await query('SELECT * FROM offers WHERE id = ?', [result.insertId]);
  return offer;
}

const createSchema = z.object({ listingId: z.coerce.number().int().positive(), ...terms });

router.post('/', async (req, res) => {
  assertFeature('offers', 'Offers are turned off at the moment');
  const data = createSchema.parse(req.body);
  const [listing] = await query(
    `SELECT l.id, l.owner_id, l.listing_type, l.price_period FROM listings l WHERE l.id = ? AND ${publicWhere()}`,
    [data.listingId],
  );
  if (!listing) throw new HttpError(404, 'This listing is no longer available');
  if (listing.owner_id === req.user.id) throw new HttpError(400, 'You can’t make an offer on your own listing');
  if (await activeDealForListing(listing.id)) throw new HttpError(409, 'This property is under offer: someone has already paid for it');
  checkTerms(data, listing);

  await expireStaleOffers();
  const [waiting] = await query(
    `SELECT id FROM offers WHERE listing_id = ? AND client_id = ? AND status = 'pending'`,
    [listing.id, req.user.id],
  );
  if (waiting) throw new HttpError(409, 'There’s already an offer waiting for a reply in this conversation');

  const offer = await insertOffer({ listing, clientId: req.user.id, senderId: req.user.id, data });
  await postOfferMessage(offer, req.user.id, `Made an offer: ${naira(offer.amount)}${PERIOD_WORDS[listing.price_period]}`);
  res.status(201).json({ offer });
});

async function loadOffer(id, userId) {
  await expireStaleOffers();
  const [offer] = await query(
    `SELECT o.*, l.listing_type, l.price_period FROM offers o JOIN listings l ON l.id = o.listing_id WHERE o.id = ?`,
    [id],
  );
  if (!offer || (offer.client_id !== userId && offer.owner_id !== userId)) throw new HttpError(404, 'Offer not found');
  return offer;
}

const respondSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('accept') }),
  z.object({ action: z.literal('decline') }),
  z.object({ action: z.literal('counter'), ...terms }),
]);

router.post('/:id/respond', async (req, res) => {
  const offer = await loadOffer(parseId(req.params.id), req.user.id);
  const data = respondSchema.parse(req.body);
  if (offer.status !== 'pending') throw new HttpError(409, `This offer is ${offer.status} and can’t be answered`);
  if (offer.sender_id === req.user.id) throw new HttpError(403, 'Wait for the other person to answer your offer');

  const per = PERIOD_WORDS[offer.price_period];
  if (data.action === 'accept') {
    // Lock in the price and fees as accepted, so the letter can't change if the listing is edited.
    const [listing] = await query('SELECT * FROM listings WHERE id = ?', [offer.listing_id]);
    const snapshot = { ...moveInCost({ ...listing, price: offer.amount }), pricePeriod: listing.price_period, askingPrice: Number(listing.price) };
    const result = await query(
      `UPDATE offers SET status = 'accepted', responded_at = NOW(), terms_snapshot = ? WHERE id = ? AND status = 'pending'`,
      [JSON.stringify(snapshot), offer.id],
    );
    if (!result.affectedRows) throw new HttpError(409, 'This offer has just changed. Refresh and try again.');
    await postOfferMessage(offer, req.user.id, `Accepted the offer of ${naira(offer.amount)}${per}`);
    return res.json({ ok: true });
  }

  if (data.action === 'decline') {
    const result = await query(`UPDATE offers SET status = 'declined', responded_at = NOW() WHERE id = ? AND status = 'pending'`, [offer.id]);
    if (!result.affectedRows) throw new HttpError(409, 'This offer has just changed. Refresh and try again.');
    await postOfferMessage(offer, req.user.id, `Declined the offer of ${naira(offer.amount)}${per}`);
    return res.json({ ok: true });
  }

  checkTerms(data, offer);
  const result = await query(`UPDATE offers SET status = 'countered', responded_at = NOW() WHERE id = ? AND status = 'pending'`, [offer.id]);
  if (!result.affectedRows) throw new HttpError(409, 'This offer has just changed. Refresh and try again.');
  const counter = await insertOffer({
    listing: { id: offer.listing_id, owner_id: offer.owner_id }, clientId: offer.client_id, senderId: req.user.id, parentId: offer.id, data,
  });
  await postOfferMessage(counter, req.user.id, `Counter-offer: ${naira(counter.amount)}${per}`);
  res.status(201).json({ offer: counter });
});

router.post('/:id/withdraw', async (req, res) => {
  const offer = await loadOffer(parseId(req.params.id), req.user.id);
  if (offer.sender_id !== req.user.id) throw new HttpError(403, 'Only the person who made this offer can withdraw it');
  const result = await query(`UPDATE offers SET status = 'withdrawn', responded_at = NOW() WHERE id = ? AND status = 'pending'`, [offer.id]);
  if (!result.affectedRows) throw new HttpError(409, `This offer is ${offer.status} and can’t be withdrawn`);
  await postOfferMessage(offer, req.user.id, `Withdrew the offer of ${naira(offer.amount)}${PERIOD_WORDS[offer.price_period]}`);
  res.json({ ok: true });
});

// One offer with both parties' details, for the printable offer letter.
router.get('/:id', async (req, res) => {
  const offer = await loadOffer(parseId(req.params.id), req.user.id);
  const [listing] = await query(
    `SELECT id, title, listing_type, property_type, bedrooms, area, city, state, address, price, price_period, title_document
     FROM listings WHERE id = ?`,
    [offer.listing_id],
  );
  const party = async (id) => (await query('SELECT id, name, business_name, email, phone, role FROM users WHERE id = ?', [id]))[0];
  const { listing_type, price_period, terms_snapshot, ...rest } = offer;
  res.json({
    offer: { ...rest, terms: terms_snapshot ? JSON.parse(terms_snapshot) : null },
    // The exact address is only shared once the offer is accepted.
    listing: { ...listing, address: offer.status === 'accepted' ? listing.address : null },
    client: await party(offer.client_id),
    owner: await party(offer.owner_id),
  });
});

export default router;
