import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

const text = z.string().trim().max(80);
const choice = z.enum(['yes', 'no', 'unsure']);

const answersSchema = z.object({
  intent: z.enum(['rent', 'buy', 'shortlet', 'explore', 'list', 'agent']).optional(),
  // Renters & buyers
  states: z.array(text).max(5).optional(),
  anywhere: z.boolean().optional(),
  areas: z.array(text).max(5).optional(),
  propertyTypes: z.array(z.enum(['flat', 'duplex', 'bungalow', 'terrace', 'self_contain', 'room', 'land', 'commercial'])).max(8).optional(),
  budgetMin: z.number().int().min(0).nullable().optional(),
  budgetMax: z.number().int().min(0).nullable().optional(),
  beds: z.number().int().min(0).max(10).nullable().optional(),
  timeline: z.enum(['asap', '1-3m', '3-6m', 'browsing']).optional(),
  household: z.enum(['solo', 'couple', 'family', 'sharing', 'business']).optional(),
  worries: z.array(z.enum(['scams', 'hidden_fees', 'stale', 'unresponsive', 'quality'])).max(5).optional(),
  alerts: z.boolean().optional(),
  // Owners & agents
  portfolio: z.enum(['1', '2-5', '6-20', '20+']).optional(),
  businessName: z.string().trim().max(150).optional(),
  experience: z.enum(['new', '1-3', '4-10', '10+']).optional(),
  ownerStates: z.array(text).max(5).optional(),
  listingTypes: z.array(z.enum(['rent', 'sale', 'shortlet'])).max(3).optional(),
  ownerPropertyTypes: z.array(z.enum(['flat', 'duplex', 'bungalow', 'terrace', 'self_contain', 'room', 'land', 'commercial'])).max(8).optional(),
  challenges: z.array(z.enum(['timewasters', 'trust', 'visibility', 'copycats', 'admin'])).max(5).optional(),
  hasId: choice.optional(),
  hasAuthority: choice.optional(),
});

const saveSchema = z.object({
  answers: answersSchema,
  step: z.string().trim().max(40).nullable().optional(),
  completed: z.boolean().default(false),
});

const pathFor = (intent) => (['list', 'agent'].includes(intent) ? 'owner' : intent ? 'seeker' : null);

function present(row) {
  if (!row) return null;
  let answers = {};
  try {
    answers = JSON.parse(row.answers);
  } catch {
    // Corrupt row: treat as empty so the user can simply start again.
  }
  return {
    answers,
    step: row.step,
    completed: Boolean(row.completed_at),
    completedAt: row.completed_at,
    updatedAt: row.updated_at,
  };
}

router.get('/', async (req, res) => {
  const [row] = await query('SELECT * FROM onboarding WHERE user_id = ?', [req.user.id]);
  res.json({ onboarding: present(row) });
});

router.put('/', async (req, res) => {
  const { answers, step, completed } = saveSchema.parse(req.body);
  const path = pathFor(answers.intent);
  const alerts = path === 'seeker' && answers.alerts === true ? 1 : 0;
  await query(
    `INSERT INTO onboarding (user_id, path, answers, step, completed_at, alerts_enabled)
     VALUES (?, ?, ?, ?, IF(?, NOW(), NULL), ?)
     ON DUPLICATE KEY UPDATE path = VALUES(path), answers = VALUES(answers), step = VALUES(step),
       completed_at = IF(?, COALESCE(completed_at, NOW()), completed_at),
       alerts_enabled = VALUES(alerts_enabled),
       updated_at = NOW()`,
    [req.user.id, path, JSON.stringify(answers), step ?? null, completed, alerts, completed],
  );
  const [row] = await query('SELECT * FROM onboarding WHERE user_id = ?', [req.user.id]);
  res.json({ onboarding: present(row) });
});

router.delete('/', async (req, res) => {
  await query('DELETE FROM onboarding WHERE user_id = ?', [req.user.id]);
  res.json({ ok: true });
});

export default router;
