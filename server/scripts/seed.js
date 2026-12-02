// Demo data for local development. Safe to re-run: it clears existing rows first.
import bcrypt from 'bcryptjs';
import { pool, query } from '../src/db.js';

import { config } from '../src/config.js';

// Demo password. Seeding a non-local database (e.g. the online test site) requires
// SEED_PASSWORD so the public site never has admin/password123.
const isLocalDb = ['127.0.0.1', 'localhost'].includes(config.db.host);
const PASSWORD = process.env.SEED_PASSWORD || (isLocalDb ? 'password123' : '');
if (PASSWORD.length < (isLocalDb ? 8 : 10)) {
  console.error('Set SEED_PASSWORD (at least 10 characters) to seed a non-local database.');
  process.exit(1);
}

const tables = ['deals', 'offers', 'payouts', 'inspection_fees', 'files', 'admin_audit', 'settings', 'onboarding', 'password_resets', 'payments', 'reviews', 'transactions', 'reports', 'messages', 'inspections', 'listing_images', 'listings', 'users'];
await query('SET FOREIGN_KEY_CHECKS = 0');
for (const t of tables) await query(`TRUNCATE TABLE ${t}`);
await query('SET FOREIGN_KEY_CHECKS = 1');

const hash = await bcrypt.hash(PASSWORD, 10);

async function user(name, email, phone, role, extra = {}) {
  const r = await query('INSERT INTO users SET ?', [{ name, email, phone, password_hash: hash, role, ...extra }]);
  return r.insertId;
}

const admin = await user('Admin', 'admin@9jalistings.test', '08000000000', 'admin', { identity_status: 'verified' });
const ada = await user('Adaeze Okafor', 'ada@agent.test', '08031234567', 'agent', {
  business_name: 'Okafor Homes', bio: 'Lekki & Ajah rentals for 8 years. I only list properties I have a written mandate for.',
  identity_status: 'verified', identity_verified_at: new Date(), plan: 'pro',
  plan_expires_at: new Date(Date.now() + 30 * 864e5),
});
const tunde = await user('Tunde Bakare', 'tunde@landlord.test', '08051234567', 'landlord', {
  identity_status: 'verified', identity_verified_at: new Date(),
});
const musa = await user('Musa Ibrahim', 'musa@agent.test', '08061234567', 'agent', {
  business_name: 'Capital Realty Abuja', identity_status: 'pending', identity_doc_type: 'nin', identity_doc_last4: '4821',
});
const chioma = await user('Chioma Eze', 'chioma@seeker.test', '08071234567', 'seeker');

const daysAgo = (d) => new Date(Date.now() - d * 864e5);

