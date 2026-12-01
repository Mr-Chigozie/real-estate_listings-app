// Adds visual fingerprints (perceptual hashes) to listing photos uploaded before they existed,
// so older photos can be matched against new uploads. Safe to re-run: only fills empty ones.
// Local: npm run photos:backfill   Online database: npm run photos:backfill:prod
import { pool, query } from '../src/db.js';
import { perceptualHash } from '../src/services/photoHash.js';
import { readFile } from '../src/services/storage.js';

const rows = await query('SELECT id, url FROM listing_images WHERE phash IS NULL');
let done = 0;
let skipped = 0;
for (const row of rows) {
  const file = await readFile(row.url.split('/').pop(), 'public');
  const phash = file && (await perceptualHash(file.buffer));
  if (phash) {
    await query('UPDATE listing_images SET phash = ? WHERE id = ?', [phash, row.id]);
    done += 1;
  } else {
    skipped += 1; // file missing, unreadable, or too plain to fingerprint
  }
}
await pool.end();
console.log(`Fingerprinted ${done} photo(s); skipped ${skipped}.`);
