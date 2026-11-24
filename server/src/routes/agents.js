import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { activeListingsByOwner } from '../services/listings.js';
import { agentStats, reviewBasis } from '../services/reputation.js';
import { assertFeature, assertNoBlockedPhrases, getSettings } from '../services/settings.js';
import { HttpError, parseId } from '../utils.js';

const router = Router();

router.get('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const [agent] = await query(
    `SELECT id, name, business_name, bio, role, identity_status, created_at FROM users
     WHERE id = ? AND role IN ('agent','landlord')`,
    [id],
  );
  if (!agent) throw new HttpError(404, 'Advertiser not found');

  const reviews = await query(
    `SELECT r.id, r.rating, r.body, r.basis, r.agent_response, r.created_at,
       SUBSTRING_INDEX(u.name, ' ', 1) AS reviewer_first_name
     FROM reviews r JOIN users u ON u.id = r.reviewer_id
     WHERE r.agent_id = ? AND r.status = 'published' ORDER BY r.created_at DESC LIMIT 50`,
    [id],
  );
  res.json({
    agent,
    stats: await agentStats(id),
    reviews,
    listings: await activeListingsByOwner(id),
  });
});

router.get('/:id/can-review', requireAuth, async (req, res) => {
  const id = parseId(req.params.id);
  const basis = id === req.user.id ? null : await reviewBasis(id, req.user.id);
  const existing = await query('SELECT id FROM reviews WHERE agent_id = ? AND reviewer_id = ?', [id, req.user.id]);
  res.json({ canReview: getSettings().features.reviews && Boolean(basis) && !existing.length, basis, alreadyReviewed: existing.length > 0 });
});

const reviewSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  body: z.string().trim().min(20, 'Reviews must be at least 20 characters').max(2000),
});

router.post('/:id/reviews', requireAuth, async (req, res) => {
  const agentId = parseId(req.params.id);
  assertFeature('reviews', 'Reviews are turned off at the moment');
  const data = reviewSchema.parse(req.body);
  assertNoBlockedPhrases(data.body);
  if (agentId === req.user.id) throw new HttpError(400, 'You cannot review yourself');

  const basis = await reviewBasis(agentId, req.user.id);
  if (!basis) {
    throw new HttpError(403, 'Only people with a confirmed transaction or completed inspection can review this advertiser');
  }
  try {
    await query('INSERT INTO reviews (agent_id, reviewer_id, basis, rating, body) VALUES (?, ?, ?, ?, ?)', [
      agentId, req.user.id, basis, data.rating, data.body,
    ]);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'You have already reviewed this advertiser');
    throw err;
  }
  res.status(201).json({ ok: true });
});

const responseSchema = z.object({ response: z.string().trim().min(5).max(2000) });

// Right of reply: the advertiser may respond once to each review.
router.post('/reviews/:reviewId/response', requireAuth, async (req, res) => {
  const reviewId = parseId(req.params.reviewId);
  const { response } = responseSchema.parse(req.body);
  const [review] = await query('SELECT id, agent_id, agent_response FROM reviews WHERE id = ?', [reviewId]);
  if (!review) throw new HttpError(404, 'Review not found');
  if (review.agent_id !== req.user.id) throw new HttpError(403, 'You can only respond to reviews about you');
  if (review.agent_response) throw new HttpError(409, 'You have already responded to this review');
  await query('UPDATE reviews SET agent_response = ? WHERE id = ?', [response, reviewId]);
  res.json({ ok: true });
});

export default router;