const listings = [
  {
    owner_id: ada, title: 'Newly built 2-bedroom flat in Lekki Phase 1', listing_type: 'rent', property_type: 'flat',
    bedrooms: 2, bathrooms: 3, state: 'Lagos', city: 'Lekki', area: 'Lekki Phase 1', address: '14 Admiralty Road',
    description: 'Serviced 2-bed flat with 24hr power, borehole, fitted kitchen and secure parking. Close to Admiralty Way.',
    price: 4500000, price_period: 'year', agency_fee: 450000, legal_fee: 450000, caution_deposit: 300000, service_charge: 600000,
    status: 'active', authority_status: 'verified', authority_type: 'landlord_mandate', last_confirmed_at: daysAgo(2),
    featured_until: new Date(Date.now() + 5 * 864e5),
  },
  {
    owner_id: ada, title: 'Mini flat (room & parlour) in Ajah, Badore', listing_type: 'rent', property_type: 'self_contain',
    bedrooms: 1, bathrooms: 1, state: 'Lagos', city: 'Ajah', area: 'Badore', address: '3 Community Road, Badore',
    description: 'Clean room and parlour self-contain in a quiet compound of 6 flats. Prepaid meter, water available.',
    price: 900000, price_period: 'year', agency_fee: 90000, legal_fee: 90000, caution_deposit: 50000,
    status: 'active', authority_status: 'pending', authority_type: 'agency_agreement', last_confirmed_at: daysAgo(6),
  },
  {
    owner_id: tunde, title: '4-bedroom semi-detached duplex in Gwarinpa', listing_type: 'rent', property_type: 'duplex',
    bedrooms: 4, bathrooms: 5, state: 'FCT', city: 'Abuja', area: 'Gwarinpa', address: '7th Avenue, Gwarinpa',
    description: 'Spacious duplex with BQ, large compound and good road access. Let directly by the owner — no agency fee.',
    price: 6000000, price_period: 'year', legal_fee: 300000, caution_deposit: 500000,
    other_charges: JSON.stringify([{ label: 'Estate security levy (annual)', amount: 120000 }]),
    status: 'active', authority_status: 'verified', authority_type: 'owner', last_confirmed_at: daysAgo(1),
  },
  {
    owner_id: tunde, title: '600sqm residential plot with C of O in Ibeju-Lekki', listing_type: 'sale', property_type: 'land',
    bedrooms: 0, bathrooms: 0, state: 'Lagos', city: 'Ibeju-Lekki', area: 'Eleko', address: 'Eleko Beach Road',
    description: 'Dry, fenced plot with Certificate of Occupancy. Survey plan and deed available for your lawyer to inspect.',
    price: 25000000, price_period: 'total', legal_fee: 1250000,
    other_charges: JSON.stringify([{ label: 'Survey & documentation', amount: 500000 }]),
    status: 'active', authority_status: 'verified', authority_type: 'owner', last_confirmed_at: daysAgo(4),
  },
  {
    owner_id: ada, title: '3-bedroom flat in Yaba (not confirmed recently)', listing_type: 'rent', property_type: 'flat',
    bedrooms: 3, bathrooms: 3, state: 'Lagos', city: 'Yaba', area: 'Sabo', address: '22 Hughes Avenue',
    description: 'Demo listing that has gone stale because the agent did not re-confirm availability within 14 days.',
    price: 3200000, price_period: 'year', agency_fee: 320000, legal_fee: 320000,
    status: 'stale', last_confirmed_at: daysAgo(20),
  },
  {
    owner_id: musa, title: '3-bedroom terrace in Wuse 2', listing_type: 'rent', property_type: 'terrace',
    bedrooms: 3, bathrooms: 4, state: 'FCT', city: 'Abuja', area: 'Wuse 2', address: 'Off Aminu Kano Crescent',
    description: 'Demo listing waiting for the advertiser identity check. It goes live once an admin verifies Musa.',
    price: 7000000, price_period: 'year', agency_fee: 700000, legal_fee: 700000, caution_deposit: 500000,
    status: 'pending_identity',
  },
];

const ids = [];
for (const l of listings) ids.push((await query('INSERT INTO listings SET ?', [l])).insertId);

// Reputation data for Ada: a completed inspection, a confirmed deal and a review.
await query(`INSERT INTO inspections (listing_id, requester_id, preferred_date, preferred_time, status)
  VALUES (?, ?, CURDATE() - INTERVAL 10 DAY, 'morning', 'completed')`, [ids[0], chioma]);
await query(`INSERT INTO transactions (listing_id, agent_id, client_id, kind, amount, status, responded_at)
  VALUES (?, ?, ?, 'rent', 900000, 'confirmed', NOW())`, [ids[1], ada, chioma]);
await query(`INSERT INTO reviews (agent_id, reviewer_id, basis, rating, body)
  VALUES (?, ?, 'transaction', 5, 'Ada showed us the flat the same week, every fee matched the listing, and the landlord was real.')`, [ada, chioma]);
await query(`INSERT INTO messages (listing_id, sender_id, recipient_id, body) VALUES (?, ?, ?, ?)`,
  [ids[2], chioma, tunde, 'Good afternoon sir, is the Gwarinpa duplex still available? Can I inspect on Saturday?']);

await pool.end();
console.log(`Seeded. All demo accounts use password ${process.env.SEED_PASSWORD ? "SEED_PASSWORD (from your env file)" : `"${PASSWORD}"`}:
  admin@9jalistings.test  (admin)
  ada@agent.test          (verified agent, Pro plan)
  tunde@landlord.test     (verified landlord)
  musa@agent.test         (agent, identity pending)
  chioma@seeker.test      (renter)`);
void admin;
