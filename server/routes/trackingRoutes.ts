import { Router, type Request, type Response } from 'express';
import { VALID_INCIDENT_ID_RE } from '../config/env';
import { createAppCheckMiddleware } from '../middleware/appCheck';
import { createRateLimiter } from '../middleware/rateLimit';
import { normalizeTrackingCode } from '../services/trackingService';

export function createTrackingRouter(options?: { appCheckEnforced?: boolean }) {
  const router = Router();
  const appCheck = createAppCheckMiddleware({ enforced: options?.appCheckEnforced });
  const trackingRateLimit = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    label: 'report tracking',
    keyPrefix: 'tracking',
  });

  router.post(
    '/api/v1/tracking/lookup',
    trackingRateLimit,
    appCheck,
    (req: Request, res: Response) => {
      const incidentId = typeof req.body?.incidentId === 'string' ? req.body.incidentId.trim() : '';
      const trackingCode =
        typeof req.body?.trackingCode === 'string' ? req.body.trackingCode.trim() : '';

      if (!VALID_INCIDENT_ID_RE.test(incidentId)) {
        return res.status(400).json({
          error: 'Enter a valid incident reference number.',
        });
      }

      const normalizedCode = normalizeTrackingCode(trackingCode);
      if (normalizedCode.length < 8 || normalizedCode.length > 64) {
        return res.status(400).json({
          error: 'Enter a valid private tracking code.',
        });
      }

      return res.status(503).json({
        configured: false,
        error:
          'Cross-device tracking lookup is unavailable because this environment does not have server-side database credentials.',
      });
    }
  );

  return router;
}
