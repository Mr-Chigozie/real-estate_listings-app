import { Router } from 'express';
import { authOptional } from '../middleware/auth.js';
import { getSettings, publicSettings } from '../services/settings.js';

const router = Router();

// Site name, announcement, maintenance and feature switches for the browser.
router.get('/public', (_req, res) => {
  res.json(publicSettings());
});

export default router;

// Paths that keep working in maintenance mode, so people can still sign in and admins can switch it off.
const MAINTENANCE_ALLOWED = ['/auth/login', '/auth/2fa/verify', '/auth/forgot-password', '/auth/reset-password', '/payments/webhook'];

// Maintenance = read-only: everyone can browse, only admins can change anything.
export async function maintenanceGuard(req, res, next) {
  const { maintenance } = getSettings().site;
  if (!maintenance.enabled || req.method === 'GET' || MAINTENANCE_ALLOWED.includes(req.path)) return next();
  await authOptional(req, res, () => {});
  if (req.user?.role === 'admin') return next();
  res.status(503).json({ error: maintenance.message, maintenance: true });
}
