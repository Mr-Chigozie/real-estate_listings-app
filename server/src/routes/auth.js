import crypto from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth, signToken, signTwoFactorTicket, suspendedMessage } from '../middleware/auth.js';
import { privateUpload } from '../upload.js';
import { effectivePlan } from '../services/listings.js';
import { background } from '../services/background.js';
import { sendPasswordReset } from '../services/notifications.js';
import { assertAllowedContact, assertFeature } from '../services/settings.js';
import { HttpError } from '../utils.js';

const router = Router();

// Only a hash of the reset token is stored, so a database leak can't be used to reset passwords.
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

const USER_FIELDS = `id, name, email, phone, whatsapp, role, business_name, bio, identity_status,
  identity_note, plan, plan_expires_at, created_at, (totp_enabled_at IS NOT NULL) AS two_factor`;

export async function loadUser(id) {
  const [user] = await query(`SELECT ${USER_FIELDS} FROM users WHERE id = ?`, [id]);
  if (!user) throw new HttpError(404, 'User not found');
  user.plan = await effectivePlan(id);
  user.two_factor = Boolean(Number(user.two_factor));
  return user;
}

const phone = z.string().trim().regex(/^\+?\d{10,14}$/, 'Enter a valid phone number, e.g. 08031234567');

const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email(),
  phone,
  password: z.string().min(8, 'Password must be at least 8 characters').max(100),
  role: z.enum(['seeker', 'agent', 'landlord']).default('seeker'),
  businessName: z.string().trim().max(150).optional(),
});

router.post('/register', async (req, res) => {
  assertFeature('registrations', 'New sign-ups are paused at the moment. Please try again later.');
  const data = registerSchema.parse(req.body);
  assertAllowedContact(data);
  const existing = await query('SELECT id FROM users WHERE email = ?', [data.email]);
  if (existing.length) throw new HttpError(409, 'An account with this email already exists');

  const hash = await bcrypt.hash(data.password, 10);
  const result = await query(
    'INSERT INTO users (name, email, phone, password_hash, role, business_name) VALUES (?, ?, ?, ?, ?, ?)',
    [data.name, data.email, data.phone, hash, data.role, data.businessName || null],
  );
  const user = await loadUser(result.insertId);
  res.status(201).json({ token: signToken(user), user });
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

router.post('/login', async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  const [row] = await query(
    'SELECT id, password_hash, status, suspended_reason, totp_enabled_at FROM users WHERE email = ?',
    [email],
  );
  if (!row || !(await bcrypt.compare(password, row.password_hash))) {
    throw new HttpError(401, 'Incorrect email or password');
  }
  // Only revealed after a correct password, so it can't be used to probe accounts.
  if (row.status === 'suspended') throw new HttpError(403, suspendedMessage(row.suspended_reason || 'No reason given'));
  // Two-step sign-in: no session yet, just a 5-minute ticket for POST /auth/2fa/verify.
  if (row.totp_enabled_at) return res.json({ twoFactorRequired: true, ticket: signTwoFactorTicket(row.id) });
  const user = await loadUser(row.id);
  res.json({ token: signToken(user), user });
});

const forgotSchema = z.object({ email: z.string().trim().toLowerCase().email() });

// Always answers the same way, so it can't be used to find out who has an account.
router.post('/forgot-password', async (req, res) => {
  const { email } = forgotSchema.parse(req.body);
  const [user] = await query('SELECT id, name, email FROM users WHERE email = ?', [email]);
  if (user) {
    const [recent] = await query(
      'SELECT id FROM password_resets WHERE user_id = ? AND created_at > NOW() - INTERVAL 2 MINUTE LIMIT 1',
      [user.id],
    );
    if (!recent) {
      const token = crypto.randomBytes(32).toString('hex');
      await query('INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, NOW() + INTERVAL 1 HOUR)', [
        user.id, hashToken(token),
      ]);
      background(sendPasswordReset(user, token), 'mail');
    }
  }
  res.json({ ok: true });
});

const resetSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/, 'This reset link is invalid'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(100),
});

