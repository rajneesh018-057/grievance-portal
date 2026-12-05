import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { config } from './config.js';

const make = (sub) => {
  const dir = path.join(config.uploadDir, sub);
  fs.mkdirSync(dir, { recursive: true });
  return multer({
    storage: multer.diskStorage({
      destination: dir,
      filename: (_req, file, cb) => cb(null, `${randomUUID()}${path.extname(file.originalname).slice(0, 10)}`),
    }),
    limits: { fileSize: 10 * 1024 * 1024, files: 5 },
  });
};

// Public files (contractor can see) and internal files (officers only) live in different folders AND different tables.
export const publicUpload = make('public');
export const internalUpload = make('internal');
export const uploadPath = (sub, storedName) => path.join(config.uploadDir, sub, path.basename(storedName));
