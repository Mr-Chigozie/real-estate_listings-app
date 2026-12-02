-- 9jalistings.com schema (MySQL 8+)
-- All money values are whole Naira.

CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  phone VARCHAR(20) NOT NULL,
  password_hash VARCHAR(100) NOT NULL,
  role ENUM('seeker','agent','landlord','admin') NOT NULL DEFAULT 'seeker',
  business_name VARCHAR(150) NULL,
  bio TEXT NULL,
  -- Identity: "is this person who they say they are?"
  identity_status ENUM('unverified','pending','verified','rejected') NOT NULL DEFAULT 'unverified',
  identity_doc_type VARCHAR(30) NULL,
  identity_doc_last4 VARCHAR(4) NULL,
  identity_doc_file VARCHAR(80) NULL,
  identity_note VARCHAR(255) NULL,
  identity_verified_at DATETIME NULL,
  plan ENUM('free','pro','agency') NOT NULL DEFAULT 'free',
  plan_expires_at DATETIME NULL,
  -- Login tokens issued before this time are rejected (set on password reset).
  password_changed_at DATETIME(3) NULL,
  -- Blocking: suspended users can't sign in and their listings are hidden.
  status ENUM('active','suspended') NOT NULL DEFAULT 'active',
  suspended_reason VARCHAR(255) NULL,
  suspended_at DATETIME NULL,
  -- "Sign out everywhere": tokens issued before this time are rejected.
  sessions_revoked_at DATETIME(3) NULL,
  -- Two-step sign-in (authenticator app). Secret is AES-GCM encrypted; enabled once confirmed.
  totp_secret VARCHAR(255) NULL,
  totp_enabled_at DATETIME NULL,
  totp_last_step BIGINT NULL,
  -- Responsiveness, recalculated by a scheduled job from the last 90 days of messages.
  response_minutes INT UNSIGNED NULL,
  response_rate DECIMAL(4,3) NULL,
  -- 1 = ranked lower in search (slow replies, or upheld bait/already-taken reports).
  search_penalty TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Admin-editable app settings, one JSON document per section (site, features, listings, payments, blocklist).