router.post('/reset-password', async (req, res) => {
  const { token, password } = resetSchema.parse(req.body);
  const [reset] = await query(
    'SELECT id, user_id FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW()',
    [hashToken(token)],
  );
  const invalid = () => new HttpError(400, 'This reset link is invalid or has expired. Please request a new one.');
  if (!reset) throw invalid();

  // Claim the link atomically before changing anything: if two requests race with the same
  // link, only the one whose UPDATE matches the unused row goes on to set a password.
  const claim = await query('UPDATE password_resets SET used_at = NOW() WHERE id = ? AND used_at IS NULL', [reset.id]);
  if (claim.affectedRows !== 1) throw invalid();

  const hash = await bcrypt.hash(password, 10);
  await query('UPDATE users SET password_hash = ?, password_changed_at = NOW(3) WHERE id = ?', [hash, reset.user_id]);
  // Burn any other outstanding links for the same account.
  await query('UPDATE password_resets SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL', [reset.user_id]);
  res.json({ ok: true });
});

router.get('/me', requireAuth, async (req, res) => {
  res.json({ user: await loadUser(req.user.id) });
});

const profileSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone,
  businessName: z.string().trim().max(150).optional().nullable(),
  bio: z.string().trim().max(2000).optional().nullable(),
  whatsapp: z.boolean().optional(),
});

router.patch('/me', requireAuth, async (req, res) => {
  const data = profileSchema.parse(req.body);
  assertAllowedContact({ phone: data.phone });
  await query('UPDATE users SET name = ?, phone = ?, business_name = ?, bio = ? WHERE id = ?', [
    data.name, data.phone, data.businessName || null, data.bio || null, req.user.id,
  ]);
  if (data.whatsapp !== undefined) {
    await query('UPDATE users SET whatsapp = ? WHERE id = ?', [data.whatsapp ? 1 : 0, req.user.id]);
  }
  res.json({ user: await loadUser(req.user.id) });
});

const becomeAdvertiserSchema = z.object({
  role: z.enum(['agent', 'landlord']),
  businessName: z.string().trim().max(150).optional(),
});

// A renter who decides to list a property can switch to an advertiser account.
router.post('/me/become-advertiser', requireAuth, async (req, res) => {
  const { role, businessName } = becomeAdvertiserSchema.parse(req.body);
  const result = await query(
    `UPDATE users SET role = ?, business_name = COALESCE(?, business_name) WHERE id = ? AND role = 'seeker'`,
    [role, businessName || null, req.user.id],
  );
  if (!result.affectedRows) throw new HttpError(409, 'Only renter/buyer accounts can be switched');
  const user = await loadUser(req.user.id);
  res.json({ token: signToken(user), user });
});

const identitySchema = z.object({
  docType: z.enum(['nin', 'passport', 'drivers_licence', 'voters_card']),
  docNumber: z.string().trim().min(6).max(30),
});

// Identity verification: we keep only the last 4 digits of the ID number
// plus the uploaded document (private, admin-only).
router.post('/me/identity', requireAuth, privateUpload.single('document'), async (req, res) => {
  const data = identitySchema.parse(req.body);
  if (!req.file) throw new HttpError(400, 'Please upload a photo or scan of your ID document');
  const user = await loadUser(req.user.id);
  if (user.identity_status === 'verified') throw new HttpError(409, 'Your identity is already verified');

  await query(
    `UPDATE users SET identity_status = 'pending', identity_doc_type = ?, identity_doc_last4 = ?,
       identity_doc_file = ?, identity_note = NULL WHERE id = ?`,
    [data.docType, data.docNumber.slice(-4), req.file.filename, req.user.id],
  );
  res.json({ user: await loadUser(req.user.id) });
});

export default router;
