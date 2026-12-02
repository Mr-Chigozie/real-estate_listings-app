import { api } from './api.js';

// Starts the secure (escrow) payment for an accepted rental offer: Paystack checkout, or straight to
// the confirmation page in simulated-payment mode.
export async function startDealPayment(offerId) {
  const { payment } = await api('/deals', { method: 'POST', body: { offerId } });
  window.location.href = payment.authorizationUrl || `/payment/callback?reference=${encodeURIComponent(payment.reference)}`;
}
