import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { notifyTransactionRecorded } from '../services/notifications.js';
import { HttpError, parseId } from '../utils.js';

const router = Router();

const createSchema = z.object({
  listingId: z.coerce.number().int().positive(),
  clientEmail: z.string().trim().toLowerCase().email(),
  kind: z.enum(['rent', 'sale', 'shortlet']),
  amount: z.coerce.number().int().positive(),
});

// The advertiser records a closed deal; it only counts once the client confirms it.
router.post('/', requireRole('agent', 'landlord'), async (req, res) => {
  const data = createSchema.parse(req.body);
  const [listing] = await query('SELECT id, owner_id FROM listings WHERE id = ?', [data.listingId]);
  if (!listing || listing.owner_id !== req.user.id) throw new HttpError(404, 'Listing not found');

  const [client] = await query('SELECT id FROM users WHERE email = ?', [data.clientEmail]);
  if (!client) throw new HttpError(404, 'The client needs a 9jalistings account with this email to confirm the deal');
  if (client.id === req.user.id) throw new HttpError(400, 'You cannot record a deal with yourself');

  const result = await query(
    'INSERT INTO transactions (listing_id, agent_id, client_id, kind, amount) VALUES (?, ?, ?, ?, ?)',
    [listing.id, req.user.id, client.id, data.kind, data.amount],
  );
  notifyTransactionRecorded(result.insertId);
  res.status(201).json({ id: result.insertId });
});

router.get('/mine', requireAuth, async (req, res) => {
  const asAgent = await query(
    `SELECT t.*, u.name AS client_name, l.title AS listing_title FROM transactions t
     JOIN users u ON u.id = t.client_id LEFT JOIN listings l ON l.id = t.listing_id
     WHERE t.agent_id = ? ORDER BY t.id DESC`,
    [req.user.id],
  );
  const asClient = await query(
    `SELECT t.*, u.name AS agent_name, l.title AS listing_title FROM transactions t
     JOIN users u ON u.id = t.agent_id LEFT JOIN listings l ON l.id = t.listing_id
     WHERE t.client_id = ? ORDER BY t.id DESC`,
    [req.user.id],
  );
  res.json({ asAgent, asClient });
});

const respondSchema = z.object({ decision: z.enum(['confirmed', 'disputed']) });

router.post('/:id/respond', requireAuth, async (req, res) => {
  const id = parseId(req.params.id);
  const { decision } = respondSchema.parse(req.body);
  const result = await query(
    `UPDATE transactions SET status = ?, responded_at = NOW()
     WHERE id = ? AND client_id = ? AND status = 'pending_client'`,
    [decision, id, req.user.id],
  );
  if (!result.affectedRows) throw new HttpError(404, 'No pending transaction found');
  res.json({ ok: true });
});

export default router;
