import { Router } from 'express';
import { z } from 'zod';
import { pool, query } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { MAX_CHECKIN_ATTEMPTS, earningsBalance, getFee, releaseFee } from '../services/inspectionFees.js';
import { HttpError, parseId } from '../utils.js';

// Inspection-fee escrow: what the visitor and the advertiser can do (see services/inspectionFees.js).
const router = Router();
router.use(requireAuth);

async function loadForPayer(inspectionId, userId) {
  const [row] = await query(
    `SELECT f.*, i.status AS inspection_status FROM inspection_fees f JOIN inspections i ON i.id = f.inspection_id
     WHERE f.inspection_id = ? AND f.payer_id = ?`,
    [inspectionId, userId],
  );
  if (!row) throw new HttpError(404, 'No inspection fee found');
  return row;
}

const checkinSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code the advertiser gives you') });

// At the property, the advertiser tells the visitor a code; entering it proves they met and releases the fee.
router.post('/:inspectionId/checkin', async (req, res) => {
  const inspectionId = parseId(req.params.inspectionId);
  const { code } = checkinSchema.parse(req.body);
  const fee = await loadForPayer(inspectionId, req.user.id);
  if (fee.status !== 'held' || !['requested', 'confirmed'].includes(fee.inspection_status)) {
    throw new HttpError(409, 'This inspection fee has already been settled');
  }
  if (fee.checkin_attempts >= MAX_CHECKIN_ATTEMPTS) {
    throw new HttpError(429, 'Too many wrong codes. Tap “Release fee” if the inspection happened, or contact support.');
  }
  if (code !== fee.checkin_code) {
    await query('UPDATE inspection_fees SET checkin_attempts = checkin_attempts + 1 WHERE id = ?', [fee.id]);
    const left = MAX_CHECKIN_ATTEMPTS - fee.checkin_attempts - 1;
    throw new HttpError(400, `That code isn’t right. ${left} attempt${left === 1 ? '' : 's'} left.`);
  }
  await query(`UPDATE inspections SET status = 'completed' WHERE id = ?`, [inspectionId]);
  await releaseFee(inspectionId, 'Check-in code confirmed at the inspection', ['held']);
  res.json({ ok: true });
});

// The visitor confirms the inspection happened without the code.
router.post('/:inspectionId/release', async (req, res) => {
  const inspectionId = parseId(req.params.inspectionId);
  const fee = await loadForPayer(inspectionId, req.user.id);
  if (!['confirmed', 'completed', 'no_show'].includes(fee.inspection_status)) {
    throw new HttpError(409, 'You can release the fee once the advertiser has confirmed the inspection');
  }
  if (!(await releaseFee(inspectionId, 'Released by the visitor', ['held']))) throw new HttpError(409, 'This fee has already been settled');
  if (fee.inspection_status === 'confirmed') await query(`UPDATE inspections SET status = 'completed' WHERE id = ?`, [inspectionId]);
  res.json({ ok: true });
});

const disputeSchema = z.object({ note: z.string().trim().min(10, 'Tell us what happened (at least 10 characters)').max(1000) });

// Before an automatic release, the visitor can contest it (e.g. "nobody turned up"). An admin decides.
router.post('/:inspectionId/dispute', async (req, res) => {
  const inspectionId = parseId(req.params.inspectionId);
  const { note } = disputeSchema.parse(req.body);
  const fee = await loadForPayer(inspectionId, req.user.id);
  if (fee.status !== 'held' || !fee.release_after) {
    throw new HttpError(409, 'You can dispute a fee after the advertiser marks the inspection as done or as a no-show');
  }
  const result = await query(
    `UPDATE inspection_fees SET status = 'disputed', dispute_note = ?, release_after = NULL WHERE id = ? AND status = 'held'`,
    [note, fee.id],
  );
  if (!result.affectedRows) throw new HttpError(409, 'This fee has already been settled');
  res.json({ ok: true });
});

