// Admin console: app settings, user accounts, payments overview and the audit log.
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { query } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { audit, describeChanges } from '../services/audit.js';
import { extendPlan } from '../services/listings.js';
import { notifyAccountSuspended, notifyTwoFactorChange } from '../services/notifications.js';
import { paymentsLive } from '../services/paystack.js';
import { DEFAULT_SETTINGS, SECTIONS, getSettings, saveSection } from '../services/settings.js';
import { HttpError, parseId } from '../utils.js';

const router = Router();
router.use(requireRole('admin'));

// ---------- Settings ----------

router.get('/settings', (req, res) => {
  res.json({
    settings: getSettings(),
    defaults: DEFAULT_SETTINGS,
    paystack: {
      live: paymentsLive,
      production: config.isProduction,
      mockAllowed: !config.isProduction || config.allowMockPayments,
      webhookUrl: `${req.protocol}://${req.get('host')}/api/payments/webhook`,
    },
  });
});

router.put('/settings/:section', async (req, res) => {
  const { section } = req.params;
  if (!SECTIONS.includes(section)) throw new HttpError(404, 'Unknown settings section');
  const { before, after } = await saveSection(section, req.body, req.user.id);
  const changes = describeChanges(before, after, section);
  if (changes.length) await audit(req.user.id, 'settings.update', section, changes.slice(0, 40).join('\n'));
  res.json({ settings: getSettings(), changes });
});

// ---------- Users ----------

const userFilters = z.object({
  q: z.string().trim().max(100).optional(),
  role: z.enum(['seeker', 'agent', 'landlord', 'admin']).optional(),
  status: z.enum(['active', 'suspended']).optional(),
  identity: z.enum(['unverified', 'pending', 'verified', 'rejected']).optional(),
  page: z.coerce.number().int().min(1).default(1),
});
const PAGE_SIZE = 25;

router.get('/users', async (req, res) => {
  const f = userFilters.parse(req.query);
  const where = ['1 = 1'];
  const params = [];
  if (f.q) {
    where.push('(u.name LIKE ? OR u.email LIKE ? OR u.phone LIKE ? OR u.business_name LIKE ?)');
    const like = `%${f.q}%`;
    params.push(like, like, like, like);
  }
  if (f.role) { where.push('u.role = ?'); params.push(f.role); }
  if (f.status) { where.push('u.status = ?'); params.push(f.status); }
  if (f.identity) { where.push('u.identity_status = ?'); params.push(f.identity); }
  const whereSql = where.join(' AND ');

  const users = await query(
    `SELECT u.id, u.name, u.email, u.phone, u.role, u.business_name, u.identity_status, u.plan, u.plan_expires_at,
       u.status, u.suspended_reason, u.suspended_at, u.created_at, (u.totp_enabled_at IS NOT NULL) AS two_factor,
       (SELECT COUNT(*) FROM listings l WHERE l.owner_id = u.id AND l.status IN ('active','stale','pending_identity','under_review')) AS live_listings,
       (SELECT COUNT(*) FROM reports r WHERE r.agent_id = u.id AND r.status = 'upheld') AS upheld_reports,
       (SELECT COUNT(*) FROM reports r WHERE r.agent_id = u.id AND r.status = 'open') AS open_reports
     FROM users u WHERE ${whereSql} ORDER BY u.created_at DESC, u.id DESC LIMIT ? OFFSET ?`,
    [...params, PAGE_SIZE, (f.page - 1) * PAGE_SIZE],
  );
  const [{ total }] = await query(`SELECT COUNT(*) AS total FROM users u WHERE ${whereSql}`, params);
  res.json({ users, total: Number(total), page: f.page, pageSize: PAGE_SIZE });
});

async function loadTarget(id) {
  const [user] = await query('SELECT id, name, email, role, status FROM users WHERE id = ?', [id]);
  if (!user) throw new HttpError(404, 'User not found');
  return user;
}

const label = (u) => `#${u.id} ${u.name} <${u.email}>`;

const roleSchema = z.object({ role: z.enum(['seeker', 'agent', 'landlord', 'admin']) });

router.patch('/users/:id/role', async (req, res) => {
  const id = parseId(req.params.id);
  const { role } = roleSchema.parse(req.body);
  if (id === req.user.id) throw new HttpError(400, 'You can’t change your own role. Ask another admin.');
  const user = await loadTarget(id);
  if (user.role === role) return res.json({ ok: true });
  await query('UPDATE users SET role = ? WHERE id = ?', [role, id]);
  await audit(req.user.id, 'user.role', label(user), `${user.role} → ${role}`);
  res.json({ ok: true });
});

const suspendSchema = z.object({ reason: z.string().trim().min(5, 'Give a reason (at least 5 characters)').max(255) });

// Blocks sign-in, ends every session and hides the user's listings from the public.
router.post('/users/:id/suspend', async (req, res) => {
  const id = parseId(req.params.id);
  const { reason } = suspendSchema.parse(req.body);
  if (id === req.user.id) throw new HttpError(400, 'You can’t suspend your own account');
  const user = await loadTarget(id);
  if (user.role === 'admin') throw new HttpError(400, 'Remove this person’s admin role before suspending them');
  await query(
    `UPDATE users SET status = 'suspended', suspended_reason = ?, suspended_at = NOW(), sessions_revoked_at = NOW(3) WHERE id = ?`,
    [reason, id],
  );
  await audit(req.user.id, 'user.suspend', label(user), reason);
  notifyAccountSuspended(id, reason);
  res.json({ ok: true });
});

