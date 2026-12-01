import sharp from 'sharp';

// Visual fingerprint ("difference hash"): shrink the photo to a 9×8 grayscale grid and record,
// for each pixel, whether it's brighter than its right-hand neighbour. The 64 bits barely change
// when a photo is resized, re-compressed, screenshotted or slightly colour-adjusted, unlike the
// SHA-256 of the file, which changes completely. Two photos whose fingerprints differ in at most
// SIMILAR_BITS bits are treated as the same picture.
export const SIMILAR_BITS = 6;

// Returns the fingerprint as a decimal string (it fills a BIGINT UNSIGNED), or null if the image
// can't be read or is too plain to compare (near-blank images would "match" each other).
export async function perceptualHash(buffer) {
  try {
    // Cut away black or white borders (what screenshots and frames add), so such a copy still matches.
    // Only those two colours: trimming "any plain edge" would also cut a plain sky or wall off the
    // original but not off a bordered copy, and the two would no longer match.
    let trimmed = await sharp(buffer).rotate().flatten({ background: '#ffffff' }).toBuffer(); // EXIF orientation applied
    for (const background of ['#000000', '#ffffff']) {
      trimmed = await sharp(trimmed).trim({ background, threshold: 12 }).toBuffer().catch(() => trimmed);
    }
    const { data, info } = await sharp(trimmed)
      .resize(9, 8, { fit: 'fill' })
      .toColourspace('b-w')
      .raw()
      .toBuffer({ resolveWithObject: true });
    const at = (x, y) => data[(y * 9 + x) * info.channels];
    let hash = 0n;
    let ones = 0;
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const bit = at(x, y) > at(x + 1, y) ? 1n : 0n;
        hash = (hash << 1n) | bit;
        ones += Number(bit);
      }
    }
    if (ones < 4 || ones > 60) return null;
    return hash.toString();
  } catch {
    return null;
  }
}
