import { naira } from '../format.js';

export const INTENTS = [
  { value: 'rent', icon: '🔑', label: 'Rent a home', hint: 'Flats, duplexes, self-contains and rooms', group: 'looking' },
  { value: 'buy', icon: '🏡', label: 'Buy a home or land', hint: 'Houses, plots and investment property', group: 'looking' },
  { value: 'shortlet', icon: '🧳', label: 'Book a shortlet', hint: 'Serviced stays by the night', group: 'looking' },
  { value: 'explore', icon: '🧭', label: 'Just exploring', hint: "See what's out there first", group: 'looking' },
  { value: 'list', icon: '🏠', label: 'List my property', hint: "I'm a landlord or property owner", group: 'advertising' },
  { value: 'agent', icon: '💼', label: 'Grow my agency', hint: "I'm an agent or property manager", group: 'advertising' },
];

export const isOwnerIntent = (intent) => intent === 'list' || intent === 'agent';

export const POPULAR_STATES = ['Lagos', 'FCT', 'Rivers', 'Oyo', 'Ogun', 'Enugu', 'Delta', 'Edo', 'Anambra', 'Kano'];

export const PROPERTY_OPTIONS = {
  flat: { icon: '🏢', label: 'Flat / apartment' },
  self_contain: { icon: '🛏️', label: 'Self-contain / mini flat' },
  room: { icon: '🚪', label: 'Room' },
  duplex: { icon: '🏘️', label: 'Duplex' },
  bungalow: { icon: '🏠', label: 'Bungalow' },
  terrace: { icon: '🏡', label: 'Terrace' },
  land: { icon: '🌳', label: 'Land' },
  commercial: { icon: '🏬', label: 'Shop / office' },
};

export const PROPERTY_TYPES_FOR_INTENT = {
  rent: ['flat', 'self_contain', 'room', 'duplex', 'bungalow', 'terrace', 'commercial'],
  buy: ['duplex', 'bungalow', 'terrace', 'flat', 'land', 'commercial'],
  shortlet: ['flat', 'duplex', 'room'],
  explore: Object.keys(PROPERTY_OPTIONS),
};

const M = 1_000_000;
export const BUDGETS = {
  rent: {
    unit: 'per year',
    options: [[0, 1 * M], [1 * M, 3 * M], [3 * M, 6 * M], [6 * M, 12 * M], [12 * M, null]],
  },
  buy: {
    unit: 'total price',
    options: [[0, 20 * M], [20 * M, 50 * M], [50 * M, 150 * M], [150 * M, 500 * M], [500 * M, null]],
  },
  shortlet: {
    unit: 'per night',
    options: [[0, 50_000], [50_000, 100_000], [100_000, 250_000], [250_000, null]],
  },
};

export function budgetLabel([min, max]) {
  if (!min) return `Under ${shortNaira(max)}`;
  if (!max) return `${shortNaira(min)}+`;
  return `${shortNaira(min)} – ${shortNaira(max)}`;
}

export function shortNaira(n) {
  if (n >= M) return `₦${+(n / M).toFixed(1)}M`;
  if (n >= 1000) return `₦${n / 1000}k`;
  return naira(n);
}

export const BEDS = [
  { value: null, label: 'Any' },
  { value: 1, label: '1+' },
  { value: 2, label: '2+' },
  { value: 3, label: '3+' },
  { value: 4, label: '4+' },
  { value: 5, label: '5+' },
];

export const TIMELINES = [
  { value: 'asap', icon: '⚡', label: 'As soon as possible' },
  { value: '1-3m', icon: '📅', label: 'In 1–3 months' },
  { value: '3-6m', icon: '🗓️', label: 'In 3–6 months' },
  { value: 'browsing', icon: '👀', label: 'Just browsing' },
];

export const HOUSEHOLDS = [
  { value: 'solo', icon: '🙋', label: 'Just me' },
  { value: 'couple', icon: '💑', label: 'Me and my partner' },
  { value: 'family', icon: '👨‍👩‍👧', label: 'Family with children' },
  { value: 'sharing', icon: '🤝', label: 'Sharing with friends' },
  { value: 'business', icon: '🏢', label: 'For my business' },
];

// Each worry is answered with how the platform deals with it.
export const WORRIES = [
  { value: 'scams', icon: '🛡️', label: 'Fake listings & scams', fix: 'We check every advertiser’s ID, and separately check they’re allowed to advertise the property.' },
  { value: 'hidden_fees', icon: '💸', label: 'Surprise fees', fix: 'Every listing shows the full move-in cost: rent, agency, legal, caution and more.' },
  { value: 'stale', icon: '👻', label: '“It’s already taken” when I call', fix: 'Advertisers must regularly re-confirm availability, or the listing is hidden.' },
  { value: 'unresponsive', icon: '📵', label: 'Agents who never respond', fix: 'Book inspections in-app and track every request in your dashboard.' },
  { value: 'quality', icon: '📸', label: 'Photos that don’t match', fix: 'Only people who inspected or closed a deal can leave reviews, and you can report a mismatch with evidence.' },
];

