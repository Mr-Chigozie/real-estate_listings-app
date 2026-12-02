import crypto from 'node:crypto';
import { query } from '../db.js';
import { HttpError } from '../utils.js';
import { notifyInspectionFeeSettled, notifyInspectionRequested } from './notifications.js';
import { paymentsLive, refundTransaction } from './paystack.js';
import { getSettings } from './settings.js';

/*
 * Inspection-fee escrow.
 *
 *   pending   renter hasn't paid yet (the advertiser doesn't see the request)
 *   held      paid; the platform holds the money
 *   released  the advertiser earned it (added to their Earnings balance)
 *   refunded  returned to the renter
 *   disputed  the renter contested a release; an admin decides
 *
 * Released when: the renter enters the advertiser's check-in code at the property, taps
 * "Release fee", or doesn't dispute within autoReleaseHours of the advertiser marking the
 * inspection done or the renter as a no-show. Refunded when: the advertiser declines, the renter
 * cancels before the advertiser confirms or at least 24 hours ahead, or the advertiser never acts.
 */

export const MAX_CHECKIN_ATTEMPTS = 5;

const newCheckinCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');

export async function createPendingFee({ inspectionId, payerId, payeeId, amount }) {
  const percent = getSettings().payments.inspectionFees.platformPercent;
  await query(
    `INSERT INTO inspection_fees (inspection_id, payer_id, payee_id, amount, platform_fee, checkin_code)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [inspectionId, payerId, payeeId, amount, Math.round((amount * percent) / 100), newCheckinCode()],
  );
}

// Called when the renter's payment succeeds. Only now does the advertiser see the request.
export async function markFeeHeld(inspectionId, paymentId) {
  const result = await query(
    `UPDATE inspection_fees SET status = 'held', held_at = NOW(), payment_id = ?
     WHERE inspection_id = ? AND status = 'pending'`,
    [paymentId, inspectionId],
  );
  if (result.affectedRows) notifyInspectionRequested(inspectionId);
}

export async function getFee(inspectionId) {
  const [fee] = await query('SELECT * FROM inspection_fees WHERE inspection_id = ?', [inspectionId]);
  return fee || null;
}

// Each settle step only moves a fee out of the states listed, so two at once can't both succeed.
export async function releaseFee(inspectionId, outcome, from = ['held', 'disputed']) {
  const result = await query(
    `UPDATE inspection_fees SET status = 'released', outcome = ?, settled_at = NOW(), release_after = NULL
     WHERE inspection_id = ? AND status IN (?)`,
    [outcome, inspectionId, from],
  );
  if (result.affectedRows) notifyInspectionFeeSettled(inspectionId);
  return result.affectedRows === 1;
}

export async function refundFee(inspectionId, outcome, from = ['held', 'disputed']) {
  const fee = await getFee(inspectionId);
  if (!fee || !from.includes(fee.status)) return false;
  // Send the money back first; only record the refund once Paystack has accepted it.
  if (fee.payment_id) {
    const [payment] = await query('SELECT reference, provider FROM payments WHERE id = ?', [fee.payment_id]);
    if (payment?.provider === 'paystack') {
      if (!paymentsLive) throw new HttpError(503, 'Paystack is not configured, so this fee cannot be refunded yet');
      await refundTransaction(payment.reference, fee.amount);
    }
  }
  const result = await query(
    `UPDATE inspection_fees SET status = 'refunded', outcome = ?, settled_at = NOW(), release_after = NULL
     WHERE id = ? AND status IN (?)`,
    [outcome, fee.id, from],
  );
  if (result.affectedRows) notifyInspectionFeeSettled(inspectionId);
  return result.affectedRows === 1;
}

// Advertiser marked the inspection done (or the renter a no-show): release later unless disputed.
async function scheduleRelease(inspectionId) {
  const hours = getSettings().payments.inspectionFees.autoReleaseHours;
  await query(
    `UPDATE inspection_fees SET release_after = NOW() + INTERVAL ? HOUR WHERE inspection_id = ? AND status = 'held'`,
    [hours, inspectionId],
  );
}

// Keeps the fee in step with the inspection. `previous` is the inspection status before the change.
export async function onInspectionStatusChange(inspection, previous, status) {
  const fee = await getFee(inspection.id);
  if (!fee || fee.status !== 'held') return;
  if (status === 'declined') {
    await refundFee(inspection.id, 'The advertiser declined the inspection');
  } else if (status === 'cancelled') {
    const hoursAhead = (new Date(`${inspection.preferred_date}T09:00:00`) - Date.now()) / 3_600_000;
    if (previous === 'requested' || hoursAhead >= 24) await refundFee(inspection.id, 'Cancelled by the visitor in good time');
    else await releaseFee(inspection.id, 'Cancelled by the visitor less than 24 hours before');
  } else if (status === 'completed' || status === 'no_show') {
    await scheduleRelease(inspection.id);
  }
}

// Advertiser earnings: released inspection fees and deal payments (minus the platform's share),
// minus payouts requested or paid.
export async function earningsBalance(userId) {
  const [row] = await query(
    `SELECT
       (SELECT COALESCE(SUM(amount - platform_fee), 0) FROM inspection_fees WHERE payee_id = ? AND status = 'released')
       + (SELECT COALESCE(SUM(amount - commission), 0) FROM deals WHERE payee_id = ? AND status = 'released') AS earned,
       (SELECT COALESCE(SUM(amount - platform_fee), 0) FROM inspection_fees WHERE payee_id = ? AND status IN ('held','disputed'))
       + (SELECT COALESCE(SUM(amount - commission), 0) FROM deals WHERE payee_id = ? AND status IN ('held','handed_over','disputed')) AS on_hold,
       (SELECT COALESCE(SUM(amount), 0) FROM payouts WHERE user_id = ? AND status IN ('requested','paid')) AS withdrawn`,
    [userId, userId, userId, userId, userId],
  );
  const earned = Number(row.earned);
  const withdrawn = Number(row.withdrawn);
  return { earned, onHold: Number(row.on_hold), withdrawn, available: earned - withdrawn };
}

// Scheduled sweep (hourly locally, daily on Vercel): settle fees nobody acted on.
export async function runInspectionFeeSweep() {
  const settled = { released: 0, refunded: 0, abandoned: 0 };

  // Undisputed after the waiting period: the advertiser earns it.
  const due = await query(`SELECT inspection_id FROM inspection_fees WHERE status = 'held' AND release_after <= NOW()`);
  for (const f of due) if (await releaseFee(f.inspection_id, 'Released automatically: not disputed', ['held'])) settled.released += 1;

  // The advertiser never answered the request, or never marked a confirmed inspection as done.
  const ignored = await query(
    `SELECT f.inspection_id, i.status FROM inspection_fees f JOIN inspections i ON i.id = f.inspection_id
     WHERE f.status = 'held' AND f.release_after IS NULL
       AND ((i.status = 'requested' AND i.preferred_date < CURDATE() - INTERVAL 2 DAY)
         OR (i.status = 'confirmed' AND i.preferred_date < CURDATE() - INTERVAL 3 DAY))`,
  );
  for (const f of ignored) {
    const reason = f.status === 'requested' ? 'The advertiser did not respond' : 'The inspection was never marked as done';
    try {
      if (await refundFee(f.inspection_id, reason, ['held'])) {
        settled.refunded += 1;
        await query(`UPDATE inspections SET status = 'cancelled' WHERE id = ? AND status IN ('requested','confirmed')`, [f.inspection_id]);
      }
    } catch (err) {
      console.error('[inspection fees] refund failed for inspection', f.inspection_id, err.message);
    }
  }

  // Requests whose fee was never paid within a day are dropped.
  const abandoned = await query(
    `UPDATE inspections i JOIN inspection_fees f ON f.inspection_id = i.id
     SET i.status = 'cancelled'
     WHERE f.status = 'pending' AND f.created_at < NOW() - INTERVAL 1 DAY AND i.status = 'requested'`,
  );
  settled.abandoned = abandoned.affectedRows;
  return settled;
}
