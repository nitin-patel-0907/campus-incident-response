import { Router, type Request, type Response } from 'express';
import { BLUEPRINT_LIMITS, clampStr } from '../../src/lib/validation/heuristics';
import { detectImageMimeFromMagicBytes } from '../../src/lib/validation/imageValidation';
import { createAppCheckMiddleware } from '../middleware/appCheck';
import { createRateLimiter } from '../middleware/rateLimit';
import {
  analyzeImageWithGeminiOrFallback,
  classifyIncidentWithGeminiOrFallback,
} from '../services/geminiService';
import { imageUploadMiddleware } from '../services/uploadService';

export function createAiRouter(options?: { appCheckEnforced?: boolean }) {
  const router = Router();
  const appCheck = createAppCheckMiddleware({ enforced: options?.appCheckEnforced });

  const classifyRateLimit = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 25,
    label: 'incident classification',
    keyPrefix: 'classify',
  });

  const imageRateLimit = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 12,
    label: 'image analysis',
    keyPrefix: 'image',
  });

  router.post(
    '/api/v1/ai/classify-incident',
    classifyRateLimit,
    appCheck,
    async (req: Request, res: Response) => {
      const rawReport = typeof req.body?.reportText === 'string' ? req.body.reportText : '';
      const reportText = clampStr(rawReport, BLUEPRINT_LIMITS.descriptionMax);

      if (reportText.length < BLUEPRINT_LIMITS.descriptionMin) {
        return res.status(400).json({
          error: `reportText must be at least ${BLUEPRINT_LIMITS.descriptionMin} characters.`,
        });
      }

      const result = await classifyIncidentWithGeminiOrFallback(reportText);
      return res.json(result);
    }
  );

  router.post(
    '/api/v1/ai/analyze-image',
    imageRateLimit,
    appCheck,
    imageUploadMiddleware.single('file'),
    async (req: Request, res: Response) => {
      const file = req.file;
      if (!file) {
        return res.status(400).json({ error: 'No image file uploaded.' });
      }

      const detectedMime = detectImageMimeFromMagicBytes(file.buffer);
      if (!detectedMime) {
        return res.status(400).json({
          error:
            'Unsupported or invalid image file signature. Only JPEG, PNG, WebP, and HEIC images are accepted.',
        });
      }

      const result = await analyzeImageWithGeminiOrFallback(
        file.buffer,
        detectedMime,
        file.originalname
      );
      return res.json(result);
    }
  );

  return router;
}