export const PORTFOLIOS = [
  { value: '1', icon: '1️⃣', label: 'Just one' },
  { value: '2-5', icon: '🏘️', label: '2 – 5' },
  { value: '6-20', icon: '🏙️', label: '6 – 20' },
  { value: '20+', icon: '🌆', label: 'More than 20' },
];

export const EXPERIENCE = [
  { value: 'new', label: 'Just starting' },
  { value: '1-3', label: '1–3 years' },
  { value: '4-10', label: '4–10 years' },
  { value: '10+', label: '10+ years' },
];

export const LISTING_TYPE_OPTIONS = [
  { value: 'rent', icon: '🔑', label: 'Rentals' },
  { value: 'sale', icon: '🏷️', label: 'Sales' },
  { value: 'shortlet', icon: '🧳', label: 'Shortlets' },
];

export const CHALLENGES = [
  { value: 'timewasters', icon: '⏳', label: 'Unserious enquiries', fix: 'Inspection requests come from signed-in people with a name and phone number.' },
  { value: 'trust', icon: '🤨', label: 'Clients don’t trust online adverts', fix: 'ID and authority badges show clients you are the real deal.' },
  { value: 'visibility', icon: '📣', label: 'Not enough people see my listings', fix: 'Feature a listing to put it at the top of searches in its area.' },
  { value: 'copycats', icon: '🎭', label: 'Fake agents copying my listings', fix: 'Verified authority marks you as the genuine advertiser, and copies can be reported.' },
  { value: 'admin', icon: '📋', label: 'Keeping track of leads & viewings', fix: 'One dashboard for enquiries, inspections, deals and reviews.' },
];

export const READINESS = [
  { value: 'yes', label: 'Yes, I have it' },
  { value: 'no', label: 'Not yet' },
  { value: 'unsure', label: 'Not sure' },
];

// Plan suggestion from portfolio size (Free covers 3 live listings).
export function recommendedPlan(portfolio) {
  if (portfolio === '20+') return 'agency';
  if (portfolio === '6-20') return 'pro';
  if (portfolio === '2-5') return 'pro';
  return 'free';
}

const INTENT_TYPE = { rent: 'rent', buy: 'sale', shortlet: 'shortlet' };

// Answers -> query string for /listings and the home page search.
export function answersToParams(a) {
  const p = new URLSearchParams();
  if (INTENT_TYPE[a.intent]) p.set('type', INTENT_TYPE[a.intent]);
  if (!a.anywhere && a.states?.length) p.set('state', a.states.join(','));
  if (a.areas?.length) p.set('q', a.areas.join(','));
  if (a.propertyTypes?.length) p.set('propertyType', a.propertyTypes.join(','));
  if (a.budgetMin) p.set('minPrice', a.budgetMin);
  if (a.budgetMax) p.set('maxPrice', a.budgetMax);
  if (a.beds) p.set('beds', a.beds);
  return p;
}

const joinOr = (items) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} or ${items.at(-1)}`);

// "2+ bedroom flats or duplexes in Lekki, Lagos for ₦1M – ₦3M per year"
export function describeSearch(a) {
  const types = (a.propertyTypes || []).map((t) => PROPERTY_OPTIONS[t].label.split(' /')[0].toLowerCase());
  let what = types.length ? joinOr(types) : 'properties';
  if (a.beds) what = `${a.beds}+ bedroom ${what}`;
  const verb = { rent: 'to rent', buy: 'to buy', shortlet: 'shortlets' }[a.intent];
  if (a.intent === 'shortlet' && !types.length) what = 'shortlets';
  else if (verb && a.intent !== 'shortlet') what = `${what} ${verb}`;
  const where = a.anywhere || !a.states?.length
    ? 'anywhere in Nigeria'
    : `in ${a.areas?.length ? `${joinOr(a.areas)}, ` : ''}${joinOr(a.states)}`;
  const budget = BUDGETS[a.intent] && (a.budgetMin || a.budgetMax)
    ? ` for ${budgetLabel([a.budgetMin, a.budgetMax]).replace(/^Under/, 'under')} ${BUDGETS[a.intent].unit}`
    : '';
  return `${what.charAt(0).toUpperCase()}${what.slice(1)} ${where}${budget}`;
}