router.post('/users/:id/unsuspend', async (req, res) => {
  const id = parseId(req.params.id);
  const user = await loadTarget(id);
  await query(`UPDATE users SET status = 'active', suspended_reason = NULL, suspended_at = NULL WHERE id = ?`, [id]);
  await audit(req.user.id, 'user.unsuspend', label(user));
  res.json({ ok: true });
});

// Lost phone and no backup codes: support turns two-step sign-in off after checking who is asking.
// Also signs the account out everywhere, and the owner is emailed.
router.post('/users/:id/reset-2fa', async (req, res) => {
  const id = parseId(req.params.id);
  const user = await loadTarget(id);
  const result = await query(
    'UPDATE users SET totp_secret = NULL, totp_enabled_at = NULL, totp_last_step = NULL, sessions_revoked_at = NOW(3) WHERE id = ? AND totp_enabled_at IS NOT NULL',
    [id],
  );
  if (!result.affectedRows) throw new HttpError(409, 'This account does not use two-step sign-in');
  await query('DELETE FROM user_recovery_codes WHERE user_id = ?', [id]);
  await audit(req.user.id, 'user.reset_2fa', label(user));
  notifyTwoFactorChange(id, 'reset');
  res.json({ ok: true });
});

router.post('/users/:id/revoke-sessions', async (req, res) => {
  const id = parseId(req.params.id);
  const user = await loadTarget(id);
  await query('UPDATE users SET sessions_revoked_at = NOW(3) WHERE id = ?', [id]);
  await audit(req.user.id, 'user.signout_everywhere', label(user));
  res.json({ ok: true });
});

const grantSchema = z.object({
  plan: z.enum(['free', 'pro', 'agency']),
  days: z.coerce.number().int().min(1).max(366).default(30),
});

// Complimentary plan (e.g. launch partners); "free" removes a paid plan immediately.
router.post('/users/:id/plan', async (req, res) => {
  const id = parseId(req.params.id);
  const { plan, days } = grantSchema.parse(req.body);
  const user = await loadTarget(id);
  if (plan === 'free') await query(`UPDATE users SET plan = 'free', plan_expires_at = NULL WHERE id = ?`, [id]);
  else await extendPlan(id, plan, days);
  await audit(req.user.id, 'user.plan', label(user), plan === 'free' ? 'set to free' : `${plan} for ${days} days`);
  res.json({ ok: true });
});

// ---------- Payments ----------

const paymentFilters = z.object({
  status: z.enum(['pending', 'success', 'failed']).optional(),
  purpose: z.enum(['promotion', 'subscription']).optional(),
  page: z.coerce.number().int().min(1).default(1),
});

router.get('/payments', async (req, res) => {
  const f = paymentFilters.parse(req.query);
  const where = ['1 = 1'];
  const params = [];
  if (f.status) { where.push('p.status = ?'); params.push(f.status); }
  if (f.purpose) { where.push('p.purpose = ?'); params.push(f.purpose); }
  const whereSql = where.join(' AND ');

  const payments = await query(
    `SELECT p.id, p.reference, p.purpose, p.plan, p.amount, p.status, p.provider, p.created_at, p.paid_at,
       u.id AS user_id, u.name AS user_name, u.email AS user_email, l.title AS listing_title
     FROM payments p JOIN users u ON u.id = p.user_id LEFT JOIN listings l ON l.id = p.listing_id
     WHERE ${whereSql} ORDER BY p.id DESC LIMIT ? OFFSET ?`,
    [...params, PAGE_SIZE, (f.page - 1) * PAGE_SIZE],
  );
  const [{ total }] = await query(`SELECT COUNT(*) AS total FROM payments p WHERE ${whereSql}`, params);
  const [summary] = await query(
    `SELECT
       COALESCE(SUM(IF(status = 'success' AND purpose NOT IN ('inspection_fee','deal'), amount, 0)), 0) AS revenue_all,
       COALESCE(SUM(IF(status = 'success' AND purpose NOT IN ('inspection_fee','deal') AND paid_at >= NOW() - INTERVAL 30 DAY, amount, 0)), 0) AS revenue_30d,
       COALESCE(SUM(IF(status = 'success' AND purpose = 'promotion', amount, 0)), 0) AS revenue_promotions,
       COALESCE(SUM(IF(status = 'success' AND purpose = 'subscription', amount, 0)), 0) AS revenue_subscriptions,
       SUM(status = 'pending') AS pending_count,
       (SELECT COUNT(*) FROM users WHERE plan <> 'free' AND plan_expires_at > NOW()) AS active_subscribers,
       (SELECT COUNT(*) FROM listings WHERE featured_until > NOW()) AS featured_now
     FROM payments`,
  );
  res.json({
    payments,
    total: Number(total),
    page: f.page,
    pageSize: PAGE_SIZE,
    summary: Object.fromEntries(Object.entries(summary).map(([k, v]) => [k, Number(v || 0)])),
  });
});

// ---------- Audit log ----------

router.get('/audit', async (req, res) => {
  const page = z.coerce.number().int().min(1).default(1).parse(req.query.page);
  const entries = await query(
    `SELECT a.id, a.action, a.target, a.details, a.created_at, u.name AS admin_name
     FROM admin_audit a JOIN users u ON u.id = a.admin_id ORDER BY a.id DESC LIMIT ? OFFSET ?`,
    [PAGE_SIZE, (page - 1) * PAGE_SIZE],
  );
  const [{ total }] = await query('SELECT COUNT(*) AS total FROM admin_audit');
  res.json({ entries, total: Number(total), page, pageSize: PAGE_SIZE });
});

export default router;
