import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { publicWhere } from '../services/listings.js';
import { notifyInspectionRequested, notifyInspectionUpdated } from '../services/notifications.js';
import { HttpError, parseId } from '../utils.js';

const router = Router();
router.use(requireAuth);

const requestSchema = z.object({
  listingId: z.coerce.number().int().positive(),
  preferredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date'),
  preferredTime: z.enum(['morning', 'afternoon', 'evening']),
  // 'video': a live video-call tour, for people who can't visit yet (e.g. relocating or abroad).
  mode: z.enum(['in_person', 'video']).default('in_person'),
  message: z.string().trim().max(1000).optional(),
});

router.post('/', async (req, res) => {
  const data = requestSchema.parse(req.body);
  const date = new Date(`${data.preferredDate}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (Number.isNaN(date.getTime()) || date < today) throw new HttpError(400, 'Pick a date from today onwards');

  const [listing] = await query(`SELECT l.id, l.owner_id FROM listings l WHERE l.id = ? AND ${publicWhere()}`, [data.listingId]);
  if (!listing) throw new HttpError(404, 'This listing is no longer available');
  if (listing.owner_id === req.user.id) throw new HttpError(400, 'You cannot book an inspection on your own listing');

  const open = await query(
    `SELECT id FROM inspections WHERE listing_id = ? AND requester_id = ? AND status IN ('requested','confirmed')`,
    [listing.id, req.user.id],
  );
  if (open.length) throw new HttpError(409, 'You already have an open inspection request for this property');

  const result = await query(
    'INSERT INTO inspections (listing_id, requester_id, preferred_date, preferred_time, mode, message) VALUES (?, ?, ?, ?, ?, ?)',
    [listing.id, req.user.id, data.preferredDate, data.preferredTime, data.mode, data.message || null],
  );
  notifyInspectionRequested(result.insertId);
  res.status(201).json({ id: result.insertId });
});

// Both sides: inspections I requested, and inspections on my listings.
router.get('/mine', async (req, res) => {
  const requested = await query(
    `SELECT i.*, l.title AS listing_title, l.area, l.city, l.owner_id,
       u.name AS advertiser_name, IF(i.status IN ('confirmed','completed'), u.phone, NULL) AS advertiser_phone,
       IF(i.status IN ('confirmed','completed'), l.address, NULL) AS address
     FROM inspections i JOIN listings l ON l.id = i.listing_id JOIN users u ON u.id = l.owner_id
     WHERE i.requester_id = ? ORDER BY i.preferred_date DESC, i.id DESC`,
    [req.user.id],
  );
  const received = await query(
    `SELECT i.*, l.title AS listing_title, l.area, l.city, u.name AS requester_name, u.phone AS requester_phone
     FROM inspections i JOIN listings l ON l.id = i.listing_id JOIN users u ON u.id = i.requester_id
     WHERE l.owner_id = ? ORDER BY FIELD(i.status, 'requested', 'confirmed') DESC, i.preferred_date ASC`,
    [req.user.id],
  );
  res.json({ requested, received });
});

const ADVERTISER_TRANSITIONS = {
  requested: ['confirmed', 'declined'],
  confirmed: ['completed', 'no_show', 'declined'],
};
const REQUESTER_TRANSITIONS = {
  requested: ['cancelled'],
  confirmed: ['cancelled'],
};

const updateSchema = z.object({
  status: z.enum(['confirmed', 'declined', 'completed', 'no_show', 'cancelled']),
  note: z.string().trim().max(500).optional(),
});

router.patch('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const { status, note } = updateSchema.parse(req.body);
  const [insp] = await query(
    'SELECT i.*, l.owner_id FROM inspections i JOIN listings l ON l.id = i.listing_id WHERE i.id = ?',
    [id],
  );
  if (!insp) throw new HttpError(404, 'Inspection not found');

  let allowed = [];
  if (insp.owner_id === req.user.id) allowed = ADVERTISER_TRANSITIONS[insp.status] || [];
  else if (insp.requester_id === req.user.id) allowed = REQUESTER_TRANSITIONS[insp.status] || [];
  else throw new HttpError(403, 'Not your inspection');

  if (!allowed.includes(status)) throw new HttpError(409, `Cannot change an inspection from ${insp.status} to ${status}`);

  await query('UPDATE inspections SET status = ?, advertiser_note = COALESCE(?, advertiser_note) WHERE id = ?', [
    status, insp.owner_id === req.user.id ? note || null : null, id,
  ]);
  notifyInspectionUpdated(id, status);
  res.json({ ok: true });
});

export default router;