// ---------- Advertiser earnings and payouts ----------

router.get('/earnings', requireRole('agent', 'landlord'), async (req, res) => {
  const fees = await query(
    `SELECT f.inspection_id, f.amount, f.platform_fee, f.status, f.outcome, f.held_at, f.settled_at, f.release_after,
       l.title AS listing_title, u.name AS visitor_name
     FROM inspection_fees f JOIN inspections i ON i.id = f.inspection_id JOIN listings l ON l.id = i.listing_id
     JOIN users u ON u.id = f.payer_id
     WHERE f.payee_id = ? AND f.status <> 'pending' ORDER BY f.id DESC LIMIT 100`,
    [req.user.id],
  );
  const payouts = await query(
    `SELECT id, amount, bank_name, CONCAT('******', RIGHT(account_number, 4)) AS account, account_name, status, reference, note, created_at, processed_at
     FROM payouts WHERE user_id = ? ORDER BY id DESC LIMIT 50`,
    [req.user.id],
  );
  const deals = await query(
    `SELECT d.id, d.reference, d.amount, d.commission, d.status, d.outcome, d.held_at, d.settled_at,
       l.title AS listing_title, u.name AS tenant_name
     FROM deals d JOIN listings l ON l.id = d.listing_id JOIN users u ON u.id = d.payer_id
     WHERE d.payee_id = ? AND d.status NOT IN ('pending','cancelled') ORDER BY d.id DESC LIMIT 100`,
    [req.user.id],
  );
  res.json({ balance: await earningsBalance(req.user.id), fees, deals, payouts });
});

const MIN_PAYOUT = 1000;
const payoutSchema = z.object({
  amount: z.coerce.number().int().min(MIN_PAYOUT, `The minimum withdrawal is ₦${MIN_PAYOUT.toLocaleString('en-NG')}`),
  bankName: z.string().trim().min(2).max(80),
  accountNumber: z.string().trim().regex(/^\d{10}$/, 'Account numbers have 10 digits (NUBAN)'),
  accountName: z.string().trim().min(3).max(120),
});

router.post('/payouts', requireRole('agent', 'landlord'), async (req, res) => {
  const data = payoutSchema.parse(req.body);
  // Lock this user's row so two requests at once can't withdraw the same money twice.
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('SELECT id FROM users WHERE id = ? FOR UPDATE', [req.user.id]);
    const [[row]] = await conn.query(
      `SELECT
         (SELECT COALESCE(SUM(amount - platform_fee), 0) FROM inspection_fees WHERE payee_id = ? AND status = 'released')
         + (SELECT COALESCE(SUM(amount - commission), 0) FROM deals WHERE payee_id = ? AND status = 'released')
         - (SELECT COALESCE(SUM(amount), 0) FROM payouts WHERE user_id = ? AND status IN ('requested','paid')) AS available`,
      [req.user.id, req.user.id, req.user.id],
    );
    if (data.amount > Number(row.available)) {
      throw new HttpError(400, `You can withdraw up to ₦${Number(row.available).toLocaleString('en-NG')}`);
    }
    await conn.query(
      'INSERT INTO payouts (user_id, amount, bank_name, account_number, account_name) VALUES (?, ?, ?, ?, ?)',
      [req.user.id, data.amount, data.bankName, data.accountNumber, data.accountName],
    );
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  res.status(201).json({ balance: await earningsBalance(req.user.id) });
});

// Visitor's view of a single fee (used on the inspection card).
router.get('/:inspectionId', async (req, res) => {
  const fee = await getFee(parseId(req.params.inspectionId));
  if (!fee || (fee.payer_id !== req.user.id && fee.payee_id !== req.user.id)) throw new HttpError(404, 'No inspection fee found');
  const { checkin_code: code, ...rest } = fee;
  res.json({ fee: { ...rest, checkin_code: fee.payee_id === req.user.id ? code : undefined } });
});

export default router;
