import { Router, type Response } from 'express';
import { z } from 'zod';
import { loadServerConfig } from '../config/env';
import { createRateLimiter } from '../middleware/rateLimit';
import {
  createRequireAdminMiddleware,
  type AdminIdTokenVerifier,
  type AdminRequest,
} from '../middleware/requireAdmin';

export const PURGE_CONFIRMATION_PHRASE = 'DELETE ALL COMPLAINTS';

export interface PurgePreviewSummary {
  totalComplaints: number;
  totalReviewRecords: number;
  orphanedReviewRecords: number;
  totalNestedReporterRecords: number;
  otherNestedRecords: number;
  totalRecordsToDelete: number;
  preservedAuditLogsCount: number;
  auditLogsPreserved: true;
  accountsPreserved: true;
  generatedAt: string;
}

export interface PurgeJobStatus {
  jobId: string;
  operationId: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'partial';
  startedByUid: string;
  startedAt: string;
  updatedAt: string;
  completedAt?: string;
  expectedTotal?: number;
  deletedCounts: {
    incidents: number;
    reviewQueue: number;
    orphanedReviewQueue: number;
    nestedReporterRecords: number;
    otherNestedRecords: number;
    total: number;
  };
  remainingCounts?: {
    incidents: number;
    reviewQueue: number;
    nestedRecords: number;
  };
  auditLogId?: string;
  lastError?: string;
}

/**
 * Clean backend interface for privileged Firestore purge operations.
 * On AI Studio Starter Tier projects (no Cloud Billing / IAM), no Admin SDK
 * Firestore adapter is attached and endpoints return honest HTTP 503.
 */
export interface AdminPurgeBackend {
  previewPurge: () => Promise<PurgePreviewSummary>;
  startPurge: (params: {
    adminUid: string;
    adminEmail: string;
    idempotencyKey?: string;
    expectedTotal?: number;
  }) => Promise<PurgeJobStatus>;
  getPurgeJob: (jobId: string) => Promise<PurgeJobStatus | null>;
}

const purgeRequestSchema = z.object({
  confirmation: z.string().trim(),
  expectedTotal: z.number().int().min(0).max(10_000_000).optional(),
  idempotencyKey: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{8,128}$/)
    .optional(),
});

const jobIdParamSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_-]{6,128}$/);

export interface AdminRouterOptions {
  tokenVerifier?: AdminIdTokenVerifier;
  expectedAdminEmail?: string;
  maxAuthAgeSeconds?: number;
  purgeBackend?: AdminPurgeBackend | null;
}

function sendUnavailablePurgeResponse(res: Response) {
  const config = loadServerConfig();
  return res.status(503).json({
    configured: false,
    code: 'ADMIN_FIRESTORE_UNAVAILABLE',
    projectId: config.firebaseProjectId,
    error:
      'Server-side Firestore purge is unavailable on this Google-hosted Starter Tier project because the server runtime has no IAM access to Firestore.',
    upgradeInstructions:
      'To enable Admin SDK bulk deletion and server-side aggregation, upgrade the Firebase project to a standard Google Cloud project with billing enabled, grant the server service account roles/datastore.user, and deploy the Express backend to a Node.js host.',
  });
}

export function createAdminRouter(options?: AdminRouterOptions) {
  const router = Router();
  const purgeBackend = options?.purgeBackend ?? null;

  const adminReadRateLimit = createRateLimiter({
    windowMs: 60 * 1000,
    max: 20,
    label: 'administrator data management',
    keyPrefix: 'admin-data-read',
  });

  const adminPurgeRateLimit = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 5,
    label: 'complaint history purge',
    keyPrefix: 'admin-purge',
  });

  const requireAdmin = createRequireAdminMiddleware({
    tokenVerifier: options?.tokenVerifier,
    expectedAdminEmail: options?.expectedAdminEmail,
    maxAuthAgeSeconds: options?.maxAuthAgeSeconds,
    requireRecentAuth: false,
  });

  const requireRecentAdmin = createRequireAdminMiddleware({
    tokenVerifier: options?.tokenVerifier,
    expectedAdminEmail: options?.expectedAdminEmail,
    maxAuthAgeSeconds: options?.maxAuthAgeSeconds,
    requireRecentAuth: true,
  });

  router.post(
    '/api/v1/admin/complaints/purge-preview',
    adminReadRateLimit,
    requireAdmin,
    async (_req: AdminRequest, res: Response) => {
      if (!purgeBackend) {
        return sendUnavailablePurgeResponse(res);
      }
      try {
        const preview = await purgeBackend.previewPurge();
        return res.status(200).json(preview);
      } catch (err) {
        return res.status(500).json({
          error:
            err instanceof Error
              ? err.message
              : 'Unable to calculate complaint purge preview.',
        });
      }
    }
  );

  router.post(
    '/api/v1/admin/complaints/purge',
    adminPurgeRateLimit,
    requireRecentAdmin,
    async (req: AdminRequest, res: Response) => {
      const parsed = purgeRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Invalid purge request payload.',
        });
      }

      if (parsed.data.confirmation !== PURGE_CONFIRMATION_PHRASE) {
        return res.status(400).json({
          code: 'INVALID_CONFIRMATION',
          error: `Type ${PURGE_CONFIRMATION_PHRASE} exactly to confirm deletion.`,
        });
      }

      if (!purgeBackend) {
        return sendUnavailablePurgeResponse(res);
      }

      try {
        const job = await purgeBackend.startPurge({
          adminUid: req.adminUser!.uid,
          adminEmail: req.adminUser!.email,
          idempotencyKey: parsed.data.idempotencyKey,
          expectedTotal: parsed.data.expectedTotal,
        });
        const statusCode = job.status === 'completed' ? 200 : 202;
        return res.status(statusCode).json(job);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to execute complaint purge operation.';
        if (message.toLowerCase().includes('already in progress')) {
          return res.status(409).json({
            code: 'PURGE_IN_PROGRESS',
            error: message,
          });
        }
        return res.status(500).json({ error: message });
      }
    }
  );

  router.get(
    '/api/v1/admin/complaints/purge-jobs/:jobId',
    adminReadRateLimit,
    requireAdmin,
    async (req: AdminRequest, res: Response) => {
      const parsedId = jobIdParamSchema.safeParse(req.params.jobId);
      if (!parsedId.success) {
        return res.status(400).json({
          error: 'Invalid purge operation ID.',
        });
      }

      if (!purgeBackend) {
        return sendUnavailablePurgeResponse(res);
      }

      try {
        const job = await purgeBackend.getPurgeJob(parsedId.data);
        if (!job) {
          return res.status(404).json({
            error: 'Purge operation record not found.',
          });
        }
        return res.status(200).json(job);
      } catch {
        return res.status(500).json({
          error: 'Unable to retrieve purge operation status.',
        });
      }
    }
  );

  return router;
}
