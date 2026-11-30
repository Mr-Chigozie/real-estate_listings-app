import { Router } from 'express';
import bcrypt from 'bcryptjs';
import QRCode from 'qrcode';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth, signToken, suspendedMessage, verifyTwoFactorTicket } from '../middleware/auth.js';
import { notifyTwoFactorChange } from '../services/notifications.js';
import { getSettings } from '../services/settings.js';
import {
  decryptSecret, encryptSecret, generateRecoveryCodes, generateSecret, hashRecoveryCode, otpauthUri, verifyCode,
} from '../services/totp.js';
import { HttpError } from '../utils.js';
import { loadUser } from './auth.js';

// Two-step sign-in with an authenticator app. Mounted at /api/auth/2fa.
const router = Router();

const codeSchema = z.string().trim().min(6, 'Enter the 6-digit code or a backup code').max(20);

async function saveRecoveryCodes(userId) {
  const codes = generateRecoveryCodes();
  await query('DELETE FROM user_recovery_codes WHERE user_id = ?', [userId]);
  await query('INSERT INTO user_recovery_codes (user_id, code_hash) VALUES ?', [codes.map((c) => [userId, hashRecoveryCode(c)])]);
  return codes;
}

// Accepts an authenticator code (each one only once) or an unused backup code.
// Returns 'totp' | 'recovery', or throws 401.
async function checkSecondFactor(user, code) {
  const secret = decryptSecret(user.totp_secret);
  const step = verifyCode(secret, code);
  if (step !== null) {
    // Atomic: two requests with the same code can't both pass, and a code can't be replayed.
    const used = await query(
      'UPDATE users SET totp_last_step = ? WHERE id = ? AND (totp_last_step IS NULL OR totp_last_step < ?)',
      [step, user.id, step],
    );
    if (!used.affectedRows) throw new HttpError(401, 'That code was already used. Wait for the next one.');
    return 'totp';
  }
  const recovery = await query(
    'UPDATE user_recovery_codes SET used_at = NOW() WHERE user_id = ? AND code_hash = ? AND used_at IS NULL',
    [user.id, hashRecoveryCode(code)],
  );
  if (recovery.affectedRows === 1) return 'recovery';
  throw new HttpError(401, 'Incorrect code. Check your authenticator app and try again.');
}

const remainingRecoveryCodes = async (userId) =>
  Number((await query('SELECT COUNT(*) AS n FROM user_recovery_codes WHERE user_id = ? AND used_at IS NULL', [userId]))[0].n);

// ---------- Sign-in, step 2 ----------
const verifySchema = z.object({ ticket: z.string().min(10).max(1000), code: codeSchema });

router.post('/verify', async (req, res) => {
  const { ticket, code } = verifySchema.parse(req.body);
  const payload = verifyTwoFactorTicket(ticket);
  if (!payload) throw new HttpError(401, 'Your sign-in expired. Please enter your email and password again.');

  const [user] = await query(
    `SELECT id, status, suspended_reason, totp_secret, totp_enabled_at,
       ROUND(UNIX_TIMESTAMP(password_changed_at) * 1000) AS password_changed_ms,
       ROUND(UNIX_TIMESTAMP(sessions_revoked_at) * 1000) AS sessions_revoked_ms
     FROM users WHERE id = ?`,
    [payload.id],
  );
  // A password reset or "sign out everywhere" after the password step cancels the ticket.
  const revokedAt = Math.max(Number(user?.password_changed_ms) || 0, Number(user?.sessions_revoked_ms) || 0);
  if (!user || !user.totp_enabled_at || revokedAt >= payload.iatMs) {
    throw new HttpError(401, 'Your sign-in expired. Please enter your email and password again.');
  }
  if (user.status === 'suspended') throw new HttpError(403, suspendedMessage(user.suspended_reason || 'No reason given'));

  const method = await checkSecondFactor(user, code);
  const full = await loadUser(user.id);
  let recoveryCodesLeft;
  if (method === 'recovery') {
    recoveryCodesLeft = await remainingRecoveryCodes(user.id);
    notifyTwoFactorChange(user.id, 'recovery_used', `You have ${recoveryCodesLeft} backup codes left.`);
  }
  res.json({ token: signToken(full), user: full, recoveryCodesLeft });
});

