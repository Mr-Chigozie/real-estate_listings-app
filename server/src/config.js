import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';

const isProduction = process.env.NODE_ENV === 'production';

function caOption() {
  if (process.env.DB_SSL_CA) return { ca: process.env.DB_SSL_CA.replace(/\\n/g, '\n') };
  if (process.env.DB_SSL_CA_FILE) return { ca: fs.readFileSync(path.resolve(process.env.DB_SSL_CA_FILE), 'utf8') };
  return {};
}

if (isProduction && (!process.env.JWT_SECRET || process.env.JWT_SECRET === 'change-me')) {
  throw new Error('JWT_SECRET must be set to a strong value in production');
}

export const config = {
  isProduction,
  port: Number(process.env.PORT || 4000),
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret',
  uploadDir: path.resolve(process.env.UPLOAD_DIR || './uploads'),
  paystackSecret: process.env.PAYSTACK_SECRET_KEY || '',
  // Without SMTP_HOST, emails are printed to the server console instead of sent.
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 587),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
  },
  mailFrom: process.env.MAIL_FROM || '9jaListings <no-reply@9jalistings.com>',
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'naija_listings',
    // Hosted MySQL (Aiven, TiDB Cloud, etc.) requires TLS. The provider's CA certificate, when it
    // isn't publicly trusted (e.g. Aiven), comes from DB_SSL_CA (PEM text) or DB_SSL_CA_FILE (path).
    ssl: process.env.DB_SSL === 'true' ? { minVersion: 'TLSv1.2', rejectUnauthorized: true, ...caOption() } : undefined,
  },
  // Serverless functions each hold their own pool, so keep it small there.
  dbConnectionLimit: Number(process.env.DB_CONNECTION_LIMIT || (process.env.VERCEL ? 3 : 10)),
  // 'db' stores uploads in MySQL (needed on Vercel, whose disk is read-only); 'disk' uses uploadDir.
  storageDriver: process.env.STORAGE_DRIVER || (process.env.VERCEL ? 'db' : 'disk'),
  // Vercel rejects request bodies over 4.5 MB.
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB || (process.env.VERCEL ? 4 : 8)),
  // Lets a test deployment (NODE_ENV=production) use simulated payments.
  allowMockPayments: process.env.ALLOW_MOCK_PAYMENTS === 'true',
  // Vercel Cron sends this as a Bearer token to /api/cron/daily.
  cronSecret: process.env.CRON_SECRET || '',
};

// Prices, plans, listing rules and feature switches are admin-editable:
// see services/settings.js (defaults) and Admin → Settings / Payments.
