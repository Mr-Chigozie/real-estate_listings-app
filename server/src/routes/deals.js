import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import {
  activeDealForListing, confirmHandover, confirmMoveIn, createPendingDeal, getDeal, refundDeal,
} from '../services/deals.js';
import { notifyDealEvent } from '../services/notifications.js';
import { assertFeature } from '../services/settings.js';
import { HttpError, parseId } from '../utils.js';
import { createPayment } from './payments.js';

// Deal escrow: pay the move-in money for an accepted rental offer, held until both sides confirm.
const router = Router();
router.use(requireAuth);

const startSchema = z.object({ offerId: z.coerce.number().int().positive() });

router.post('/', async (req, res) => {
  assertFeature('dealEscrow', 'Secure payments are not available at the moment');
  const { offerId } = startSchema.parse(req.body);
  const [offer] = await query(
    `SELECT o.*, l.listing_type, l.status AS listing_status FROM offers o JOIN listings l ON l.id = o.listing_id WHERE o.id = ?`,
    [offerId],
  );
  if (!offer || offer.client_id !== req.user.id) throw new HttpError(404, 'Offer not found');
  if (offer.status !== 'accepted') throw new HttpError(409, 'You can pay once your offer has been accepted');
  if (offer.listing_type !== 'rent') throw new HttpError(400, 'Secure payment is available for rentals');
  if (!['active', 'stale'].includes(offer.listing_status)) throw new HttpError(409, 'This property is no longer available');
  const active = await activeDealForListing(offer.listing_id);
  if (active) throw new HttpError(409, 'Someone has already paid for this property, so it is under offer');

  const deal = await createPendingDeal(offer, JSON.parse(offer.terms_snapshot));
  const payment = await createPayment({
    userId: req.user.id, purpose: 'deal', plan: 'deal', amount: Number(deal.amount) + deal.processing_fee,
    listingId: offer.listing_id, dealId: deal.id,
  });
  res.status(201).json({ deal: { id: deal.id, reference: deal.reference }, payment });
});

const DEAL_FIELDS = `d.id, d.reference, d.offer_id, d.listing_id, d.payer_id, d.payee_id, d.amount, d.processing_fee, d.commission,
  d.move_in_date, d.status, d.handed_over_at, d.payer_confirmed_at, d.release_after, d.dispute_note, d.dispute_by, d.outcome,
  d.created_at, d.held_at, d.settled_at, l.title AS listing_title, l.area, l.city`;

// Both sides: deals I'm paying for, and deals on my listings. Unpaid ones are only shown to the payer.
router.get('/mine', async (req, res) => {
  const paying = await query(
    `SELECT ${DEAL_FIELDS}, u.name AS other_name FROM deals d JOIN listings l ON l.id = d.listing_id JOIN users u ON u.id = d.payee_id
     WHERE d.payer_id = ? AND d.status <> 'cancelled' ORDER BY d.id DESC`,
    [req.user.id],
  );
  const receiving = await query(
    `SELECT ${DEAL_FIELDS}, u.name AS other_name FROM deals d JOIN listings l ON l.id = d.listing_id JOIN users u ON u.id = d.payer_id
     WHERE d.payee_id = ? AND d.status NOT IN ('pending','cancelled') ORDER BY d.id DESC`,
    [req.user.id],
  );
  res.json({ paying, receiving });
});

async function loadForParty(id, userId) {
  const deal = await getDeal(id);
  if (!deal || (deal.payer_id !== userId && deal.payee_id !== userId)) throw new HttpError(404, 'Payment not found');
  return deal;
}

// Receipt: both parties, the listing and the itemised amount.
router.get('/:id', async (req, res) => {
  const deal = await loadForParty(parseId(req.params.id), req.user.id);
  if (deal.status === 'pending' && deal.payee_id === req.user.id) throw new HttpError(404, 'Payment not found');
  const [listing] = await query('SELECT id, title, address, area, city, state FROM listings WHERE id = ?', [deal.listing_id]);
  const party = async (id) => (await query('SELECT id, name, business_name, email, phone, role FROM users WHERE id = ?', [id]))[0];
  const [payment] = deal.payment_id ? await query('SELECT reference, paid_at FROM payments WHERE id = ?', [deal.payment_id]) : [null];
  const { items, ...rest } = deal;
  res.json({
    deal: { ...rest, items: JSON.parse(items) },
    listing,
    payer: await party(deal.payer_id),
    payee: await party(deal.payee_id),
    payment: payment || null,
  });
});

router.post('/:id/handover', async (req, res) => {
  const deal = await loadForParty(parseId(req.params.id), req.user.id);
  if (deal.payee_id !== req.user.id) throw new HttpError(403, 'Only the advertiser confirms the handover');
  const released = await confirmHandover(deal);
  res.json({ ok: true, released });
});

router.post('/:id/confirm', async (req, res) => {
  const deal = await loadForParty(parseId(req.params.id), req.user.id);
  if (deal.payer_id !== req.user.id) throw new HttpError(403, 'Only the tenant confirms moving in');
  const released = await confirmMoveIn(deal);
  res.json({ ok: true, released });
});

const disputeSchema = z.object({ note: z.string().trim().min(10, 'Tell us what went wrong (at least 10 characters)').max(1000) });

// Either side can raise a problem while the money is held; it then waits for an admin.
router.post('/:id/dispute', async (req, res) => {
  const deal = await loadForParty(parseId(req.params.id), req.user.id);
  const { note } = disputeSchema.parse(req.body);
  const result = await query(
    `UPDATE deals SET status = 'disputed', dispute_by = ?, dispute_note = ?, release_after = NULL WHERE id = ? AND status IN ('held','handed_over')`,
    [req.user.id, note, deal.id],
  );
  if (!result.affectedRows) throw new HttpError(409, 'A problem can only be raised while the payment is held');
  notifyDealEvent(deal.id, 'disputed');
  res.json({ ok: true });
});

// Before the handover, either side can call the deal off and the tenant is refunded in full.
router.post('/:id/cancel', async (req, res) => {
  const deal = await loadForParty(parseId(req.params.id), req.user.id);
  if (deal.status === 'pending') {
    await query(`UPDATE deals SET status = 'cancelled' WHERE id = ? AND status = 'pending'`, [deal.id]);
    return res.json({ ok: true });
  }
  const by = deal.payer_id === req.user.id ? 'the tenant' : 'the advertiser';
  if (!(await refundDeal(deal.id, `Cancelled by ${by} before the handover`, ['held']))) {
    throw new HttpError(409, 'After the handover the deal can’t be cancelled. Raise a problem instead.');
  }
  res.json({ ok: true });
});

export default router;