CREATE TABLE IF NOT EXISTS settings (
  section VARCHAR(40) PRIMARY KEY,
  value TEXT NOT NULL,
  updated_by INT UNSIGNED NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- Uploaded files when STORAGE_DRIVER=db (used on Vercel, whose disk is read-only).
CREATE TABLE IF NOT EXISTS files (
  name VARCHAR(80) PRIMARY KEY,
  visibility ENUM('public','private') NOT NULL,
  mime VARCHAR(60) NOT NULL,
  size INT UNSIGNED NOT NULL,
  data MEDIUMBLOB NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Every admin action, for accountability.
CREATE TABLE IF NOT EXISTS admin_audit (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  admin_id INT UNSIGNED NOT NULL,
  action VARCHAR(60) NOT NULL,
  target VARCHAR(120) NULL,
  details TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_audit_created (created_at),
  CONSTRAINT fk_audit_admin FOREIGN KEY (admin_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS password_resets (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_resets_user (user_id),
  CONSTRAINT fk_reset_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS listings (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id INT UNSIGNED NOT NULL,
  title VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  listing_type ENUM('rent','sale','shortlet') NOT NULL,
  property_type ENUM('flat','duplex','bungalow','terrace','self_contain','room','land','commercial') NOT NULL,
  bedrooms TINYINT UNSIGNED NOT NULL DEFAULT 0,
  bathrooms TINYINT UNSIGNED NOT NULL DEFAULT 0,
  furnishing ENUM('unfurnished','semi_furnished','furnished') NULL,
  state VARCHAR(60) NOT NULL,
  city VARCHAR(80) NOT NULL,
  area VARCHAR(120) NOT NULL,
  address VARCHAR(255) NOT NULL,
  -- Map pin. Exact only for the owner and confirmed inspections; others get ~1 km precision.
  lat DECIMAL(9,6) NULL,
  lng DECIMAL(9,6) NULL,
  -- Transparent pricing: every charge is stored separately
  price BIGINT UNSIGNED NOT NULL,
  price_period ENUM('year','month','night','total') NOT NULL,
  agency_fee BIGINT UNSIGNED NOT NULL DEFAULT 0,
  legal_fee BIGINT UNSIGNED NOT NULL DEFAULT 0,
  caution_deposit BIGINT UNSIGNED NOT NULL DEFAULT 0,
  service_charge BIGINT UNSIGNED NOT NULL DEFAULT 0,
  -- Optional fee to view the property, paid through the platform and held until the inspection happens.
  inspection_fee INT UNSIGNED NOT NULL DEFAULT 0,
  other_charges JSON NULL,
  -- Title document the advertiser says the property has (required for sales and land).
  title_document ENUM('c_of_o','governors_consent','deed_of_assignment','registered_survey','gazette','excision','allocation_letter','receipt_only','none') NULL,
  -- Set when a moderator has seen that title document; cleared if the declared title changes.
  title_checked_at DATETIME NULL,
  -- Why the listing is under_review (e.g. reports, or a price far below similar listings).
  review_reason VARCHAR(160) NULL,
  status ENUM('pending_identity','active','stale','under_review','let','sold','withdrawn','removed') NOT NULL DEFAULT 'pending_identity',
  -- Authority: "may this person advertise THIS property?"
  authority_status ENUM('unverified','pending','verified','rejected') NOT NULL DEFAULT 'unverified',
  authority_type ENUM('owner','landlord_mandate','agency_agreement','developer') NULL,
  authority_doc_file VARCHAR(80) NULL,
  authority_note VARCHAR(255) NULL,
  -- Freshness: advertiser must re-confirm availability periodically
  last_confirmed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- Reminder is due again whenever this is older than last_confirmed_at.
  reminder_sent_at DATETIME NULL,
  featured_until DATETIME NULL,
  views INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_listings_search (status, state, city),
  INDEX idx_listings_owner (owner_id),
  CONSTRAINT fk_listings_owner FOREIGN KEY (owner_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS listing_images (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  listing_id INT UNSIGNED NOT NULL,
  url VARCHAR(255) NOT NULL,
  position SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  -- SHA-256 of the file, to spot the same photo reused on another advertiser's listing.
  hash CHAR(64) NULL,
  -- 64-bit visual fingerprint (dHash): still matches after resizing, re-compressing or screenshotting.
  phash BIGINT UNSIGNED NULL,
  INDEX idx_images_hash (hash),
  CONSTRAINT fk_images_listing FOREIGN KEY (listing_id) REFERENCES listings(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS inspections (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  listing_id INT UNSIGNED NOT NULL,
  requester_id INT UNSIGNED NOT NULL,
  preferred_date DATE NOT NULL,
  preferred_time VARCHAR(20) NOT NULL,
  mode ENUM('in_person','video') NOT NULL DEFAULT 'in_person',
  message VARCHAR(1000) NULL,
  status ENUM('requested','confirmed','declined','completed','cancelled','no_show') NOT NULL DEFAULT 'requested',
  advertiser_note VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_inspections_requester (requester_id),
  CONSTRAINT fk_insp_listing FOREIGN KEY (listing_id) REFERENCES listings(id),
  CONSTRAINT fk_insp_requester FOREIGN KEY (requester_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS messages (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  listing_id INT UNSIGNED NOT NULL,
  sender_id INT UNSIGNED NOT NULL,
  recipient_id INT UNSIGNED NOT NULL,
  body TEXT NOT NULL,
  -- Set when the message records an offer being made or answered; the chat shows it as an offer card.
  offer_id INT UNSIGNED NULL,
  read_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_messages_recipient (recipient_id),
  INDEX idx_messages_sender (sender_id),
  CONSTRAINT fk_msg_listing FOREIGN KEY (listing_id) REFERENCES listings(id),
  CONSTRAINT fk_msg_sender FOREIGN KEY (sender_id) REFERENCES users(id),
  CONSTRAINT fk_msg_recipient FOREIGN KEY (recipient_id) REFERENCES users(id)
);

-- A transaction counts toward reputation only once the client confirms it.
CREATE TABLE IF NOT EXISTS transactions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  listing_id INT UNSIGNED NULL,
  agent_id INT UNSIGNED NOT NULL,
  client_id INT UNSIGNED NOT NULL,
  kind ENUM('rent','sale','shortlet') NOT NULL,
  amount BIGINT UNSIGNED NOT NULL,
  status ENUM('pending_client','confirmed','disputed') NOT NULL DEFAULT 'pending_client',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  responded_at DATETIME NULL,
  CONSTRAINT fk_tx_listing FOREIGN KEY (listing_id) REFERENCES listings(id),
  CONSTRAINT fk_tx_agent FOREIGN KEY (agent_id) REFERENCES users(id),
  CONSTRAINT fk_tx_client FOREIGN KEY (client_id) REFERENCES users(id)
);

-- Reviews are only accepted from people with a confirmed transaction
-- or a completed inspection with the advertiser.
CREATE TABLE IF NOT EXISTS reviews (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  agent_id INT UNSIGNED NOT NULL,
  reviewer_id INT UNSIGNED NOT NULL,
  basis ENUM('transaction','inspection') NOT NULL,
  rating TINYINT UNSIGNED NOT NULL,
  body TEXT NOT NULL,
  agent_response TEXT NULL,
  status ENUM('published','hidden') NOT NULL DEFAULT 'published',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_review_pair (agent_id, reviewer_id),
  CONSTRAINT fk_review_agent FOREIGN KEY (agent_id) REFERENCES users(id),
  CONSTRAINT fk_review_reviewer FOREIGN KEY (reviewer_id) REFERENCES users(id)
);

-- Fraud reports and complaints. Evidence files are private (admin-only).
CREATE TABLE IF NOT EXISTS reports (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  listing_id INT UNSIGNED NULL,
  agent_id INT UNSIGNED NULL,
  reporter_id INT UNSIGNED NOT NULL,
  reason ENUM('fake_listing','already_taken','bait_and_switch','price_mismatch','upfront_payment_request','impersonation','agent_misconduct','other') NOT NULL,
  details TEXT NOT NULL,
  evidence JSON NULL,
  status ENUM('open','upheld','dismissed') NOT NULL DEFAULT 'open',
  resolution_note VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at DATETIME NULL,
  INDEX idx_reports_listing (listing_id, status),
  CONSTRAINT fk_report_listing FOREIGN KEY (listing_id) REFERENCES listings(id),
  CONSTRAINT fk_report_agent FOREIGN KEY (agent_id) REFERENCES users(id),
  CONSTRAINT fk_report_reporter FOREIGN KEY (reporter_id) REFERENCES users(id)
);

-- Onboarding questionnaire progress and answers (one row per user).
-- answers is JSON text; TEXT keeps it portable between MySQL and MariaDB.
CREATE TABLE IF NOT EXISTS onboarding (
  user_id INT UNSIGNED PRIMARY KEY,
  path ENUM('seeker','owner') NULL,
  answers TEXT NOT NULL,
  step VARCHAR(40) NULL,
  completed_at DATETIME NULL,
  alerts_enabled TINYINT(1) NOT NULL DEFAULT 0,
  last_alert_at DATETIME NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_onboarding_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS payments (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  purpose ENUM('promotion','subscription','inspection_fee','deal') NOT NULL,
  plan VARCHAR(30) NOT NULL,
  listing_id INT UNSIGNED NULL,
  inspection_id INT UNSIGNED NULL,
  deal_id INT UNSIGNED NULL,
  amount BIGINT UNSIGNED NOT NULL,
  reference VARCHAR(64) NOT NULL UNIQUE,
  provider ENUM('paystack','mock') NOT NULL,
  status ENUM('pending','success','failed') NOT NULL DEFAULT 'pending',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  paid_at DATETIME NULL,
  CONSTRAINT fk_pay_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_pay_listing FOREIGN KEY (listing_id) REFERENCES listings(id)
);

-- Request counters for rate limiting (see middleware/rateLimit.js). One row per bucket,
-- e.g. "login:203.0.113.7"; the count resets when a new time window starts.
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket VARCHAR(191) PRIMARY KEY,
  window_start INT UNSIGNED NOT NULL,
  hits INT UNSIGNED NOT NULL DEFAULT 1,
  KEY idx_rate_window (window_start)
);

-- Listings a user has saved ("favourites").
CREATE TABLE IF NOT EXISTS saved_listings (
  user_id INT UNSIGNED NOT NULL,
  listing_id INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, listing_id),
  INDEX idx_saved_listing (listing_id),
  CONSTRAINT fk_saved_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_saved_listing FOREIGN KEY (listing_id) REFERENCES listings(id) ON DELETE CASCADE
);

-- Possible duplicate listings for moderators: the same address listed by different advertisers,
-- or the same photo file used on another advertiser's listing.
CREATE TABLE IF NOT EXISTS listing_flags (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  listing_id INT UNSIGNED NOT NULL,
  other_listing_id INT UNSIGNED NOT NULL,
  reason ENUM('same_address','same_photo') NOT NULL,
  status ENUM('open','dismissed','actioned') NOT NULL DEFAULT 'open',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_by INT UNSIGNED NULL,
  resolved_at DATETIME NULL,
  UNIQUE KEY uq_flag (listing_id, other_listing_id, reason),
  INDEX idx_flags_status (status),
  CONSTRAINT fk_flag_listing FOREIGN KEY (listing_id) REFERENCES listings(id) ON DELETE CASCADE,
  CONSTRAINT fk_flag_other FOREIGN KEY (other_listing_id) REFERENCES listings(id) ON DELETE CASCADE
);

-- History of every change to a listing, by its owner or by moderators.
CREATE TABLE IF NOT EXISTS listing_events (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  listing_id INT UNSIGNED NOT NULL,
  actor_id INT UNSIGNED NULL,
  action VARCHAR(40) NOT NULL,
  details JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_events_listing (listing_id, id),
  CONSTRAINT fk_event_listing FOREIGN KEY (listing_id) REFERENCES listings(id) ON DELETE CASCADE
);

-- Single-use backup codes for two-step sign-in (SHA-256 hashes only).
CREATE TABLE IF NOT EXISTS user_recovery_codes (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  code_hash CHAR(64) NOT NULL,
  used_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_recovery (user_id, code_hash),
  CONSTRAINT fk_recovery_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Inspection-fee escrow. The renter pays through the platform; the money is held until the
-- inspection happens (released to the advertiser's earnings) or doesn't (refunded).
CREATE TABLE IF NOT EXISTS inspection_fees (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  inspection_id INT UNSIGNED NOT NULL UNIQUE,
  payer_id INT UNSIGNED NOT NULL,
  payee_id INT UNSIGNED NOT NULL,
  amount INT UNSIGNED NOT NULL,
  -- Platform's share, kept on release (0 by default; set in Admin → Payments).
  platform_fee INT UNSIGNED NOT NULL DEFAULT 0,
  payment_id INT UNSIGNED NULL,
  status ENUM('pending','held','released','refunded','disputed') NOT NULL DEFAULT 'pending',
  -- The advertiser gives this code to the visitor at the property; entering it releases the fee.
  checkin_code CHAR(6) NOT NULL,
  -- Wrong codes entered; the code locks after a few so it can't be guessed.
  checkin_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  -- When the fee releases automatically unless the renter disputes (set when marked done / no-show).
  release_after DATETIME NULL,
  outcome VARCHAR(160) NULL,
  dispute_note VARCHAR(1000) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  held_at DATETIME NULL,
  settled_at DATETIME NULL,
  INDEX idx_fees_payee (payee_id, status),
  INDEX idx_fees_status (status),
  CONSTRAINT fk_fee_inspection FOREIGN KEY (inspection_id) REFERENCES inspections(id),
  CONSTRAINT fk_fee_payer FOREIGN KEY (payer_id) REFERENCES users(id),
  CONSTRAINT fk_fee_payee FOREIGN KEY (payee_id) REFERENCES users(id)
);

-- Advertisers withdrawing released inspection fees to their bank account; an admin pays them.
CREATE TABLE IF NOT EXISTS payouts (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  amount INT UNSIGNED NOT NULL,
  bank_name VARCHAR(80) NOT NULL,
  account_number CHAR(10) NOT NULL,
  account_name VARCHAR(120) NOT NULL,
  status ENUM('requested','paid','rejected') NOT NULL DEFAULT 'requested',
  reference VARCHAR(80) NULL,
  note VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  processed_at DATETIME NULL,
  processed_by INT UNSIGNED NULL,
  INDEX idx_payouts_user (user_id),
  INDEX idx_payouts_status (status),
  CONSTRAINT fk_payout_user FOREIGN KEY (user_id) REFERENCES users(id)
);

-- Formal offers made inside the chat. A counter-offer is a new row pointing at the one it answers.
CREATE TABLE IF NOT EXISTS offers (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  reference VARCHAR(20) NOT NULL UNIQUE,
  listing_id INT UNSIGNED NOT NULL,
  -- The prospective tenant/buyer and the advertiser; fixed for the whole negotiation.
  client_id INT UNSIGNED NOT NULL,
  owner_id INT UNSIGNED NOT NULL,
  sender_id INT UNSIGNED NOT NULL,
  parent_id INT UNSIGNED NULL,
  amount BIGINT UNSIGNED NOT NULL,
  move_in_date DATE NULL,
  lease_months SMALLINT UNSIGNED NULL,
  conditions VARCHAR(1000) NULL,
  status ENUM('pending','accepted','declined','countered','withdrawn','expired') NOT NULL DEFAULT 'pending',
  -- Listing price and fees when accepted, so the letter doesn't change if the listing is edited later.
  terms_snapshot TEXT NULL,
  expires_at DATETIME NOT NULL,
  responded_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_offers_thread (listing_id, client_id),
  CONSTRAINT fk_offer_listing FOREIGN KEY (listing_id) REFERENCES listings(id),
  CONSTRAINT fk_offer_client FOREIGN KEY (client_id) REFERENCES users(id),
  CONSTRAINT fk_offer_owner FOREIGN KEY (owner_id) REFERENCES users(id),
  CONSTRAINT fk_offer_parent FOREIGN KEY (parent_id) REFERENCES offers(id)
);

-- Deal escrow: a tenant pays the move-in money for an accepted offer through the platform. We hold it
-- until both sides confirm the handover (or the tenant stays silent for the review window), then it
-- goes to the advertiser's earnings. Refunded if the deal is cancelled or the handover never happens.
CREATE TABLE IF NOT EXISTS deals (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  reference VARCHAR(20) NOT NULL UNIQUE,
  offer_id INT UNSIGNED NOT NULL UNIQUE,
  listing_id INT UNSIGNED NOT NULL,
  payer_id INT UNSIGNED NOT NULL,
  payee_id INT UNSIGNED NOT NULL,
  -- What the tenant agreed to pay (the offer's locked move-in total), itemised in `items`.
  amount BIGINT UNSIGNED NOT NULL,
  items TEXT NOT NULL,
  -- Card/transfer processing charge, paid by the tenant on top of the amount (not refundable).
  processing_fee INT UNSIGNED NOT NULL DEFAULT 0,
  -- Platform commission kept on release (0 by default; set in Admin → Payments).
  commission INT UNSIGNED NOT NULL DEFAULT 0,
  move_in_date DATE NULL,
  payment_id INT UNSIGNED NULL,
  status ENUM('pending','held','handed_over','released','refunded','disputed','cancelled') NOT NULL DEFAULT 'pending',
  handed_over_at DATETIME NULL,
  payer_confirmed_at DATETIME NULL,
  -- Released automatically at this time unless the tenant raises a problem (set at handover).
  release_after DATETIME NULL,
  dispute_by INT UNSIGNED NULL,
  dispute_note VARCHAR(1000) NULL,
  outcome VARCHAR(200) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  held_at DATETIME NULL,
  settled_at DATETIME NULL,
  INDEX idx_deals_listing (listing_id, status),
  INDEX idx_deals_payee (payee_id, status),
  INDEX idx_deals_payer (payer_id),
  CONSTRAINT fk_deal_offer FOREIGN KEY (offer_id) REFERENCES offers(id),
  CONSTRAINT fk_deal_listing FOREIGN KEY (listing_id) REFERENCES listings(id),
  CONSTRAINT fk_deal_payer FOREIGN KEY (payer_id) REFERENCES users(id),
  CONSTRAINT fk_deal_payee FOREIGN KEY (payee_id) REFERENCES users(id)
);
