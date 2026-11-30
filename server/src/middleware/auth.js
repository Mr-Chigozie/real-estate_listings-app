import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db.js';

export function signToken(user) {
  // iatMs: issue time in milliseconds. The standard `iat` is whole seconds, which can't tell
  // apart a token issued just before or just after a revocation in the same second.
  return jwt.sign({ id: user.id, role: user.role, iatMs: Date.now() }, config.jwtSecret, { expiresIn: '7d' });
}

// Two-step sign-in: after a correct password the client gets a short-lived ticket, which is
// exchanged for a real session only with a valid authenticator or backup code. The ticket is
// signed with a different key and carries a purpose, so it can never pass as a session token.
const ticketSecret = () => `${config.jwtSecret}:two-factor-ticket`;

export function signTwoFactorTicket(userId) {
  return jwt.sign({ id: userId, purpose: '2fa', iatMs: Date.now() }, ticketSecret(), { expiresIn: '5m' });
}

export function verifyTwoFactorTicket(ticket) {
  try {
    const payload = jwt.verify(String(ticket || ''), ticketSecret());
    return payload.purpose === '2fa' ? payload : null;
  } catch {
    return null;
  }
}

export async function authOptional(req, _res, next) {
  const header = req.headers.authorization;
  let payload = null;
  if (header?.startsWith('Bearer ')) {
    try {
      payload = jwt.verify(header.slice(7), config.jwtSecret);
      if (payload.purpose) payload = null; // only plain session tokens are accepted here
    } catch {
      // Invalid/expired token: treat as anonymous
    }
  }
  if (payload) {
    // Revocation times are converted to epoch milliseconds by MySQL itself, using the same
    // session time zone NOW() wrote them in, so the result is right whatever zone Node runs in.
    const [user] = await query(
      `SELECT id, role, status, suspended_reason,
         ROUND(UNIX_TIMESTAMP(password_changed_at) * 1000) AS password_changed_ms,
         ROUND(UNIX_TIMESTAMP(sessions_revoked_at) * 1000) AS sessions_revoked_ms
       FROM users WHERE id = ?`,
      [payload.id],
    );
    // Tokens issued before a password reset, suspension or "sign out everywhere" are no longer valid.
    // Older tokens without iatMs fall back to whole seconds, which errs towards revoking.
    const issuedAt = payload.iatMs ?? payload.iat * 1000;
    const revokedAt = Math.max(Number(user?.password_changed_ms) || 0, Number(user?.sessions_revoked_ms) || 0);
    const revoked = revokedAt > 0 && revokedAt >= issuedAt;
    if (user && !revoked) {
      if (user.status === 'suspended') req.suspended = user.suspended_reason || 'No reason given';
      else req.user = { id: user.id, role: user.role };
    }
  }
  next();
}

export function suspendedMessage(reason) {
  return `Your account has been suspended (${reason}). Contact support if you think this is a mistake.`;
}

export function requireAuth(req, res, next) {
  return authOptional(req, res, () => {
    if (req.suspended) return res.status(403).json({ error: suspendedMessage(req.suspended), suspended: true });
    if (!req.user) return res.status(401).json({ error: 'Please sign in to continue' });
    next();
  });
}

export function requireRole(...roles) {
  return (req, res, next) =>
    requireAuth(req, res, () => {
      if (!roles.includes(req.user.role)) {
        return res.status(403).json({ error: 'You do not have permission to do this' });
      }
      next();
    });
}
