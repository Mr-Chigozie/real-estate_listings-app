import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { query } from '../db.js';

// Where uploads live: on disk locally, or in MySQL on hosts without a writable disk (Vercel).
const DIRS = {
  public: path.join(config.uploadDir, 'public'),
  private: path.join(config.uploadDir, 'private'),
};

export const FILE_NAME_PATTERN = /^[a-f0-9]{32}\.(jpg|png|webp|pdf)$/;

const MIME_BY_EXT = { '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.pdf': 'application/pdf' };

export async function saveFile({ buffer, mime, ext, visibility }) {
  const name = crypto.randomBytes(16).toString('hex') + ext;
  if (config.storageDriver === 'db') {
    await query('INSERT INTO files (name, visibility, mime, size, data) VALUES (?, ?, ?, ?, ?)', [
      name, visibility, mime, buffer.length, buffer,
    ]);
  } else {
    await fs.mkdir(DIRS[visibility], { recursive: true });
    await fs.writeFile(path.join(DIRS[visibility], name), buffer);
  }
  return name;
}

export async function deleteFile(name, visibility) {
  if (!FILE_NAME_PATTERN.test(name)) return;
  if (config.storageDriver === 'db') {
    await query('DELETE FROM files WHERE name = ? AND visibility = ?', [name, visibility]);
  } else {
    await fs.rm(path.join(DIRS[visibility], name), { force: true });
  }
}

// Returns { buffer, mime } or null.
export async function readFile(name, visibility) {
  if (!FILE_NAME_PATTERN.test(name)) return null;
  if (config.storageDriver === 'db') {
    const [row] = await query('SELECT mime, data FROM files WHERE name = ? AND visibility = ?', [name, visibility]);
    return row ? { buffer: row.data, mime: row.mime } : null;
  }
  try {
    const buffer = await fs.readFile(path.join(DIRS[visibility], name));
    return { buffer, mime: MIME_BY_EXT[path.extname(name)] };
  } catch {
    return null;
  }
}
