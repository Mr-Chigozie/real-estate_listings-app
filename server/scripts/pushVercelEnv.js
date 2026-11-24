// Copies server/.env.production into the linked Vercel project's Production environment.
// Values are piped to the Vercel CLI and never printed. Run from server/: npm run vercel:env
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const file = path.join(here, '../.env.production');
if (!fs.existsSync(file)) {
  console.error('Missing server/.env.production. Copy .env.production.example and fill it in first.');
  process.exit(1);
}

// Local-only settings that must not go to Vercel.
const SKIP = new Set(['SEED_PASSWORD', 'PORT', 'UPLOAD_DIR']);
const REQUIRED = ['CLIENT_URL', 'DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME', 'JWT_SECRET', 'CRON_SECRET'];

const vars = {};
for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && m[2] !== '' && !SKIP.has(m[1])) vars[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
// Vercel can't read local files, so send the certificate's contents instead of its path.
if (vars.DB_SSL_CA_FILE) {
  vars.DB_SSL_CA = fs.readFileSync(path.resolve(path.dirname(file), vars.DB_SSL_CA_FILE), 'utf8');
  delete vars.DB_SSL_CA_FILE;
}

const missing = REQUIRED.filter((k) => !vars[k]);
if (missing.length) {
  console.error(`Fill these in server/.env.production first: ${missing.join(', ')}`);
  process.exit(1);
}
if (vars.JWT_SECRET.length < 32 || vars.CRON_SECRET.length < 16) {
  console.error('JWT_SECRET (32+ chars) and CRON_SECRET (16+ chars) must be long random strings.');
  process.exit(1);
}

const vercel = (args, input) =>
  spawnSync('vercel', args, { cwd: root, input, encoding: 'utf8', shell: process.platform === 'win32' });

for (const [name, value] of Object.entries(vars)) {
  vercel(['env', 'rm', name, 'production', '--yes']); // replace any previous value
  const result = vercel(['env', 'add', name, 'production'], value);
  console.log(`${result.status === 0 ? '✓' : '✗'} ${name}${result.status === 0 ? '' : `: ${(result.stderr || '').trim().split('\n').pop()}`}`);
}
console.log('\nDone. Redeploy for the new values to take effect: npx vercel --prod');
