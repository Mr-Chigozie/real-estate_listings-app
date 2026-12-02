import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { notifyAuthorityDecision, notifyIdentityDecision, notifyReportResolved } from '../services/notifications.js';
import { logListingEvent } from '../services/listingEvents.js';
import { PRICE_CHECK_REASON, findPriceAnomaly } from '../services/priceCheck.js';
import { getSettings } from '../services/settings.js';
import { readFile } from '../services/storage.js';
import { HttpError, parseId, parseJsonArray } from '../utils.js';

const router = Router();
router.use(requireRole('admin'));

router.get('/queue', async (_req, res) => {
  const identities = await query(
    `SELECT id, name, email, phone, role, business_name, identity_doc_type, identity_doc_last4, identity_doc_file, created_at
     FROM users WHERE identity_status = 'pending' ORDER BY id ASC`,
  );
  const authorities = await query(
    `SELECT l.id, l.title, l.area, l.city, l.state, l.address, l.authority_type, l.authority_doc_file, l.title_document,
       u.id AS owner_id, u.name AS owner_name, u.identity_status AS owner_identity
     FROM listings l JOIN users u ON u.id = l.owner_id WHERE l.authority_status = 'pending' ORDER BY l.id ASC`,
  );
  const reports = await query(
    `SELECT r.*, l.title AS listing_title, l.status AS listing_status, a.name AS agent_name, rp.name AS reporter_name,
       (SELECT COUNT(*) FROM reports r2 WHERE r2.agent_id = r.agent_id AND r2.status = 'upheld') AS agent_upheld
     FROM reports r
     LEFT JOIN listings l ON l.id = r.listing_id
     LEFT JOIN users a ON a.id = r.agent_id
     JOIN users rp ON rp.id = r.reporter_id
     WHERE r.status = 'open' ORDER BY r.id ASC`,
  );
  const underReview = await query(
    `SELECT l.id, l.title, l.review_reason, l.price, l.price_period, l.state, l.city, l.listing_type, l.property_type,
       l.bedrooms, u.name AS owner_name
     FROM listings l JOIN users u ON u.id = l.owner_id
     WHERE l.status = 'under_review' ORDER BY l.updated_at ASC`,
  );
  for (const l of underReview) {
    if (l.review_reason === PRICE_CHECK_REASON) {
      l.typical_price = (await findPriceAnomaly(l, l.id))?.median ?? null;
    }
  }
  const duplicates = await query(
    `SELECT f.id, f.reason, f.created_at,
       a.id AS a_id, a.title AS a_title, a.status AS a_status, a.address AS a_address, a.city AS a_city, a.created_at AS a_created,
       ua.id AS a_owner_id, ua.name AS a_owner,
       b.id AS b_id, b.title AS b_title, b.status AS b_status, b.address AS b_address, b.city AS b_city, b.created_at AS b_created,
       ub.id AS b_owner_id, ub.name AS b_owner
     FROM listing_flags f
     JOIN listings a ON a.id = f.listing_id JOIN users ua ON ua.id = a.owner_id
     JOIN listings b ON b.id = f.other_listing_id JOIN users ub ON ub.id = b.owner_id
     WHERE f.status = 'open' ORDER BY f.id ASC LIMIT 100`,
  );
  res.json({
    identities,
    authorities,
    duplicates,
    reports: reports.map((r) => ({ ...r, evidence: parseJsonArray(r.evidence) })),
    underReview,
  });
});

router.get('/stats', async (_req, res) => {
  const [row] = await query(
    `SELECT
       (SELECT COUNT(*) FROM users) AS users,
       (SELECT COUNT(*) FROM users WHERE role IN ('agent','landlord')) AS advertisers,
       (SELECT COUNT(*) FROM users WHERE identity_status = 'verified') AS verified_users,
       (SELECT COUNT(*) FROM listings WHERE status = 'active') AS active_listings,
       (SELECT COUNT(*) FROM listings WHERE status = 'stale') AS stale_listings,
       (SELECT COUNT(*) FROM inspections) AS inspections,
       (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE status = 'success' AND purpose NOT IN ('inspection_fee','deal')) AS revenue`,
  );
  res.json({ stats: row });
});

const decisionSchema = z.object({
  decision: z.enum(['verified', 'rejected']),
  note: z.string().trim().max(255).optional(),
  // Authority checks only: the uploaded document is the declared title document, and it checks out.
  titleChecked: z.boolean().optional(),
});

router.post('/users/:id/identity', async (req, res) => {
  const id = parseId(req.params.id);
  const { decision, note } = decisionSchema.parse(req.body);
  const result = await query(
    `UPDATE users SET identity_status = ?, identity_note = ?, identity_verified_at = IF(? = 'verified', NOW(), NULL)
     WHERE id = ? AND identity_status = 'pending'`,
    [decision, note || null, decision, id],
  );
  if (!result.affectedRows) throw new HttpError(404, 'No pending identity check for this user');
  if (decision === 'verified') {
    // Listings waiting on identity go live now.
    await query(
      `UPDATE listings SET status = 'active', last_confirmed_at = NOW() WHERE owner_id = ? AND status = 'pending_identity'`,
      [id],
    );
  }
  notifyIdentityDecision(id, decision, note);
  await audit(req.user.id, `identity.${decision}`, `user #${id}`, note);
  res.json({ ok: true });
});

