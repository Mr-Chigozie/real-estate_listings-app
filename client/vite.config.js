import fs from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `npm run preview` serves the production build with the same security headers as Vercel
// (read from vercel.json), so the Content-Security-Policy can be checked locally.
// The dev server doesn't use them: its hot reload relies on inline scripts the CSP blocks.
const vercel = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const productionHeaders = Object.fromEntries(
  (vercel.headers?.[0]?.headers || [])
    .filter((h) => h.key !== 'Strict-Transport-Security')
    .map((h) => [h.key, h.key === 'Content-Security-Policy' ? h.value.replace('; upgrade-insecure-requests', '') : h.value]),
);

const proxy = {
  '/api': 'http://localhost:4000',
  '/uploads': 'http://localhost:4000',
};

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy },
  preview: { port: 4173, proxy, headers: productionHeaders },
});
