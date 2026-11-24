# 9jaListings (9jalistings.com)

A verified property marketplace for Nigeria. React (Vite) frontend, Node/Express API, MySQL database.

## What makes it different

| Feature | How it works |
|---|---|
| **Verified advertisers** | Two separate checks. *Identity* ("this person is real"): a government ID reviewed by an admin, and listings stay hidden until it passes. *Authority* ("they may advertise this property"): a title document, landlord mandate or agency agreement, checked for each listing and shown as its own badge. |
| **Fresh listings** | Advertisers must click "Still available" every 14 days. Listings that are not re-confirmed become `stale` and drop out of search (hourly job plus a check in every search query). |
| **Transparent pricing** | Rent/price, agency fee, legal fee, caution deposit, service charge and up to 10 other charges are stored separately. Renters see an itemised "total to move in". |
| **Direct communication** | Messages go straight to the advertiser. The phone number is shown only to signed-in users. Advertisers can reply only to people who contacted them first. |
| **Inspection scheduling** | Request → confirm/decline → completed / no-show. The exact street address is revealed only after the advertiser confirms an inspection. |
| **Fair reputation** | Deals count only after the *client* confirms them. Reviews are accepted only from people with a confirmed deal or a completed inspection. Advertisers get one public reply per review. Complaints count only once a moderator upholds them. |
| **Fraud reporting** | Reports come with private evidence uploads. When 3 different users report a listing, it is automatically hidden until an admin reviews it. |
| **Monetisation** | Featured listings (₦2k / ₦5k / ₦10k) and agent subscriptions (Pro ₦5k, Agency ₦15k per month), paid through Paystack. Browsing and contacting advertisers are always free. |

## Onboarding questionnaire (`/welcome`)

New sign-ups land here, and the home page links to it. The first question asks what brings the person to the site, then the flow branches.

- **Renting, buying, a shortlet or just exploring:** location (states and areas), property type, budget and bedrooms, move timeline, past frustrations (each answered with how the platform handles it), and email alerts. A live panel counts the matching listings as they answer. The result is their matches plus a "See all matches" search.
- **Landlord or agent:** portfolio size, markets, what they list, challenges, and whether their ID and documents are ready. A live panel previews their verified listing card and suggested plan. The result is a launch-plan checklist with real statuses: verify ID, post a first listing (form pre-filled), upload proof of authority, and choose a plan. A renter account that picks this path can switch to an advertiser account in one click.
- **Save and continue:** every answer is saved immediately in the browser, and also to the account when signed in (`onboarding` table). "Save & finish later" pauses the flow. Returning visitors see "Welcome back" with their progress, and the home page shows a "Pick up where you left off" card. Answers given while signed out are carried into the account at sign-up or sign-in.
- **Keyboard:** number keys pick an option and Enter continues.
- **Alerts:** if someone opts in, an hourly job emails them new matching listings, at most once a day.

## Admin console (`/admin`)

| Tab | What it does |
|---|---|
| **Moderation** | ID checks, authority checks, fraud reports, hidden listings |
| **Users** | Search and filter accounts; change roles; **block** (signs the person out everywhere, stops sign-in, hides their listings, emails them the reason) and unblock; sign out everywhere; give a complimentary plan |
| **Payments** | Paystack status and webhook URL; revenue; edit featured-listing prices, durations and on/off; edit plan names, prices, listing limits and features; billing period; payment history |
| **Settings** | Site name, tagline and support contacts; announcement banner; **maintenance mode** (read-only: everyone browses, only admins change things); feature switches (sign-ups, onboarding, reviews, alerts, featured listings, paid plans); listing rules (freshness window, reminder, auto-hide threshold, ID requirement, photo limit); **blocklist** (email domains, phone numbers, scam phrases in listings, messages and reviews) |
| **Audit log** | Every admin action, with before → after values |

Settings are stored in the `settings` table and apply as soon as they are saved, with no restart. Other server processes pick them up within 30 seconds. The server enforces every switch and rule, not just the UI. The Paystack secret key stays in `.env` and is never shown.

## Setup

Requirements: Node 20+, MySQL 8+ or MariaDB 10.4+ (XAMPP works).

`npm run db:init` is safe to re-run. Run it again after pulling changes so that new tables and columns get added to an existing database.

```bash
# 1. API
cd server
cp .env.example .env        # set DB_USER / DB_PASSWORD, and JWT_SECRET for production
npm install
npm run db:init             # creates the database and tables
npm run db:seed             # optional demo data (wipes existing rows)
npm run dev                 # http://localhost:4000

# 2. Web app (second terminal)
cd client
npm install
npm run dev                 # http://localhost:5173 (proxies /api to :4000)
```

