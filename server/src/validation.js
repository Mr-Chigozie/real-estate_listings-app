import { z } from 'zod';

// Plain-English validation messages that name the field, e.g. "Title must be at least 10 characters"
// instead of zod's "Too small: expected string to have >=10 characters". zod only uses these when a
// rule has no message of its own, so the custom messages written next to each schema still win.

const LABELS = {
  businessName: 'Business name', pricePeriod: 'Price period', agencyFee: 'Agency fee', legalFee: 'Legal fee',
  cautionDeposit: 'Caution deposit', serviceCharge: 'Service charge', otherCharges: 'Other charges',
  listingType: 'Listing type', propertyType: 'Property type', titleDocument: 'Title document', city: 'LGA / city',
  preferredDate: 'Date', preferredTime: 'Time of day', listingId: 'Listing', agentId: 'Advertiser', q: 'Search text',
};

function label(path = []) {
  const key = [...path].reverse().find((p) => typeof p === 'string');
  if (!key) return 'This value';
  if (LABELS[key]) return LABELS[key];
  const words = key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

z.config({
  customError: (iss) => {
    const name = label(iss.path);
    switch (iss.code) {
      case 'invalid_type':
        // Number fields are coerced first, so a missing or non-numeric value arrives as NaN.
        if (iss.expected === 'number' && Number.isNaN(iss.input)) return `Enter a number for ${name.toLowerCase()}`;
        return iss.input === undefined || iss.input === null ? `${name} is required` : `${name} is not valid`;
      case 'too_small':
        if (iss.origin === 'string') return Number(iss.minimum) <= 1 ? `${name} is required` : `${name} must be at least ${iss.minimum} characters`;
        if (iss.origin === 'array') return `Add at least ${iss.minimum} to ${name.toLowerCase()}`;
        return `${name} must be at least ${Number(iss.minimum).toLocaleString('en-NG')}`;
      case 'too_big':
        if (iss.origin === 'string') return `${name} must be at most ${iss.maximum} characters`;
        if (iss.origin === 'array') return `${name} can have at most ${iss.maximum} items`;
        return `${name} must be at most ${Number(iss.maximum).toLocaleString('en-NG')}`;
      case 'invalid_value':
        return `Choose a valid ${name.toLowerCase()}`;
      case 'invalid_format':
        return iss.format === 'email' ? 'Enter a valid email address' : `${name} is not in the right format`;
      default:
        return undefined; // fall back to zod's own message
    }
  },
});
