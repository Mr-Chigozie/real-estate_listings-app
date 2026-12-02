import crypto from 'node:crypto';
import { query } from '../db.js';
import { HttpError } from '../utils.js';
import { notifyDealEvent } from './notifications.js';
import { paymentsLive, refundTransaction } from './paystack.js';
import { getSettings } from './settings.js';

/*
 * Deal escrow: the tenant pays the move-in money for an accepted rental offer through the platform.
 *
 *   pending      created, not paid yet
 *   held         paid; we hold the money and the listing is "under offer"
 *   handed_over  the advertiser confirmed the keys were handed over; the tenant has the review
 *                window (autoReleaseDays) to confirm or raise a problem
 *   released     paid out to the advertiser's earnings
 *   refunded     returned to the tenant
 *   disputed     someone raised a problem; an admin decides
 *   cancelled    abandoned before payment
 *
 * Released when both sides confirm, or when the tenant stays silent through the review window after
 * handover. Refunded when either side cancels before handover, or when the advertiser never hands over
 * within handoverGraceDays of the agreed move-in date (or of payment, if no date was agreed).
 */

// Paystack's local-card charge: 1.5% + ₦100 (the ₦100 is waived under ₦2,500), capped at ₦2,000.
// The tenant pays it on top of the deal amount, and it isn't refunded.
export function processingFee(amount) {
  const fee = Math.ceil(amount * 0.015) + (amount >= 2500 ? 100 : 0);
  return Math.min(fee, 2000);
}

const newReference = () => `DL-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

// Money is "live" in these states: the listing is under offer and can't be paid for again.
export const ACTIVE_DEAL_STATUSES = ['held', 'handed_over', 'disputed'];

export async function activeDealForListing(listingId) {
  const [deal] = await query('SELECT id, status FROM deals WHERE listing_id = ? AND status IN (?) LIMIT 1', [listingId, ACTIVE_DEAL_STATUSES]);
  return deal || null;
}

// Creates (or reuses an unpaid) deal for an accepted rental offer. Returns the deal row.
export async function createPendingDeal(offer, terms) {
  const [existing] = await query('SELECT * FROM deals WHERE offer_id = ?', [offer.id]);
  if (existing) {
    if (existing.status !== 'pending' && existing.status !== 'cancelled') {
      throw new HttpError(409, 'This offer has already been paid for');
    }
    await query(`UPDATE deals SET status = 'pending' WHERE id = ?`, [existing.id]);
    return { ...existing, status: 'pending' };
  }
  const amount = Number(terms.total);
  const percent = getSettings().payments.dealEscrow.commissionPercent;
  const result = await query(
    `INSERT INTO deals (reference, offer_id, listing_id, payer_id, payee_id, amount, items, processing_fee, commission, move_in_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [newReference(), offer.id, offer.listing_id, offer.client_id, offer.owner_id, amount, JSON.stringify(terms.items),
      processingFee(amount), Math.round((amount * percent) / 100), offer.move_in_date || null],
  );
  const [deal] = await query('SELECT * FROM deals WHERE id = ?', [result.insertId]);
  return deal;
}

// Payment succeeded: hold the money and send both sides a receipt.
export async function markDealHeld(dealId, paymentId) {
  const result = await query(
    `UPDATE deals SET status = 'held', held_at = NOW(), payment_id = ? WHERE id = ? AND status IN ('pending','cancelled')`,
    [paymentId, dealId],
  );
  if (result.affectedRows) notifyDealEvent(dealId, 'paid');
}

export async function getDeal(id) {
  const [deal] = await query('SELECT * FROM deals WHERE id = ?', [id]);
  return deal || null;
}

// Each step only moves a deal out of the listed states, so two actions at once can't both succeed.
export async function releaseDeal(dealId, outcome, from = ['handed_over', 'disputed']) {
  const result = await query(
    `UPDATE deals SET status = 'released', outcome = ?, settled_at = NOW(), release_after = NULL WHERE id = ? AND status IN (?)`,
    [outcome, dealId, from],
  );
  if (!result.affectedRows) return false;
  // The property is let: close the listing so nobody else enquires.
  const deal = await getDeal(dealId);
  await query(`UPDATE listings SET status = 'let', featured_until = NULL WHERE id = ? AND status IN ('active','stale')`, [deal.listing_id]);
  notifyDealEvent(dealId, 'released');
  return true;
}