Demo accounts (password `password123`):

- `admin@9jalistings.test`: admin; the moderation queue is at /admin
- `ada@agent.test`: verified agent on the Pro plan, with reviews and deals
- `tunde@landlord.test`: verified landlord
- `musa@agent.test`: agent whose ID check is pending (approve them in /admin)
- `chioma@seeker.test`: renter

## Email

If `SMTP_HOST` is empty, emails are **printed to the API terminal** instead of being sent, so you can copy links such as password-reset links straight from the console. To send real email, fill in `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and `MAIL_FROM` with details from any SMTP provider (Brevo, Mailgun, Amazon SES, Zoho, etc.).

Emails sent:

- Password reset link (expires in 1 hour, works once; resetting signs the user out everywhere)
- New message (only the first unread message in a conversation, so chats don't flood inboxes)
- Inspection requested, confirmed (with the address), declined, completed (with a review link), no-show or cancelled
- Deal recorded, asking the client to confirm or dispute
- Identity and authority check results
- Report outcome, sent to the reporter
- Payment receipt
- "Is your listing still available?" 3 days before a listing goes stale, then a notice when it is hidden

## Deploying to Vercel (online test site)

The repo deploys as one Vercel project. `client/` is built as the static site, and `api/index.js` runs the Express app as a serverless function (see `vercel.json`). On Vercel, the app differs from local in a few ways:

- **Database:** a hosted MySQL-compatible database is required, because Vercel can't reach XAMPP. **TiDB Cloud Starter** has a free tier (port 4000, TLS, no certificate file needed). Aiven's free MySQL plan is being retired on 21 Dec 2026; its paid Developer plan (about $5/month) also works, with its `ca.pem` set as `DB_SSL_CA_FILE`.
- **Uploads** are stored in the database (`files` table), because Vercel's disk is read-only. Each file can be up to 4 MB, and photos upload one at a time.
- **Scheduled jobs** (stale-listing reminders, alerts) run once a day via Vercel Cron, which calls `/api/cron/daily` with `CRON_SECRET`.
- **Payments** are simulated while `ALLOW_MOCK_PAYMENTS=true` and no Paystack key is set.
- **Emails** appear in Vercel → Project → Logs until SMTP is configured.

Steps:

1. Create the hosted database (e.g. a TiDB Cloud Starter cluster) and note its host, port, user and password.
2. `cd server`, copy `.env.production.example` to `.env.production`, and fill it in. Generate secrets with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
3. Run `npm run db:init:prod` to create the tables, then `npm run db:seed:prod` to load demo data. Seeding requires `SEED_PASSWORD`, so the public site never uses `password123`.
4. From the repo root, run `npx vercel login`, then `npx vercel link` to create the project.
5. Run `cd server && npm run vercel:env` to copy `.env.production` into Vercel. Secrets are piped and never printed.
6. From the repo root, run `npx vercel --prod`.

## Payments

If `PAYSTACK_SECRET_KEY` is empty, payments run in **mock mode**: they are approved instantly, but only outside production. With a key set, checkout redirects to Paystack, and the purchase is applied by either:

- `POST /api/payments/verify/:reference` (the user returns to `/payment/callback`), or
- the webhook `POST /api/payments/webhook` (signature-checked; set this URL in the Paystack dashboard).

Each payment is applied exactly once, even if both of these fire.

## Project layout

```
server/
  src/schema.sql          all tables
  src/config.js           plans, prices, freshness window, report threshold
  src/routes/             auth, listings, inspections, messages, reports,
                          agents (profiles/reviews), transactions, payments, admin
  src/services/           listing queries, reputation, Paystack
  src/jobs/freshness.js   marks unconfirmed listings stale, expires plans
  uploads/public          listing photos (served statically)
  uploads/private         ID docs, authority docs, evidence (admin-only endpoint)
client/
  src/pages/              Home (search), ListingDetail, ListingForm, Dashboard,
                          Messages, Account (ID verification), AgentProfile,
                          Pricing, PaymentCallback, Admin
```

## Before going live

- Set a strong `JWT_SECRET`, `NODE_ENV=production`, and `CLIENT_URL` to your domain.
- Move `uploads/` to object storage (S3, Cloudflare R2 or similar), and keep the private bucket private.
- Consider an automated NIN/BVN check (e.g. Dojah, Prembly, Smile ID) alongside the manual review.
- Add rate limiting (e.g. `express-rate-limit`) on auth, messages and reports.
- Configure SMTP for real email. SMS (e.g. Termii) is worth adding for inspection confirmations.
- Have your privacy policy reviewed for NDPA compliance, since you store ID documents.
