import multer from 'multer';
import { MAX_IMAGE_UPLOAD_BYTES } from '../config/env';
import { isAllowedImageMime } from '../../src/lib/validation/imageValidation';

export const imageUploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_UPLOAD_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!isAllowedImageMime(file.mimetype)) {
      const err = new Error('Only JPEG, PNG, WebP, or HEIC images are accepted.');
      (err as Error & { status?: number }).status = 400;
      return cb(err);
    }
    cb(null, true);
  },
});
