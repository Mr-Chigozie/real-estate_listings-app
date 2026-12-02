import { z } from 'zod';
import { query } from '../db.js';
import { HttpError } from '../utils.js';

// Defaults apply until an admin saves a section; saved values are merged over them.
export const DEFAULT_SETTINGS = {
  site: {
    name: '9jaListings',
    tagline: 'Verified property in Nigeria',
    supportEmail: 'support@9jalistings.com',
    supportPhone: '',
    announcement: { enabled: false, text: '', tone: 'info' },
    maintenance: { enabled: false, message: 'We’re doing some maintenance. You can browse, but changes are paused for a little while.' },
  },
  features: {
    registrations: true,
    onboarding: true,
    reviews: true,
    alerts: true,
    promotions: true,
    subscriptions: true,
    inspectionFees: true,
    offers: true,
    dealEscrow: true,
  },
  listings: {
    freshnessDays: 14,
    freshnessReminderDays: 3,
    autoReviewReportThreshold: 3,
    requireIdentityToPublish: true,
    maxPhotos: 12,
  },
  payments: {
    subscriptionDays: 30,
    // Inspection-fee escrow (see routes/inspectionFees.js).
    inspectionFees: { maxAmount: 20000, platformPercent: 0, autoReleaseHours: 48 },
    // Deal escrow (see services/deals.js): review window after handover, grace before auto-refund, commission.
    dealEscrow: { autoReleaseDays: 3, handoverGraceDays: 7, commissionPercent: 0 },
    promotions: {
      boost7: { label: 'Featured for 7 days', days: 7, amount: 2000, enabled: true },
      boost14: { label: 'Featured for 14 days', days: 14, amount: 5000, enabled: true },
      boost30: { label: 'Featured for 30 days', days: 30, amount: 10000, enabled: true },
    },
    subscriptions: {
      free: { label: 'Free', amount: 0, maxListings: 3, enabled: true, features: ['Up to 3 live listings', 'Inspection requests', 'Direct messages'] },
      pro: { label: 'Pro Agent', amount: 5000, maxListings: 25, enabled: true, features: ['Up to 25 live listings', 'Listing views & enquiry analytics', 'Professional profile', 'Lead tracking'] },
      agency: { label: 'Agency', amount: 15000, maxListings: 200, enabled: true, features: ['Up to 200 live listings', 'Everything in Pro', 'Priority verification'] },
    },
  },
  blocklist: {
    emailDomains: [],
    phones: [],
    keywords: [],
  },
};

const text = (max) => z.string().trim().max(max);
const naira = z.coerce.number().int().min(0).max(10_000_000);

const promotionPlan = z.object({
  label: text(40).min(2),
  days: z.coerce.number().int().min(1).max(90),
  amount: naira.refine((v) => v > 0, 'Promotion prices must be above ₦0'),
  enabled: z.boolean(),
});
const subscriptionPlan = z.object({
  label: text(40).min(2),
  amount: naira,
  maxListings: z.coerce.number().int().min(1).max(5000),
  enabled: z.boolean(),
  features: z.array(text(80).min(1)).max(8),
});

export const SECTION_SCHEMAS = {
  site: z.object({
    name: text(40).min(2),
    tagline: text(120),
    supportEmail: z.union([z.literal(''), z.string().trim().email()]),
    supportPhone: text(20),
    announcement: z.object({ enabled: z.boolean(), text: text(200), tone: z.enum(['info', 'warning', 'success']) })
      .refine((a) => !a.enabled || a.text.length > 0, { message: 'Write the announcement text before turning it on', path: ['text'] }),
    maintenance: z.object({ enabled: z.boolean(), message: text(200).min(5) }),
  }),
  features: z.object({
    registrations: z.boolean(),
    onboarding: z.boolean(),
    reviews: z.boolean(),
    alerts: z.boolean(),
    promotions: z.boolean(),
    subscriptions: z.boolean(),
    inspectionFees: z.boolean(),
    offers: z.boolean(),
    dealEscrow: z.boolean(),
  }),
  listings: z.object({
    freshnessDays: z.coerce.number().int().min(3).max(90),
    freshnessReminderDays: z.coerce.number().int().min(1).max(30),
    autoReviewReportThreshold: z.coerce.number().int().min(1).max(50),
    requireIdentityToPublish: z.boolean(),
    maxPhotos: z.coerce.number().int().min(1).max(30),
  }).refine((l) => l.freshnessReminderDays < l.freshnessDays, {
    message: 'The reminder must go out before the listing goes stale', path: ['freshnessReminderDays'],
  }),
  payments: z.object({
    subscriptionDays: z.coerce.number().int().min(7).max(366),
    inspectionFees: z.object({
      maxAmount: z.coerce.number().int().min(500).max(200_000),
      platformPercent: z.coerce.number().min(0).max(30),
      autoReleaseHours: z.coerce.number().int().min(12).max(168),
    }),
    dealEscrow: z.object({
      autoReleaseDays: z.coerce.number().int().min(1).max(14),
      handoverGraceDays: z.coerce.number().int().min(1).max(30),
      commissionPercent: z.coerce.number().min(0).max(20),
    }),
    promotions: z.object({ boost7: promotionPlan, boost14: promotionPlan, boost30: promotionPlan }),
    subscriptions: z.object({
      free: subscriptionPlan.extend({ amount: z.literal(0).default(0), enabled: z.literal(true).default(true) }),
      pro: subscriptionPlan.refine((p) => p.amount > 0, { message: 'Pro must cost more than ₦0', path: ['amount'] }),
      agency: subscriptionPlan.refine((p) => p.amount > 0, { message: 'Agency must cost more than ₦0', path: ['amount'] }),
    }),
  }),
  blocklist: z.object({
    emailDomains: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, 'Enter domains like spam-mail.com')).max(500),
    phones: z.array(z.string().trim().regex(/^\+?\d{7,15}$/, 'Enter phone numbers as digits, e.g. 08031234567')).max(1000),
    keywords: z.array(text(60).min(3)).max(300),
  }),
};

