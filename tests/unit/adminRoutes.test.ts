// @vitest-environment node
import type { Server } from "http";
import type { AddressInfo } from "net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../server/index";
import type {
  AdminPurgeBackend,
  PurgeJobStatus,
  PurgePreviewSummary,
} from "../../server/routes/adminRoutes";
import type { AdminIdTokenVerifier } from "../../server/middleware/requireAdmin";

const ADMIN_EMAIL = "nkp.main8946@gmail.com";
const NOW_SEC = () => Math.floor(Date.now() / 1000);

function makeTokenVerifier(): AdminIdTokenVerifier {
  return async (token: string) => {
    switch (token) {
      case "valid-fresh-admin-token-123456":
        return {
          uid: "admin-uid-1",
          email: ADMIN_EMAIL,
          email_verified: true,
          auth_time: NOW_SEC() - 30,
          firebase: { sign_in_provider: "password" },
        };
      case "valid-stale-admin-token-123456":
        return {
          uid: "admin-uid-1",
          email: ADMIN_EMAIL,
          email_verified: true,
          auth_time: NOW_SEC() - 3600,
          firebase: { sign_in_provider: "password" },
        };
      case "wrong-email-admin-token-123456":
        return {
          uid: "other-uid-1",
          email: "student@university.edu",
          email_verified: true,
          auth_time: NOW_SEC() - 10,
          firebase: { sign_in_provider: "password" },
        };
      case "unverified-admin-token-123456":
        return {
          uid: "admin-uid-1",
          email: ADMIN_EMAIL,
          email_verified: false,
          auth_time: NOW_SEC() - 10,
          firebase: { sign_in_provider: "password" },
        };
      case "google-provider-admin-token-123456":
        return {
          uid: "admin-uid-1",
          email: ADMIN_EMAIL,
          email_verified: true,
          auth_time: NOW_SEC() - 10,
          firebase: { sign_in_provider: "google.com" },
        };
      default:
        throw new Error("Invalid token");
    }
  };
}

function makeInMemoryPurgeBackend() {
  let inProgress = false;
  const jobs = new Map<string, PurgeJobStatus>();

  const backend: AdminPurgeBackend = {
    async previewPurge(): Promise<PurgePreviewSummary> {
      return {
        totalComplaints: 12,
        totalReviewRecords: 5,
        orphanedReviewRecords: 2,
        totalNestedReporterRecords: 9,
        otherNestedRecords: 0,
        totalRecordsToDelete: 28,
        preservedAuditLogsCount: 14,
        auditLogsPreserved: true,
        accountsPreserved: true,
        generatedAt: new Date().toISOString(),
      };
    },
    async startPurge(params): Promise<PurgeJobStatus> {
      if (inProgress) {
        throw new Error("A complaint purge job is already in progress.");
      }
      if (params.idempotencyKey && jobs.has(params.idempotencyKey)) {
        return jobs.get(params.idempotencyKey)!;
      }
      const jobId = params.idempotencyKey || `purge-job-${Date.now()}`;
      const now = new Date().toISOString();
      const job: PurgeJobStatus = {
        jobId,
        operationId: `OP-${jobId}`,
        status: "completed",
        startedByUid: params.adminUid,
        startedAt: now,
        updatedAt: now,
        completedAt: now,
        expectedTotal: params.expectedTotal,
        deletedCounts: {
          incidents: 12,
          reviewQueue: 5,
          orphanedReviewQueue: 2,
          nestedReporterRecords: 9,
          otherNestedRecords: 0,
          total: 28,
        },
        auditLogId: "AUD-PURGE-1",
      };
      jobs.set(jobId, job);
      return job;
    },
    async getPurgeJob(jobId: string): Promise<PurgeJobStatus | null> {
      return jobs.get(jobId) ?? null;
    },
  };

  return {
    backend,
    setInProgress(val: boolean) {
      inProgress = val;
    },
  };
}

async function startTestServer(options: Parameters<typeof createApp>[0]) {
  const app = await createApp(options);
  let server!: Server;
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address() as AddressInfo;
  return {
    server,
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      ),
  };
}

