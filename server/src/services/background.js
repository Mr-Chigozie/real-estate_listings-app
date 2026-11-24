import { waitUntil } from '@vercel/functions';

// Work that should finish after the response is sent (e.g. emails). On Vercel this keeps the
// function alive until it completes; elsewhere it simply runs. Errors are logged, never thrown.
export function background(promise, label = 'background') {
  const safe = Promise.resolve(promise).catch((err) => console.error(`[${label}] failed:`, err.message));
  waitUntil(safe);
  return safe;
}
