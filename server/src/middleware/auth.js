import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db.js';

export function signToken(user) {
  return jwt.sign({ id: user.id, role: user.role }, config.jwtSecret, { expiresIn: '7d' });
}

export async function authOptional(req, _res, next) {
  const header = req.headers.authorization;
  let payload = null;
  if (header?.startsWith('Bearer ')) {
    try {
      payload = jwt.verify(header.slice(7), config.jwtSecret);
    } catch {
      // Invalid/expired token: treat as anonymous
    }
  }
  if (payload) {
    const [user] = await query(
      'SELECT id, role, status, suspended_reason, password_changed_at, sessions_revoked_at FROM users WHERE id = ?',
      [payload.id],
    );
    // Tokens issued before a password reset or "sign out everywhere" are no longer valid.
    const issuedAt = payload.iat * 1000;
    const revoked = [user?.password_changed_at, user?.sessions_revoked_at].some((t) => t && t.getTime() > issuedAt);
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
