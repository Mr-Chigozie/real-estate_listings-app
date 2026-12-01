import crypto from 'node:crypto';
import { config } from '../config.js';
import { HttpError } from '../utils.js';

const BASE = 'https://api.paystack.co';

export const paymentsLive = Boolean(config.paystackSecret);

function headers() {
  return { Authorization: `Bearer ${config.paystackSecret}`, 'Content-Type': 'application/json' };
}

// amount is in Naira; Paystack expects kobo.
export async function initializeTransaction({ email, amount, reference, callbackUrl }) {
  const res = await fetch(`${BASE}/transaction/initialize`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ email, amount: amount * 100, reference, callback_url: callbackUrl, currency: 'NGN' }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.status) throw new HttpError(502, 'Could not start payment. Please try again.');
  return body.data.authorization_url;
}

export async function verifyTransaction(reference, expectedAmount) {
  const res = await fetch(`${BASE}/transaction/verify/${encodeURIComponent(reference)}`, { headers: headers() });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.status) return false;
  return body.data.status === 'success' && body.data.amount === expectedAmount * 100 && body.data.currency === 'NGN';
}

// Returns a successful transaction's money to the payer (amount in Naira). Throws if Paystack refuses.
export async function refundTransaction(reference, amount) {
  const res = await fetch(`${BASE}/refund`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ transaction: reference, amount: amount * 100 }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.status) throw new HttpError(502, `Paystack refused the refund: ${body.message || res.status}`);
}

export function isValidWebhookSignature(rawBody, signature) {
  if (!paymentsLive || !rawBody || typeof signature !== 'string') return false;
  const expected = crypto.createHmac('sha512', config.paystackSecret).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
