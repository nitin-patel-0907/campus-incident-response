import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { loadServerConfig } from '../config/env';

export interface VerifiedAdminClaims {
  uid: string;
  email: string;
  emailVerified: boolean;
  signInProvider: string;
  authTime: number;
}

export type AdminIdTokenVerifier = (idToken: string) => Promise<{
  uid: string;
  email?: string;
  email_verified?: boolean;
  auth_time?: number;
  firebase?: { sign_in_provider?: string };
}>;

export interface AdminRequest extends Request {
  adminUser?: VerifiedAdminClaims;
}

function getDefaultAdminApp(projectId: string | null) {
  if (getApps().length > 0) {
    return getApp();
  }
  return projectId ? initializeApp({ projectId }) : initializeApp();
}

/**
 * Verifies Firebase ID token signature/claims WITHOUT revocation lookup
 * (no IAM role required on Starter Tier or standard GCP projects).
 * Enforces exact authorized administrator email, verified email status,
 * Email/Password sign-in provider, and optional recent reauthentication window.
 */
export function createRequireAdminMiddleware(options?: {
  requireRecentAuth?: boolean;
  maxAuthAgeSeconds?: number;
  tokenVerifier?: AdminIdTokenVerifier;
  expectedAdminEmail?: string;
}) {
  return async (req: AdminRequest, res: Response, next: NextFunction) => {
    const config = loadServerConfig();
    const expectedEmail = (options?.expectedAdminEmail || config.adminEmail).trim().toLowerCase();
    const maxAgeSec = options?.maxAuthAgeSeconds ?? config.adminReauthMaxAgeSeconds;
    const authHeader = req.header('Authorization') || '';

    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        error: 'Administrator authentication token is required.',
      });
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token || token.length < 20) {
      return res.status(401).json({
        error: 'Administrator authentication token is invalid.',
      });
    }

    let decoded;
    try {
      if (options?.tokenVerifier) {
        decoded = await options.tokenVerifier(token);
      } else {
        const app = getDefaultAdminApp(config.firebaseProjectId);
        // Intentionally omits checkRevoked=true so token verification requires no IAM role.
        decoded = await getAuth(app).verifyIdToken(token);
      }
    } catch {
      return res.status(401).json({
        error: 'Session verification failed. Please sign in again as the authorised administrator.',
      });
    }

    const email = (decoded.email || '').trim().toLowerCase();
    const signInProvider = decoded.firebase?.sign_in_provider || '';
    const emailVerified = Boolean(decoded.email_verified);
    const authTime = typeof decoded.auth_time === 'number' ? decoded.auth_time : 0;

    if (!email || email !== expectedEmail) {
      return res.status(403).json({
        error: 'Access denied. Only the authorised campus safety administrator may perform this action.',
      });
    }

    if (!emailVerified) {
      return res.status(403).json({
        error: 'Administrator email address must be verified before performing this action.',
      });
    }

    if (signInProvider !== 'password') {
      return res.status(403).json({
        error: 'Administrator access requires Email/Password authentication.',
      });
    }

    if (options?.requireRecentAuth) {
      const nowSec = Math.floor(Date.now() / 1000);
      if (!authTime || nowSec - authTime > maxAgeSec) {
        return res.status(403).json({
          code: 'REAUTH_REQUIRED',
          error: `Recent administrator reauthentication is required (within ${Math.round(maxAgeSec / 60)} minutes). Please reauthenticate and try again.`,
        });
      }
    }

    req.adminUser = {
      uid: decoded.uid,
      email,
      emailVerified,
      signInProvider,
      authTime,
    };

    return next();
  };
}
