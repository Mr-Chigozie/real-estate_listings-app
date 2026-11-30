import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { ZodError } from 'zod';
import { config } from './config.js';
import { pool } from './db.js';
import { runListingAlerts } from './jobs/alerts.js';
import { runFreshnessSweep } from './jobs/freshness.js';
import { rateLimit } from './middleware/rateLimit.js';
import { ensureFreshSettings } from './services/settings.js';
import { readFile } from './services/storage.js';
import adminRoutes from './routes/admin.js';
import adminConsoleRoutes from './routes/adminConsole.js';
import agentRoutes from './routes/agents.js';
import authRoutes from './routes/auth.js';
import inspectionRoutes from './routes/inspections.js';
import listingRoutes from './routes/listings.js';
import messageRoutes from './routes/messages.js';
import onboardingRoutes from './routes/onboarding.js';
import paymentRoutes from './routes/payments.js';
import reportRoutes from './routes/reports.js';
import settingsRoutes, { maintenanceGuard } from './routes/settings.js';
import transactionRoutes from './routes/transactions.js';

// The Express app, shared by the local server (index.js) and Vercel (api/index.js).
const app = express();
// On Vercel the real client IP arrives via the proxy's X-Forwarded-For header.
if (process.env.VERCEL) app.set('trust proxy', 1);

app.use(cors({ origin: config.clientUrl }));
// rawBody is kept for Paystack webhook signature checks.
app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));
// Prices, rules and switches come from the database; refreshed every 30 s.
app.use(ensureFreshSettings);

// Listing photos (from disk or the database, depending on STORAGE_DRIVER).
app.get('/uploads/public/:name', async (req, res) => {
  const file = await readFile(req.params.name, 'public');
  if (!file) return res.status(404).send('Not found');
  res.set({ 'Content-Type': file.mime, 'Cache-Control': 'public, max-age=604800, immutable' }).send(file.buffer);
});

app.get('/api/health', async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ ok: true });
});

// Scheduled jobs. Vercel Cron calls this daily with "Authorization: Bearer <CRON_SECRET>";
// the local server also runs them hourly itself (see index.js).
app.get('/api/cron/daily', async (req, res) => {
  if (!config.cronSecret || req.get('authorization') !== `Bearer ${config.cronSecret}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const freshness = await runFreshnessSweep();
  const alerts = await runListingAlerts();
  res.json({ freshness, alerts });
});

// ---------- Rate limits (abuse protection) ----------
const byEmail = (req) => req.body?.email;
const limits = [
  ['/api/auth/login', rateLimit({ name: 'login-ip', max: 30, windowSec: 900 })],
  ['/api/auth/login', rateLimit({
    name: 'login-email', max: 8, windowSec: 900, key: byEmail,
    message: 'Too many sign-in attempts for this account. Wait 15 minutes or reset your password.',
  })],
  ['/api/auth/register', rateLimit({ name: 'register', max: 10, windowSec: 3600 })],
  ['/api/auth/forgot-password', rateLimit({ name: 'forgot-ip', max: 10, windowSec: 3600 })],
  ['/api/auth/forgot-password', rateLimit({ name: 'forgot-email', max: 3, windowSec: 3600, key: byEmail })],
  ['/api/auth/reset-password', rateLimit({ name: 'reset', max: 10, windowSec: 3600 })],
  ['/api/messages', rateLimit({ name: 'messages', max: 30, windowSec: 600, message: 'You are sending messages too quickly. Please slow down.' })],
  ['/api/reports', rateLimit({ name: 'reports', max: 10, windowSec: 3600 })],
  ['/api/inspections', rateLimit({ name: 'inspections', max: 20, windowSec: 3600 })],
  ['/api/agents/:id/reviews', rateLimit({ name: 'reviews', max: 10, windowSec: 3600 })],
];
for (const [path, limiter] of limits) app.post(path, limiter);

app.use('/api', maintenanceGuard);
app.use('/api/settings', settingsRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/listings', listingRoutes);
app.use('/api/inspections', inspectionRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/onboarding', onboardingRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/agents', agentRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/admin', adminConsoleRoutes);

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err instanceof ZodError) {
    const first = err.issues[0];
    return res.status(400).json({ error: first?.message || 'Invalid input', issues: err.issues });
  }
  if (err instanceof multer.MulterError) {
    const message = err.code === 'LIMIT_FILE_SIZE' ? `Each file must be ${config.maxUploadMb} MB or smaller` : 'Upload failed: ' + err.message;
    return res.status(400).json({ error: message });
  }
  if (err.status) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

export default app;
