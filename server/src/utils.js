import { z } from 'zod';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const idParam = z.coerce.number().int().positive();

export function parseId(value) {
  const result = idParam.safeParse(value);
  if (!result.success) throw new HttpError(400, 'Invalid id');
  return result.data;
}

// MySQL returns JSON columns already parsed; MariaDB returns them as text.
export function parseJsonArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function naira(amount) {
  return '₦' + Number(amount || 0).toLocaleString('en-NG');
}

// Everything a renter/buyer must pay up front, itemised.
export function moveInCost(listing) {
  const others = parseJsonArray(listing.other_charges);
  const items = [
    { label: priceLabel(listing), amount: Number(listing.price) },
    { label: 'Agency fee', amount: Number(listing.agency_fee) },
    { label: 'Legal / agreement fee', amount: Number(listing.legal_fee) },
    { label: 'Caution deposit (refundable)', amount: Number(listing.caution_deposit) },
    { label: 'Service charge', amount: Number(listing.service_charge) },
    ...others.map((c) => ({ label: c.label, amount: Number(c.amount) })),
  ].filter((item) => item.amount > 0);
  const total = items.reduce((sum, item) => sum + item.amount, 0);
  return { items, total };
}

function priceLabel(listing) {
  switch (listing.price_period) {
    case 'year': return 'Rent (1 year)';
    case 'month': return 'Rent (1 month)';
    case 'night': return 'Rate (1 night)';
    default: return 'Purchase price';
  }
}
