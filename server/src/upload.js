import crypto from 'node:crypto';
import multer from 'multer';
import { config } from './config.js';
import { background } from './services/background.js';
import { perceptualHash } from './services/photoHash.js';
import { deleteFile, saveFile } from './services/storage.js';
import { HttpError } from './utils.js';

// Public: listing photos. Private: ID documents, authority documents, fraud evidence (admin-only).
const IMAGE_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const DOCUMENT_TYPES = { ...IMAGE_TYPES, 'application/pdf': '.pdf' };

/*
 * Files are held in memory, then saved through the storage service (disk or database),
 * which sets file.filename like multer's disk storage did, so routes don't change.
 * Usage stays multer-like: imageUpload.array('images', 8), privateUpload.single('document').
 */
function makeUpload(visibility, types, maxFiles) {
  const parser = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: maxFiles },
    fileFilter: (_req, file, cb) =>
      types[file.mimetype] ? cb(null, true) : cb(new HttpError(400, 'Unsupported file type')),
  });

  async function persist(req, res, next) {
    const files = req.file ? [req.file] : req.files || [];
    for (const file of files) {
      file.hash = crypto.createHash('sha256').update(file.buffer).digest('hex');
      if (file.mimetype.startsWith('image/')) file.phash = await perceptualHash(file.buffer);
      file.filename = await saveFile({ buffer: file.buffer, mime: file.mimetype, ext: types[file.mimetype], visibility });
      file.buffer = null;
    }
    // If the route then rejects the request, remove the files so nothing is left orphaned.
    res.on('finish', () => {
      if (res.statusCode >= 400) {
        for (const file of files) background(deleteFile(file.filename, visibility), 'upload-cleanup');
      }
    });
    next();
  }

  return {
    single: (field) => [parser.single(field), persist],
    array: (field, max) => [parser.array(field, max), persist],
  };
}

export const imageUpload = makeUpload('public', IMAGE_TYPES, 8);
export const privateUpload = makeUpload('private', DOCUMENT_TYPES, 5);