router.post('/listings/:id/authority', async (req, res) => {
  const id = parseId(req.params.id);
  const { decision, note, titleChecked } = decisionSchema.parse(req.body);
  const markTitle = decision === 'verified' && titleChecked;
  const result = await query(
    `UPDATE listings SET authority_status = ?, authority_note = ?,
       title_checked_at = IF(? AND title_document IS NOT NULL AND title_document <> 'none', NOW(), title_checked_at)
     WHERE id = ? AND authority_status = 'pending'`,
    [decision, note || null, markTitle ? 1 : 0, id],
  );
  if (!result.affectedRows) throw new HttpError(404, 'No pending authority check for this listing');
  notifyAuthorityDecision(id, decision, note);
  await audit(req.user.id, `authority.${decision}`, `listing #${id}`, note);
  await logListingEvent(id, req.user.id, `authority_${decision}`, { ...(note && { note }), ...(markTitle && { titleChecked: true }) });
  res.json({ ok: true });
});

const moderateSchema = z.object({ status: z.enum(['active', 'removed']) });

router.post('/listings/:id/moderate', async (req, res) => {
  const id = parseId(req.params.id);
  const { status } = moderateSchema.parse(req.body);
  const [listing] = await query(
    `SELECT l.status, u.identity_status FROM listings l JOIN users u ON u.id = l.owner_id WHERE l.id = ?`,
    [id],
  );
  if (!listing) throw new HttpError(404, 'Listing not found');

  if (status === 'removed') {
    if (listing.status === 'removed') throw new HttpError(409, 'This listing is already removed');
    await query(`UPDATE listings SET status = 'removed', featured_until = NULL WHERE id = ?`, [id]);
    await audit(req.user.id, 'listing.remove', `listing #${id}`, `${listing.status} → removed`);
    await logListingEvent(id, req.user.id, 'moderator_removed', { from: listing.status });
    return res.json({ ok: true, status: 'removed' });
  }

  // Restore applies only to listings moderators took down. It must not revive a listing the
  // owner closed (let/sold/withdrawn) or bypass the identity check.
  if (!['under_review', 'removed'].includes(listing.status)) {
    throw new HttpError(409, `Only hidden or removed listings can be restored (this one is ${listing.status})`);
  }
  const mustVerify = getSettings().listings.requireIdentityToPublish;
  const next = listing.identity_status === 'verified' || !mustVerify ? 'active' : 'pending_identity';
  await query(
    `UPDATE listings SET status = ?, review_reason = NULL, last_confirmed_at = IF(? = 'active', NOW(), last_confirmed_at) WHERE id = ?`,
    [next, next, id],
  );
  await audit(req.user.id, 'listing.restore', `listing #${id}`, `${listing.status} → ${next}`);
  await logListingEvent(id, req.user.id, 'moderator_restored', { from: listing.status, to: next });
  res.json({ ok: true, status: next });
});

// Possible duplicates: "not a duplicate" (dismiss) or remove one of the two listings.
const flagSchema = z.object({
  action: z.enum(['dismiss', 'remove']),
  removeListingId: z.coerce.number().int().positive().optional(),
});

router.post('/flags/:id/resolve', async (req, res) => {
  const id = parseId(req.params.id);
  const { action, removeListingId } = flagSchema.parse(req.body);
  const [flag] = await query(`SELECT * FROM listing_flags WHERE id = ? AND status = 'open'`, [id]);
  if (!flag) throw new HttpError(404, 'No open duplicate flag with this id');
  if (action === 'remove') {
    if (![flag.listing_id, flag.other_listing_id].includes(removeListingId)) {
      throw new HttpError(400, 'Choose one of the two flagged listings to remove');
    }
    await query(`UPDATE listings SET status = 'removed', featured_until = NULL WHERE id = ?`, [removeListingId]);
    await logListingEvent(removeListingId, req.user.id, 'moderator_removed', { reason: `duplicate (${flag.reason})` });
  }
  await query(
    `UPDATE listing_flags SET status = ?, resolved_by = ?, resolved_at = NOW() WHERE id = ? AND status = 'open'`,
    [action === 'remove' ? 'actioned' : 'dismissed', req.user.id, id],
  );
  await audit(req.user.id, `duplicate.${action}`, `listings #${flag.listing_id} & #${flag.other_listing_id}`,
    action === 'remove' ? `removed #${removeListingId}` : flag.reason);
  res.json({ ok: true });
});

const resolveSchema = z.object({
  status: z.enum(['upheld', 'dismissed']),
  note: z.string().trim().max(500).optional(),
  removeListing: z.boolean().optional(),
});

router.post('/reports/:id/resolve', async (req, res) => {
  const id = parseId(req.params.id);
  const { status, note, removeListing } = resolveSchema.parse(req.body);
  const [report] = await query('SELECT * FROM reports WHERE id = ?', [id]);
  if (!report) throw new HttpError(404, 'Report not found');
  // Only an open report can be resolved, so two moderators can't flip an outcome (and email
  // the reporter twice) after it has been decided.
  const result = await query(
    `UPDATE reports SET status = ?, resolution_note = ?, resolved_at = NOW() WHERE id = ? AND status = 'open'`,
    [status, note || null, id],
  );
  if (!result.affectedRows) throw new HttpError(409, `This report was already ${report.status}`);
  if (status === 'upheld' && removeListing && report.listing_id) {
    await query(`UPDATE listings SET status = 'removed', featured_until = NULL WHERE id = ?`, [report.listing_id]);
    await logListingEvent(report.listing_id, req.user.id, 'moderator_removed', { reason: `report #${id} upheld` });
  }
  notifyReportResolved(id);
  await audit(req.user.id, `report.${status}`, `report #${id}`, [note, removeListing && 'listing removed'].filter(Boolean).join(' · ') || null);
  res.json({ ok: true });
});

// Private documents are only ever served to admins.
router.get('/files/:name', async (req, res) => {
  const file = await readFile(req.params.name, 'private');
  if (!file) throw new HttpError(404, 'File not found');
  res.set({ 'Content-Type': file.mime, 'Cache-Control': 'private, no-store' }).send(file.buffer);
});

export default router;