export async function refundDeal(dealId, outcome, from = ['held', 'handed_over', 'disputed']) {
  const deal = await getDeal(dealId);
  if (!deal || !from.includes(deal.status)) return false;
  // Send the money back first; only record the refund once Paystack has accepted it.
  if (deal.payment_id) {
    const [payment] = await query('SELECT reference, provider FROM payments WHERE id = ?', [deal.payment_id]);
    if (payment?.provider === 'paystack') {
      if (!paymentsLive) throw new HttpError(503, 'Paystack is not configured, so this payment cannot be refunded yet');
      await refundTransaction(payment.reference, Number(deal.amount));
    }
  }
  const result = await query(
    `UPDATE deals SET status = 'refunded', outcome = ?, settled_at = NOW(), release_after = NULL WHERE id = ? AND status IN (?)`,
    [outcome, deal.id, from],
  );
  if (result.affectedRows) notifyDealEvent(dealId, 'refunded');
  return result.affectedRows === 1;
}

// Advertiser confirms the keys were handed over. Releases at once if the tenant already confirmed.
export async function confirmHandover(deal) {
  const days = getSettings().payments.dealEscrow.autoReleaseDays;
  const result = await query(
    `UPDATE deals SET status = 'handed_over', handed_over_at = NOW(), release_after = NOW() + INTERVAL ? DAY WHERE id = ? AND status = 'held'`,
    [days, deal.id],
  );
  if (!result.affectedRows) throw new HttpError(409, 'Handover can only be confirmed while the payment is held');
  if (deal.payer_confirmed_at) return releaseDeal(deal.id, 'Both parties confirmed the handover', ['handed_over']);
  notifyDealEvent(deal.id, 'handed_over');
  return false;
}

// Tenant confirms they moved in. Releases at once if the advertiser already confirmed handover.
export async function confirmMoveIn(deal) {
  if (!['held', 'handed_over'].includes(deal.status)) throw new HttpError(409, 'This payment has already been settled');
  await query('UPDATE deals SET payer_confirmed_at = COALESCE(payer_confirmed_at, NOW()) WHERE id = ?', [deal.id]);
  if (deal.status === 'handed_over') return releaseDeal(deal.id, 'Both parties confirmed the handover', ['handed_over']);
  return false;
}

// Advertiser's earnings from released deals, minus commission.
export async function dealEarnings(userId) {
  const [row] = await query(
    `SELECT
       (SELECT COALESCE(SUM(amount - commission), 0) FROM deals WHERE payee_id = ? AND status = 'released') AS earned,
       (SELECT COALESCE(SUM(amount - commission), 0) FROM deals WHERE payee_id = ? AND status IN ('held','handed_over','disputed')) AS on_hold`,
    [userId, userId],
  );
  return { earned: Number(row.earned), onHold: Number(row.on_hold) };
}

// Scheduled sweep (hourly locally, daily on Vercel).
export async function runDealSweep() {
  const settled = { released: 0, refunded: 0, cancelled: 0 };
  const { handoverGraceDays } = getSettings().payments.dealEscrow;

  // The tenant didn't raise a problem within the review window after handover.
  const due = await query(`SELECT id FROM deals WHERE status = 'handed_over' AND release_after <= NOW()`);
  for (const d of due) if (await releaseDeal(d.id, 'Released automatically: no problem raised after handover', ['handed_over'])) settled.released += 1;

  // The advertiser never handed over: refund the tenant.
  const overdue = await query(
    `SELECT id FROM deals WHERE status = 'held'
       AND COALESCE(move_in_date, DATE(held_at)) < CURDATE() - INTERVAL ? DAY`,
    [handoverGraceDays],
  );
  for (const d of overdue) {
    try {
      if (await refundDeal(d.id, 'The advertiser did not confirm the handover in time', ['held'])) settled.refunded += 1;
    } catch (err) {
      console.error('[deals] refund failed for deal', d.id, err.message);
    }
  }

  // Unpaid deals older than a day are dropped, so the offer can be paid for again.
  const abandoned = await query(`UPDATE deals SET status = 'cancelled' WHERE status = 'pending' AND created_at < NOW() - INTERVAL 1 DAY`);
  settled.cancelled = abandoned.affectedRows;
  return settled;
}