describe("Admin purge API security and workflow", () => {
  let unavailableSrv: Awaited<ReturnType<typeof startTestServer>>;
  let activeSrv: Awaited<ReturnType<typeof startTestServer>>;
  let conflictSrv: Awaited<ReturnType<typeof startTestServer>>;
  const memoryBackend = makeInMemoryPurgeBackend();
  const conflictBackend = makeInMemoryPurgeBackend();
  conflictBackend.setInProgress(true);

  beforeAll(async () => {
    const verifier = makeTokenVerifier();
    unavailableSrv = await startTestServer({
      enableStaticOrVite: false,
      appCheckEnforced: false,
      adminRouterOptions: {
        tokenVerifier: verifier,
        expectedAdminEmail: ADMIN_EMAIL,
        maxAuthAgeSeconds: 300,
        purgeBackend: null,
      },
    });
    activeSrv = await startTestServer({
      enableStaticOrVite: false,
      appCheckEnforced: false,
      adminRouterOptions: {
        tokenVerifier: verifier,
        expectedAdminEmail: ADMIN_EMAIL,
        maxAuthAgeSeconds: 300,
        purgeBackend: memoryBackend.backend,
      },
    });
    conflictSrv = await startTestServer({
      enableStaticOrVite: false,
      appCheckEnforced: false,
      adminRouterOptions: {
        tokenVerifier: verifier,
        expectedAdminEmail: ADMIN_EMAIL,
        maxAuthAgeSeconds: 300,
        purgeBackend: conflictBackend.backend,
      },
    });
  });

  afterAll(async () => {
    await Promise.all([unavailableSrv.close(), activeSrv.close(), conflictSrv.close()]);
  });

  it("rejects missing or invalid bearer tokens with 401", async () => {
    const missingRes = await fetch(`${unavailableSrv.baseUrl}/api/v1/admin/complaints/purge-preview`, {
      method: "POST",
    });
    expect(missingRes.status).toBe(401);

    const invalidRes = await fetch(`${unavailableSrv.baseUrl}/api/v1/admin/complaints/purge-preview`, {
      method: "POST",
      headers: { Authorization: "Bearer invalid-token-value-123456" },
    });
    expect(invalidRes.status).toBe(401);
  });

  it("rejects wrong email, unverified email, and non-password providers with 403", async () => {
    const wrongEmail = await fetch(`${unavailableSrv.baseUrl}/api/v1/admin/complaints/purge-preview`, {
      method: "POST",
      headers: { Authorization: "Bearer wrong-email-admin-token-123456" },
    });
    expect(wrongEmail.status).toBe(403);

    const unverified = await fetch(`${unavailableSrv.baseUrl}/api/v1/admin/complaints/purge-preview`, {
      method: "POST",
      headers: { Authorization: "Bearer unverified-admin-token-123456" },
    });
    expect(unverified.status).toBe(403);

    const wrongProvider = await fetch(`${unavailableSrv.baseUrl}/api/v1/admin/complaints/purge-preview`, {
      method: "POST",
      headers: { Authorization: "Bearer google-provider-admin-token-123456" },
    });
    expect(wrongProvider.status).toBe(403);
  });

  it("returns honest HTTP 503 when Admin SDK Firestore purge backend is unavailable", async () => {
    const previewRes = await fetch(`${unavailableSrv.baseUrl}/api/v1/admin/complaints/purge-preview`, {
      method: "POST",
      headers: { Authorization: "Bearer valid-fresh-admin-token-123456" },
    });
    expect(previewRes.status).toBe(503);
    const body = (await previewRes.json()) as { code?: string; configured?: boolean };
    expect(body.code).toBe("ADMIN_FIRESTORE_UNAVAILABLE");
    expect(body.configured).toBe(false);

    const purgeRes = await fetch(`${unavailableSrv.baseUrl}/api/v1/admin/complaints/purge`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-fresh-admin-token-123456",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ confirmation: "DELETE ALL COMPLAINTS", expectedTotal: 0 }),
    });
    expect(purgeRes.status).toBe(503);
    const purgeBody = (await purgeRes.json()) as { code?: string };
    expect(purgeBody.code).toBe("ADMIN_FIRESTORE_UNAVAILABLE");
  });

  it("requires recent reauthentication and exact confirmation phrase on purge", async () => {
    const staleRes = await fetch(`${activeSrv.baseUrl}/api/v1/admin/complaints/purge`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-stale-admin-token-123456",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ confirmation: "DELETE ALL COMPLAINTS", expectedTotal: 28 }),
    });
    expect(staleRes.status).toBe(403);
    const staleBody = (await staleRes.json()) as { code?: string };
    expect(staleBody.code).toBe("REAUTH_REQUIRED");

    const badConfirm = await fetch(`${activeSrv.baseUrl}/api/v1/admin/complaints/purge`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-fresh-admin-token-123456",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ confirmation: "delete all", expectedTotal: 28 }),
    });
    expect(badConfirm.status).toBe(400);
    const badConfirmBody = (await badConfirm.json()) as { code?: string };
    expect(badConfirmBody.code).toBe("INVALID_CONFIRMATION");
  });

  it("executes preview, idempotent purge, and job status polling with a wired backend", async () => {
    const previewRes = await fetch(`${activeSrv.baseUrl}/api/v1/admin/complaints/purge-preview`, {
      method: "POST",
      headers: { Authorization: "Bearer valid-fresh-admin-token-123456" },
    });
    expect(previewRes.status).toBe(200);
    const preview = (await previewRes.json()) as PurgePreviewSummary;
    expect(preview.totalRecordsToDelete).toBe(28);
    expect(preview.orphanedReviewRecords).toBe(2);
    expect(preview.auditLogsPreserved).toBe(true);

    const purgeRes = await fetch(`${activeSrv.baseUrl}/api/v1/admin/complaints/purge`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-fresh-admin-token-123456",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        confirmation: "DELETE ALL COMPLAINTS",
        expectedTotal: 28,
        idempotencyKey: "idem_key_2026_01",
      }),
    });
    expect(purgeRes.status).toBe(200);
    const job = (await purgeRes.json()) as PurgeJobStatus;
    expect(job.status).toBe("completed");
    expect(job.auditLogId).toBe("AUD-PURGE-1");
    expect(job.deletedCounts.total).toBe(28);

    const statusRes = await fetch(
      `${activeSrv.baseUrl}/api/v1/admin/complaints/purge-jobs/${job.jobId}`,
      {
        headers: { Authorization: "Bearer valid-fresh-admin-token-123456" },
      }
    );
    expect(statusRes.status).toBe(200);
    const polled = (await statusRes.json()) as PurgeJobStatus;
    expect(polled.operationId).toBe(job.operationId);

    const missingJob = await fetch(
      `${activeSrv.baseUrl}/api/v1/admin/complaints/purge-jobs/nonexistent_job_1`,
      {
        headers: { Authorization: "Bearer valid-fresh-admin-token-123456" },
      }
    );
    expect(missingJob.status).toBe(404);
  });

  it("returns 409 when a purge operation is already in progress", async () => {
    const res = await fetch(`${conflictSrv.baseUrl}/api/v1/admin/complaints/purge`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-fresh-admin-token-123456",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ confirmation: "DELETE ALL COMPLAINTS", expectedTotal: 28 }),
    });
    expect(res.status).toBe(409);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe("PURGE_IN_PROGRESS");
  });
});
