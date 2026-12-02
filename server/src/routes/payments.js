import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { query } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { markDealHeld } from '../services/deals.js';
import { markFeeHeld } from '../services/inspectionFees.js';
import { extendPlan, publicWhere } from '../services/listings.js';
import { notifyPaymentReceived } from '../services/notifications.js';
import {
  initializeTransaction, isValidWebhookSignature, paymentsLive, verifyTransaction,
} from '../services/paystack.js';
import { assertFeature, getSettings } from '../services/settings.js';
import { HttpError } from '../utils.js';

const router = Router();

// Only plans that are switched on, and only if their feature is on.
router.get('/plans', (_req, res) => {
  const { features, payments } = getSettings();
  const enabled = (plans) => Object.fromEntries(Object.entries(plans).filter(([, p]) => p.enabled));
  res.json({
    promotions: features.promotions ? enabled(payments.promotions) : {},
    subscriptions: features.subscriptions ? enabled(payments.subscriptions) : { free: payments.subscriptions.free },
    subscriptionDays: payments.subscriptionDays,
    live: paymentsLive,
  });
});

// Records a pending payment and returns where to send the payer: Paystack checkout, or (in mock
// mode) straight to the callback page. Also used for inspection fees (routes/inspections.js).
export async function createPayment({ userId, purpose, plan, amount, listingId = null, inspectionId = null, dealId = null }) {
  if (!paymentsLive && config.isProduction && !config.allowMockPayments) throw new HttpError(503, 'Payments are not configured');
  const reference = `9jl_${crypto.randomBytes(12).toString('hex')}`;
  await query(
    'INSERT INTO payments (user_id, purpose, plan, listing_id, inspection_id, deal_id, amount, reference, provider) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [userId, purpose, plan, listingId, inspectionId, dealId, amount, reference, paymentsLive ? 'paystack' : 'mock'],
  );
  if (!paymentsLive) return { reference, mock: true };

  const [user] = await query('SELECT email FROM users WHERE id = ?', [userId]);
  const authorizationUrl = await initializeTransaction({
    email: user.email, amount, reference, callbackUrl: `${config.clientUrl}/payment/callback`,
  });
  return { reference, authorizationUrl };
}

async function startPayment(req, res, options) {
  res.status(201).json(await createPayment({ userId: req.user.id, ...options }));
}

const promotionSchema = z.object({
  listingId: z.coerce.number().int().positive(),
  plan: z.enum(['boost7', 'boost14', 'boost30']),
});

router.post('/promotion', requireRole('agent', 'landlord'), async (req, res) => {
  const { listingId, plan } = promotionSchema.parse(req.body);
  assertFeature('promotions', 'Featured listings are not available right now');
  const option = getSettings().payments.promotions[plan];
  if (!option.enabled) throw new HttpError(409, 'That promotion is no longer available');
  const [listing] = await query(`SELECT l.id FROM listings l WHERE l.id = ? AND l.owner_id = ? AND ${publicWhere()}`, [
    listingId, req.user.id,
  ]);
  if (!listing) throw new HttpError(409, 'Only your live, recently confirmed listings can be featured');
  await startPayment(req, res, { purpose: 'promotion', plan, amount: option.amount, listingId });
});

const subscriptionSchema = z.object({ plan: z.enum(['pro', 'agency']) });

router.post('/subscription', requireRole('agent', 'landlord'), async (req, res) => {
  const { plan } = subscriptionSchema.parse(req.body);
  assertFeature('subscriptions', 'Paid plans are not available right now');
  const option = getSettings().payments.subscriptions[plan];
  if (!option.enabled) throw new HttpError(409, 'That plan is no longer available');
  await startPayment(req, res, { purpose: 'subscription', plan, amount: option.amount });
});

// Applies the purchase exactly once, even if verify and webhook race.
async function fulfil(payment) {
  const result = await query(`UPDATE payments SET status = 'success', paid_at = NOW() WHERE id = ? AND status = 'pending'`, [
    payment.id,
  ]);
  if (result.affectedRows !== 1) return;

  if (payment.purpose === 'inspection_fee') {
    await markFeeHeld(payment.inspection_id, payment.id);
  } else if (payment.purpose === 'deal') {
    await markDealHeld(payment.deal_id, payment.id);
  } else if (payment.purpose === 'promotion') {
    await query(
      `UPDATE listings SET featured_until = DATE_ADD(GREATEST(COALESCE(featured_until, NOW()), NOW()), INTERVAL ? DAY)
       WHERE id = ?`,
      [getSettings().payments.promotions[payment.plan].days, payment.listing_id],
    );
  } else {
    await extendPlan(payment.user_id, payment.plan, getSettings().payments.subscriptionDays);
  }
  if (payment.purpose !== 'deal') notifyPaymentReceived(payment.id);
}

router.post('/verify/:reference', requireAuth, async (req, res) => {
  const [payment] = await query('SELECT * FROM payments WHERE reference = ? AND user_id = ?', [
    req.params.reference, req.user.id,
  ]);
  if (!payment) throw new HttpError(404, 'Payment not found');

  if (payment.status === 'pending') {
    const ok = payment.provider === 'mock'
      ? !config.isProduction || config.allowMockPayments
      : await verifyTransaction(payment.reference, Number(payment.amount));
    if (ok) await fulfil(payment);
  }
  const [updated] = await query('SELECT reference, purpose, plan, amount, status, deal_id FROM payments WHERE id = ?', [payment.id]);
  res.json({ payment: updated });
});

router.get('/mine', requireAuth, async (req, res) => {
  const payments = await query(
    `SELECT p.reference, p.purpose, p.plan, p.amount, p.status, p.created_at, p.paid_at, l.title AS listing_title
     FROM payments p LEFT JOIN listings l ON l.id = p.listing_id WHERE p.user_id = ? ORDER BY p.id DESC LIMIT 100`,
    [req.user.id],
  );
  res.json({ payments });
});

// Paystack webhook (configure URL: https://<api-host>/api/payments/webhook)
router.post('/webhook', async (req, res) => {
  if (!isValidWebhookSignature(req.rawBody, req.headers['x-paystack-signature'])) return res.sendStatus(401);
  const event = req.body;
  if (event?.event === 'charge.success') {
    const [payment] = await query('SELECT * FROM payments WHERE reference = ?', [event.data?.reference]);
    if (payment && event.data.amount === Number(payment.amount) * 100 && event.data.currency === 'NGN') {
      await fulfil(payment);
    }
  }
  res.sendStatus(200);
});

export default router;
