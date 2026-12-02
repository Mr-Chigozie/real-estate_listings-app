export function naira(amount) {
  return '₦' + Number(amount || 0).toLocaleString('en-NG');
}

export const PERIOD_SUFFIX = { year: '/year', month: '/month', night: '/night', total: '' };

export const PROPERTY_TYPES = {
  flat: 'Flat / apartment',
  duplex: 'Duplex',
  bungalow: 'Bungalow',
  terrace: 'Terrace',
  self_contain: 'Self-contain / mini flat',
  room: 'Room',
  land: 'Land',
  commercial: 'Commercial',
};

export const LISTING_TYPES = { rent: 'For rent', sale: 'For sale', shortlet: 'Shortlet' };

export const STATUS_LABELS = {
  pending_identity: 'Awaiting ID check',
  active: 'Live',
  stale: 'Needs confirmation',
  under_review: 'Under review',
  let: 'Let',
  sold: 'Sold',
  withdrawn: 'Withdrawn',
  removed: 'Removed',
  requested: 'Requested',
  confirmed: 'Confirmed',
  declined: 'Declined',
  completed: 'Completed',
  cancelled: 'Cancelled',
  no_show: 'No-show',
  pending_client: 'Awaiting client',
  disputed: 'Disputed',
  pending: 'Pending',
  verified: 'Verified',
  rejected: 'Rejected',
  unverified: 'Not verified',
  success: 'Paid',
  failed: 'Failed',
  open: 'Open',
  upheld: 'Upheld',
  dismissed: 'Dismissed',
  // Offers
  accepted: 'Accepted',
  countered: 'Countered',
  expired: 'Expired',
  // Inspection fees and payouts
  held: 'Held safely',
  released: 'Released',
  refunded: 'Refunded',
  paid: 'Paid out',
  unpaid: 'Not paid',
  handed_over: 'Keys handed over',
};

export const REPORT_REASONS = {
  fake_listing: 'Property does not exist / fake listing',
  already_taken: 'Property is already taken',
  bait_and_switch: 'Bait: said it was gone, then offered other properties',
  price_mismatch: 'Price or fees differ from the advert',
  upfront_payment_request: 'Asked for payment before inspection',
  impersonation: 'Advertiser is impersonating someone',
  agent_misconduct: 'Agent misconduct',
  other: 'Something else',
};

export const AUTHORITY_TYPES = {
  owner: 'I own this property',
  landlord_mandate: 'Landlord mandate / letter of authority',
  agency_agreement: 'Agency or management agreement',
  developer: 'Developer / builder',
};

export const NIGERIAN_STATES = [
  'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno', 'Cross River', 'Delta',
  'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'FCT', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi',
  'Kogi', 'Kwara', 'Lagos', 'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto',
  'Taraba', 'Yobe', 'Zamfara',
];

export function plural(count, word) {
  return Number(count) === 1 ? word : `${word}s`;
}

export function daysSince(date) {
  return Math.floor((Date.now() - new Date(date).getTime()) / 86_400_000);
}

export function confirmedAgo(date) {
  const d = daysSince(date);
  if (d <= 0) return 'Confirmed available today';
  if (d === 1) return 'Confirmed available yesterday';
  return `Confirmed available ${d} days ago`;
}

export function formatDate(date) {
  return new Date(date).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
}

export const FURNISHING = { unfurnished: 'Unfurnished', semi_furnished: 'Semi-furnished', furnished: 'Furnished' };

export const RENT_PERIODS = { year: 'Yearly rent', month: 'Monthly rent' };


// Title documents a property can have. "Unverified" until a moderator has seen the document.
export const TITLE_DOCUMENTS = {
  c_of_o: 'Certificate of Occupancy (C of O)',
  governors_consent: "Governor's Consent",
  deed_of_assignment: 'Registered Deed of Assignment',
  registered_survey: 'Registered survey plan',
  gazette: 'Gazette',
  excision: 'Excision',
  allocation_letter: 'Allocation letter',
  receipt_only: 'Purchase / family receipt only',
  none: 'No registered title yet',
};

// "Usually replies within 30 minutes" from a median reply time in minutes.
export function replyTimeLabel(minutes) {
  if (minutes == null) return null;
  if (minutes <= 15) return 'Usually replies within 15 minutes';
  if (minutes <= 60) return 'Usually replies within an hour';
  if (minutes <= 180) return 'Usually replies within a few hours';
  if (minutes <= 1440) return 'Usually replies within a day';
  return 'Slow to reply';
}