export const SECTIONS = Object.keys(DEFAULT_SETTINGS);

function deepMerge(base, override) {
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return override ?? base;
  const out = { ...base };
  for (const [k, v] of Object.entries(override || {})) out[k] = k in base ? deepMerge(base[k], v) : v;
  return out;
}

let cache = structuredClone(DEFAULT_SETTINGS);
let loadedAt = 0;
const MAX_AGE_MS = 30_000;

export function getSettings() {
  return cache;
}

export async function loadSettings() {
  const rows = await query('SELECT section, value FROM settings');
  const next = structuredClone(DEFAULT_SETTINGS);
  for (const row of rows) {
    if (!(row.section in next)) continue;
    try {
      next[row.section] = deepMerge(next[row.section], JSON.parse(row.value));
    } catch {
      console.error(`[settings] ignoring corrupt "${row.section}" section`);
    }
  }
  cache = next;
  loadedAt = Date.now();
  return cache;
}

// Express middleware: reloads settings when older than 30 s, so changes made by other server
// processes (or serverless instances) are picked up without a restart.
export async function ensureFreshSettings(_req, _res, next) {
  if (Date.now() - loadedAt > MAX_AGE_MS) await loadSettings();
  next();
}

export async function saveSection(section, value, adminId) {
  const schema = SECTION_SCHEMAS[section];
  if (!schema) throw new HttpError(404, 'Unknown settings section');
  const parsed = schema.parse(value);
  const before = cache[section];
  await query(
    `INSERT INTO settings (section, value, updated_by) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE value = VALUES(value), updated_by = VALUES(updated_by)`,
    [section, JSON.stringify(parsed), adminId],
  );
  await loadSettings();
  return { before, after: cache[section] };
}

// Only what the browser needs; never anything secret.
export function publicSettings() {
  const { site, features, listings, payments } = cache;
  return {
    site,
    features,
    listings: { freshnessDays: listings.freshnessDays, freshnessReminderDays: listings.freshnessReminderDays, maxPhotos: listings.maxPhotos },
    inspectionFees: { maxAmount: payments.inspectionFees.maxAmount, autoReleaseHours: payments.inspectionFees.autoReleaseHours },
    dealEscrow: { autoReleaseDays: payments.dealEscrow.autoReleaseDays, handoverGraceDays: payments.dealEscrow.handoverGraceDays },
  };
}

// ---------- Blocklist checks ----------

const lastDigits = (phone) => phone.replace(/\D/g, '').slice(-10);

export function assertAllowedContact({ email, phone }) {
  const { emailDomains, phones } = cache.blocklist;
  if (email) {
    const domain = email.split('@')[1]?.toLowerCase();
    if (domain && emailDomains.some((d) => domain === d || domain.endsWith(`.${d}`))) {
      throw new HttpError(403, 'Sign-ups from this email provider are not allowed. Please use another email address.');
    }
  }
  if (phone && phones.some((p) => lastDigits(p) === lastDigits(phone))) {
    throw new HttpError(403, 'This phone number cannot be used on 9jaListings. Contact support if you think this is a mistake.');
  }
}

export function assertNoBlockedPhrases(...texts) {
  const haystack = texts.filter(Boolean).join(' \n ').toLowerCase();
  const hit = cache.blocklist.keywords.find((k) => haystack.includes(k.toLowerCase()));
  if (hit) {
    throw new HttpError(400, `Your text contains a phrase that isn’t allowed (“${hit}”). Please remove it and try again.`);
  }
}

export function assertFeature(name, message) {
  if (!cache.features[name]) throw new HttpError(403, message);
}