// ---------- Set up (signed in) ----------
router.post('/setup', requireAuth, async (req, res) => {
  const [user] = await query('SELECT email, totp_enabled_at FROM users WHERE id = ?', [req.user.id]);
  if (user.totp_enabled_at) throw new HttpError(409, 'Two-step sign-in is already on');
  const secret = generateSecret();
  // Stored now but only switched on after the user proves their app shows the right codes.
  await query('UPDATE users SET totp_secret = ?, totp_last_step = NULL WHERE id = ?', [encryptSecret(secret), req.user.id]);
  const uri = otpauthUri({ secret, account: user.email, issuer: getSettings().site.name || '9jaListings' });
  const qr = await QRCode.toDataURL(uri, { margin: 1, width: 220 });
  res.json({ secret, uri, qr });
});

router.post('/enable', requireAuth, async (req, res) => {
  const { code } = z.object({ code: codeSchema }).parse(req.body);
  const [user] = await query('SELECT id, totp_secret, totp_enabled_at FROM users WHERE id = ?', [req.user.id]);
  if (user.totp_enabled_at) throw new HttpError(409, 'Two-step sign-in is already on');
  if (!user.totp_secret) throw new HttpError(400, 'Start the setup first');
  const step = verifyCode(decryptSecret(user.totp_secret), code);
  if (step === null) throw new HttpError(400, "That code doesn't match. Check the time on your phone is set automatically, then try the newest code.");
  await query('UPDATE users SET totp_enabled_at = NOW(), totp_last_step = ? WHERE id = ?', [step, user.id]);
  const recoveryCodes = await saveRecoveryCodes(user.id);
  notifyTwoFactorChange(user.id, 'enabled');
  res.json({ ok: true, recoveryCodes, user: await loadUser(user.id) });
});

// ---------- Turn off / new backup codes (need password or a current code) ----------
const disableSchema = z.object({ password: z.string().min(1, 'Enter your password'), code: codeSchema });

router.post('/disable', requireAuth, async (req, res) => {
  const { password, code } = disableSchema.parse(req.body);
  const [user] = await query('SELECT id, password_hash, totp_secret, totp_enabled_at FROM users WHERE id = ?', [req.user.id]);
  if (!user.totp_enabled_at) throw new HttpError(409, 'Two-step sign-in is not on');
  if (!(await bcrypt.compare(password, user.password_hash))) throw new HttpError(401, 'Incorrect password');
  await checkSecondFactor(user, code);
  await query('UPDATE users SET totp_secret = NULL, totp_enabled_at = NULL, totp_last_step = NULL WHERE id = ?', [user.id]);
  await query('DELETE FROM user_recovery_codes WHERE user_id = ?', [user.id]);
  notifyTwoFactorChange(user.id, 'disabled');
  res.json({ ok: true, user: await loadUser(user.id) });
});

router.post('/recovery-codes', requireAuth, async (req, res) => {
  const { code } = z.object({ code: codeSchema }).parse(req.body);
  const [user] = await query('SELECT id, totp_secret, totp_enabled_at FROM users WHERE id = ?', [req.user.id]);
  if (!user.totp_enabled_at) throw new HttpError(409, 'Two-step sign-in is not on');
  await checkSecondFactor(user, code);
  res.json({ recoveryCodes: await saveRecoveryCodes(user.id) });
});

router.get('/status', requireAuth, async (req, res) => {
  const [user] = await query('SELECT totp_enabled_at FROM users WHERE id = ?', [req.user.id]);
  res.json({
    enabled: Boolean(user.totp_enabled_at),
    enabledAt: user.totp_enabled_at,
    recoveryCodesLeft: user.totp_enabled_at ? await remainingRecoveryCodes(req.user.id) : 0,
  });
});

export default router;
