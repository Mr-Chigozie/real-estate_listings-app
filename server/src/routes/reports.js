import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { logListingEvent } from '../services/listingEvents.js';
import { getSettings } from '../services/settings.js';
import { privateUpload } from '../upload.js';
import { HttpError } from '../utils.js';

const router = Router();
router.use(requireAuth);

const reportSchema = z
  .object({
    listingId: z.coerce.number().int().positive().optional(),
    agentId: z.coerce.number().int().positive().optional(),
    reason: z.enum([
      'fake_listing', 'already_taken', 'bait_and_switch', 'price_mismatch', 'upfront_payment_request',
      'impersonation', 'agent_misconduct', 'other',
    ]),
    details: z.string().trim().min(20, 'Please describe what happened (at least 20 characters)').max(4000),
  })
  .refine((d) => d.listingId || d.agentId, { message: 'Choose a listing or an agent to report' });

router.post('/', privateUpload.array('evidence', 5), async (req, res) => {
  const data = reportSchema.parse(req.body);
  let agentId = data.agentId || null;

  if (data.listingId) {
    const [listing] = await query('SELECT id, owner_id FROM listings WHERE id = ?', [data.listingId]);
    if (!listing) throw new HttpError(404, 'Listing not found');
    agentId = listing.owner_id;
  } else {
    // Reporting an advertiser directly: they must exist and actually be an agent or landlord.
    const [agent] = await query(`SELECT id FROM users WHERE id = ? AND role IN ('agent', 'landlord')`, [agentId]);
    if (!agent) throw new HttpError(404, 'Advertiser not found');
  }
  if (agentId === req.user.id) throw new HttpError(400, 'You cannot report yourself');

  const evidence = (req.files || []).map((f) => f.filename);
  const result = await query(
    'INSERT INTO reports (listing_id, agent_id, reporter_id, reason, details, evidence) VALUES (?, ?, ?, ?, ?, ?)',
    [data.listingId || null, agentId, req.user.id, data.reason, data.details, JSON.stringify(evidence)],
  );

  // Several independent reports hide the listing until a moderator reviews it.
  if (data.listingId) {
    const [{ reporters }] = await query(
      `SELECT COUNT(DISTINCT reporter_id) AS reporters FROM reports WHERE listing_id = ? AND status = 'open'`,
      [data.listingId],
    );
    if (Number(reporters) >= getSettings().listings.autoReviewReportThreshold) {
      const hidden = await query(
        `UPDATE listings SET status = 'under_review', review_reason = 'reports' WHERE id = ? AND status IN ('active','stale')`, [data.listingId],
      );
      if (hidden.affectedRows) {
        await logListingEvent(data.listingId, null, 'auto_hidden', { reason: `${reporters} users reported it` });
      }
    }
  }

  res.status(201).json({ id: result.insertId });
});

router.get('/mine', async (req, res) => {
  const reports = await query(
    `SELECT r.id, r.listing_id, r.agent_id, r.reason, r.status, r.resolution_note, r.created_at, l.title AS listing_title
     FROM reports r LEFT JOIN listings l ON l.id = r.listing_id WHERE r.reporter_id = ? ORDER BY r.id DESC`,
    [req.user.id],
  );
  res.json({ reports });
});

export default router;
