// Admin: inspection-fee escrow (disputes) and advertiser payouts.
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { refundDeal, releaseDeal } from '../services/deals.js';
import { refundFee, releaseFee } from '../services/inspectionFees.js';
import { HttpError, parseId } from '../utils.js';

const router = Router();
router.use(requireRole('admin'));

router.get('/inspection-fees', async (_req, res) => {
  const [summary] = await query(
    `SELECT
       COALESCE(SUM(IF(status = 'held', amount, 0)), 0) AS held,
       COALESCE(SUM(IF(status = 'disputed', amount, 0)), 0) AS disputed,
       COALESCE(SUM(IF(status = 'released', amount, 0)), 0) AS released,
       COALESCE(SUM(IF(status = 'refunded', amount, 0)), 0) AS refunded,
       COALESCE(SUM(IF(status = 'released', platform_fee, 0)), 0) AS platform_earned,
       (SELECT COALESCE(SUM(amount), 0) FROM payouts WHERE status = 'requested') AS payouts_requested
     FROM inspection_fees`,
  );
  const disputes = await query(
    `SELECT f.inspection_id, f.amount, f.dispute_note, f.held_at, i.status AS inspection_status, i.preferred_date,
       i.mode, i.advertiser_note, l.id AS listing_id, l.title AS listing_title,
       p.name AS visitor_name, p.email AS visitor_email, a.id AS advertiser_id, a.name AS advertiser_name
     FROM inspection_fees f JOIN inspections i ON i.id = f.inspection_id JOIN listings l ON l.id = i.listing_id
     JOIN users p ON p.id = f.payer_id JOIN users a ON a.id = f.payee_id
     WHERE f.status = 'disputed' ORDER BY f.id ASC`,
  );
  const payouts = await query(
    `SELECT po.*, u.name AS user_name, u.email AS user_email, u.identity_status
     FROM payouts po JOIN users u ON u.id = po.user_id
     WHERE po.status = 'requested' ORDER BY po.id ASC`,
  );
  res.json({
    summary: Object.fromEntries(Object.entries(summary).map(([k, v]) => [k, Number(v)])),
    disputes,
    payouts,
  });
});

const resolveSchema = z.object({
  decision: z.enum(['release', 'refund']),
  note: z.string().trim().min(5, 'Add a short reason (shown to both sides)').max(160),
});

router.post('/inspection-fees/:inspectionId/resolve', async (req, res) => {
  const inspectionId = parseId(req.params.inspectionId);
  const { decision, note } = resolveSchema.parse(req.body);
  const outcome = `Decided by our team: ${note}`;
  const done = decision === 'release'
    ? await releaseFee(inspectionId, outcome, ['disputed'])
    : await refundFee(inspectionId, outcome, ['disputed']);
  if (!done) throw new HttpError(409, 'This fee is no longer in dispute');
  await audit(req.user.id, `inspection_fee.${decision}`, `inspection #${inspectionId}`, note);
  res.json({ ok: true });
});

const payoutSchema = z.object({
  status: z.enum(['paid', 'rejected']),
  reference: z.string().trim().max(80).optional(),
  note: z.string().trim().max(255).optional(),
}).refine((d) => d.status !== 'paid' || d.reference, { message: 'Enter the bank transfer reference', path: ['reference'] })
  .refine((d) => d.status !== 'rejected' || d.note, { message: 'Say why it was rejected (shown to the advertiser)', path: ['note'] });

// Admins pay out by bank transfer, then record it here. Rejecting returns the amount to the balance.
router.post('/payouts/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const data = payoutSchema.parse(req.body);
  const result = await query(
    `UPDATE payouts SET status = ?, reference = ?, note = ?, processed_at = NOW(), processed_by = ? WHERE id = ? AND status = 'requested'`,
    [data.status, data.reference || null, data.note || null, req.user.id, id],
  );
  if (!result.affectedRows) throw new HttpError(409, 'This payout has already been processed');
  await audit(req.user.id, `payout.${data.status}`, `payout #${id}`, data.reference || data.note);
  res.json({ ok: true });
});

// ---------- Deal escrow ----------

router.get('/deals', async (_req, res) => {
  const [summary] = await query(
    `SELECT
       COALESCE(SUM(IF(status IN ('held','handed_over'), amount, 0)), 0) AS held,
       COALESCE(SUM(IF(status = 'disputed', amount, 0)), 0) AS disputed,
       COALESCE(SUM(IF(status = 'released', amount, 0)), 0) AS released,
       COALESCE(SUM(IF(status = 'refunded', amount, 0)), 0) AS refunded,
       COALESCE(SUM(IF(status = 'released', commission, 0)), 0) AS commission_earned,
       SUM(status IN ('held','handed_over')) AS active_count
     FROM deals`,
  );
  const disputes = await query(
    `SELECT d.id, d.reference, d.amount, d.status, d.dispute_note, d.dispute_by, d.handed_over_at, d.payer_confirmed_at, d.held_at,
       d.move_in_date, l.id AS listing_id, l.title AS listing_title,
       p.id AS payer_id, p.name AS payer_name, p.email AS payer_email, a.id AS payee_id, a.name AS payee_name, a.email AS payee_email
     FROM deals d JOIN listings l ON l.id = d.listing_id JOIN users p ON p.id = d.payer_id JOIN users a ON a.id = d.payee_id
     WHERE d.status = 'disputed' ORDER BY d.id ASC`,
  );
  res.json({ summary: Object.fromEntries(Object.entries(summary).map(([k, v]) => [k, Number(v || 0)])), disputes });
});

router.post('/deals/:id/resolve', async (req, res) => {
  const id = parseId(req.params.id);
  const { decision, note } = resolveSchema.parse(req.body);
  const outcome = `Decided by our team: ${note}`;
  const done = decision === 'release' ? await releaseDeal(id, outcome, ['disputed']) : await refundDeal(id, outcome, ['disputed']);
  if (!done) throw new HttpError(409, 'This payment is no longer in dispute');
  await audit(req.user.id, `deal.${decision}`, `deal #${id}`, note);
  res.json({ ok: true });
});

export default router;
