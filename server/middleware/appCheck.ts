import type { NextFunction, Request, Response } from 'express';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAppCheck } from 'firebase-admin/app-check';
import { loadServerConfig } from '../config/env';

function ensureAdminAppInitialized(projectId: string | null) {
  if (getApps().length > 0) {
    return getApps()[0];
  }
  return projectId ? initializeApp({ projectId }) : initializeApp();
}

export interface AppCheckMiddlewareOptions {
  enforced?: boolean;
  verifier?: (token: string) => Promise<void>;
}

/**
 * Verifies the `X-Firebase-AppCheck` header on public AI/tracking endpoints.
 * When `APP_CHECK_ENFORCED=false` (default when App Check / ADC is not yet configured),
 * requests proceed normally without failing in local dev or environments lacking IAM credentials.
 */
export function createAppCheckMiddleware(options: AppCheckMiddlewareOptions = {}) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const config = loadServerConfig();
    const isEnforced = options.enforced ?? config.appCheckEnforced;
    const token = req.header('X-Firebase-AppCheck')?.trim() || '';

    if (!isEnforced) {
      return next();
    }

    if (!token) {
      return res.status(401).json({
        error: 'Request verification token is required.',
      });
    }

    try {
      if (options.verifier) {
        await options.verifier(token);
      } else {
        const app = ensureAdminAppInitialized(config.firebaseProjectId);
        await getAppCheck(app).verifyToken(token);
      }
      return next();
    } catch {
      return res.status(401).json({
        error: 'Request verification failed. Please refresh the page and try again.',
      });
    }
  };
}
