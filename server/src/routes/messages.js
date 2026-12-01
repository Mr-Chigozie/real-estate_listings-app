import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { notifyNewMessage } from '../services/notifications.js';
import { expireStaleOffers } from './offers.js';
import { assertNoBlockedPhrases } from '../services/settings.js';
import { HttpError } from '../utils.js';

const router = Router();
router.use(requireAuth);

router.get('/threads', async (req, res) => {
  const me = req.user.id;
  const threads = await query(
    `SELECT t.listing_id, t.other_id, t.last_at, t.unread, u.name AS other_name, l.title AS listing_title
     FROM (
       SELECT m.listing_id, IF(m.sender_id = ?, m.recipient_id, m.sender_id) AS other_id,
              MAX(m.created_at) AS last_at, SUM(m.recipient_id = ? AND m.read_at IS NULL) AS unread
       FROM messages m WHERE m.sender_id = ? OR m.recipient_id = ?
       GROUP BY m.listing_id, other_id
     ) t
     JOIN users u ON u.id = t.other_id
     JOIN listings l ON l.id = t.listing_id
     ORDER BY t.last_at DESC`,
    [me, me, me, me],
  );
  res.json({ threads: threads.map((t) => ({ ...t, unread: Number(t.unread) })) });
});

router.get('/unread-count', async (req, res) => {
  const [{ count }] = await query('SELECT COUNT(*) AS count FROM messages WHERE recipient_id = ? AND read_at IS NULL', [req.user.id]);
  res.json({ count: Number(count) });
});

const threadSchema = z.object({
  listingId: z.coerce.number().int().positive(),
  with: z.coerce.number().int().positive(),
});

router.get('/thread', async (req, res) => {
  const { listingId, with: otherId } = threadSchema.parse(req.query);
  const me = req.user.id;
  await expireStaleOffers();
  const rows = await query(
    `SELECT m.id, m.sender_id, m.recipient_id, m.body, m.read_at, m.created_at, m.offer_id,
       o.reference AS offer_reference, o.sender_id AS offer_sender_id, o.amount AS offer_amount, o.status AS offer_status,
       o.move_in_date AS offer_move_in_date, o.lease_months AS offer_lease_months, o.conditions AS offer_conditions,
       o.expires_at AS offer_expires_at
     FROM messages m LEFT JOIN offers o ON o.id = m.offer_id
     WHERE m.listing_id = ? AND ((m.sender_id = ? AND m.recipient_id = ?) OR (m.sender_id = ? AND m.recipient_id = ?))
     ORDER BY m.created_at ASC, m.id ASC`,
    [listingId, me, otherId, otherId, me],
  );
  // Messages that record an offer carry its current state, so the chat can show it as a card.
  const messages = rows.map(({ offer_reference, offer_sender_id, offer_amount, offer_status, offer_move_in_date, offer_lease_months, offer_conditions, offer_expires_at, ...m }) => ({
    ...m,
    offer: m.offer_id ? {
      id: m.offer_id, reference: offer_reference, senderId: offer_sender_id, amount: Number(offer_amount), status: offer_status,
      moveInDate: offer_move_in_date, leaseMonths: offer_lease_months, conditions: offer_conditions, expiresAt: offer_expires_at,
    } : null,
  }));
  await query(
    'UPDATE messages SET read_at = NOW() WHERE listing_id = ? AND sender_id = ? AND recipient_id = ? AND read_at IS NULL',
    [listingId, otherId, me],
  );
  const [other] = await query('SELECT id, name FROM users WHERE id = ?', [otherId]);
  const [listing] = await query('SELECT id, title, owner_id, listing_type, price, price_period FROM listings WHERE id = ?', [listingId]);
  res.json({ messages, other: other || null, listing: listing || null });
});

const sendSchema = z.object({
  listingId: z.coerce.number().int().positive(),
  recipientId: z.coerce.number().int().positive().optional(),
  body: z.string().trim().min(1).max(2000),
});

router.post('/', async (req, res) => {
  const data = sendSchema.parse(req.body);
  assertNoBlockedPhrases(data.body);
  const me = req.user.id;
  const [listing] = await query('SELECT id, owner_id, status FROM listings WHERE id = ?', [data.listingId]);
  if (!listing) throw new HttpError(404, 'Listing not found');

  let recipientId;
  if (listing.owner_id !== me) {
    // Enquirer -> advertiser. Only allowed while the listing is live.
    if (!['active', 'stale'].includes(listing.status)) throw new HttpError(409, 'This listing is no longer accepting enquiries');
    recipientId = listing.owner_id;
  } else {
    // Advertiser may only reply to people who have already enquired (no cold outreach).
    if (!data.recipientId) throw new HttpError(400, 'Recipient is required');
    const prior = await query('SELECT id FROM messages WHERE listing_id = ? AND sender_id = ? AND recipient_id = ? LIMIT 1', [
      listing.id, data.recipientId, me,
    ]);
    if (!prior.length) throw new HttpError(403, 'You can only reply to people who contacted you about this listing');
    recipientId = data.recipientId;
  }

  const result = await query('INSERT INTO messages (listing_id, sender_id, recipient_id, body) VALUES (?, ?, ?, ?)', [
    listing.id, me, recipientId, data.body,
  ]);
  notifyNewMessage({ listingId: listing.id, senderId: me, recipientId });
  res.status(201).json({ id: result.insertId, recipientId });
});

export default router;
