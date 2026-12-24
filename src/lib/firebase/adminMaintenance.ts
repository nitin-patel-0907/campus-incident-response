import {
  Timestamp,
  collection,
  deleteField,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  where,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import {
  OperationType,
  db,
  getAdminDb,
  handleFirestoreError,
} from "@/lib/firebase/client";
import type { PublicStatusRecord } from "@/lib/firebase/types";
import { toIso } from "@/lib/firebase/types";
import { computePublicStatusKey } from "@/lib/utils/publicTracking";
import { BLUEPRINT_LIMITS, clampStr, isAlwaysReviewCategory } from "@/lib/validation/incidentEngine";

export interface PurgePreviewCounts {
  incidents: number;
  reviewQueue: number;
  reporterPrivate: number;
  publicStatus: number;
  sensitiveCount: number; // ragging / sexual_harassment / harassment
  auditLogsPreserved: number;
}

export interface PurgeProgress {
  phase: string;
  deletedPrivate: number;
  deletedReview: number;
  deletedPublicStatus: number;
  deletedIncidents: number;
  totalEstimate: number;
  operationId: string;
}

/**
 * Fetches a single public status document by Complaint ID + Tracking Code (read-by-SHA-256-hash).
 */
export async function fetchPublicStatusByCredentials(
  incidentId: string,
  trackingCode: string
): Promise<PublicStatusRecord | null> {
  const statusKey = await computePublicStatusKey(incidentId, trackingCode);
  try {
    const snap = await getDoc(doc(db, "publicStatus", statusKey));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      statusKey: snap.id,
      incidentId: String(data.incidentId || incidentId).toUpperCase(),
      status: data.status || "unresolved",
      incidentType: String(data.incidentType || "other"),
      severity: String(data.severity || "medium"),
      location: String(data.location || "Campus Grounds"),
      statusNote: typeof data.statusNote === "string" ? data.statusNote : undefined,
      createdAt: toIso(data.createdAt),
      updatedAt: toIso(data.updatedAt),
      resolvedAt: data.resolvedAt ? toIso(data.resolvedAt) : undefined,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `publicStatus/${statusKey}`);
  }
}

async function scanAllIncidentRefs(): Promise<
  Array<{
    id: string;
    anonymous: boolean;
    publicStatusKey?: string;
    incidentType: string;
    status: string;
    resolvedAtMs: number | null;
    createdAtMs: number;
  }>
> {
  const adminDb = getAdminDb();
  const out: Array<{
    id: string;
    anonymous: boolean;
    publicStatusKey?: string;
    incidentType: string;
    status: string;
    resolvedAtMs: number | null;
    createdAtMs: number;
  }> = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
  while (true) {
    const q = cursor
      ? query(collection(adminDb, "incidents"), orderBy("createdAt", "desc"), startAfter(cursor), limit(250))
      : query(collection(adminDb, "incidents"), orderBy("createdAt", "desc"), limit(250));
    const snap = await getDocs(q);
    if (snap.empty) break;
    for (const d of snap.docs) {
      const data = d.data();
      out.push({
        id: d.id,
        anonymous: Boolean(data.anonymous),
        publicStatusKey:
          typeof data.publicStatusKey === "string" ? data.publicStatusKey : undefined,
        incidentType: String(data.incidentType || "other"),
        status: String(data.status || "unresolved"),
        resolvedAtMs:
          data.resolvedAt instanceof Timestamp
            ? data.resolvedAt.toMillis()
            : typeof data.resolvedAt === "string"
            ? new Date(data.resolvedAt).getTime()
            : null,
        createdAtMs:
          data.createdAt instanceof Timestamp
            ? data.createdAt.toMillis()
            : new Date(toIso(data.createdAt)).getTime(),
      });
    }
    cursor = snap.docs[snap.docs.length - 1];
    if (snap.docs.length < 250) break;
  }
  return out;
}

export async function fetchPurgePreviewCounts(): Promise<PurgePreviewCounts> {
  const adminDb = getAdminDb();
  try {
    const [incidentsList, reviewSnap, auditSnap] = await Promise.all([
      scanAllIncidentRefs(),
      getCountFromServer(collection(adminDb, "reviewQueue")),
      getCountFromServer(collection(adminDb, "auditLogs")),
    ]);

    const reporterPrivate = incidentsList.filter((i) => !i.anonymous).length;
    const publicStatus = incidentsList.filter((i) => Boolean(i.publicStatusKey)).length;
    const sensitiveCount = incidentsList.filter((i) => isAlwaysReviewCategory(i.incidentType)).length;

    return {
      incidents: incidentsList.length,
      reviewQueue: reviewSnap.data().count,
      reporterPrivate,
      publicStatus,
      sensitiveCount,
      auditLogsPreserved: auditSnap.data().count,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "incidents");
  }
}

export async function deleteSingleComplaintInFirestore(params: {
  incidentId: string;
  adminUid: string;
  adminLabel: string;
}): Promise<void> {
  const adminDb = getAdminDb();
  const { incidentId } = params;
  const logId = `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

  try {
    const [incSnap, revSnap, privSnap] = await Promise.all([
      getDoc(doc(adminDb, "incidents", incidentId)),
      getDoc(doc(adminDb, "reviewQueue", incidentId)),
      getDoc(doc(adminDb, "incidents", incidentId, "private", "reporter")),
    ]);

    if (!incSnap.exists()) {
      throw new Error("Complaint record was already deleted or not found.");
    }

    const incData = incSnap.data();
    const publicStatusKey =
      typeof incData.publicStatusKey === "string" ? incData.publicStatusKey : undefined;

    const batch = writeBatch(adminDb);
    if (privSnap.exists()) {
      batch.delete(doc(adminDb, "incidents", incidentId, "private", "reporter"));
    }
    if (revSnap.exists()) {
      batch.delete(doc(adminDb, "reviewQueue", incidentId));
    }
    if (publicStatusKey) {
      batch.delete(doc(adminDb, "publicStatus", publicStatusKey));
    }
    batch.delete(doc(adminDb, "incidents", incidentId));
    batch.set(doc(adminDb, "auditLogs", logId), {
      logId,
      ownerId: params.adminUid,
      incidentId,
      action: "Complaint Deleted",
      complianceStatus: "Deleted",
      status: "deleted",
      details: clampStr(
        `Deleted complaint ${incidentId} and linked private/review/status records by ${params.adminLabel}.`,
        BLUEPRINT_LIMITS.actionDetailsMax
      ),
      automated: false,
      policiesChecked: ["Single Record Deletion", "Linked Record Cleanup"],
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `incidents/${incidentId}`);
  }
}

async function deleteDocRefsInBatches(
  adminDb: ReturnType<typeof getAdminDb>,
  refs: Array<ReturnType<typeof doc>>,
  onBatch: (deletedInBatch: number) => void
): Promise<number> {
  let deleted = 0;
  const CHUNK_SIZE = 150;
  for (let i = 0; i < refs.length; i += CHUNK_SIZE) {
    const chunk = refs.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(adminDb);
    for (const ref of chunk) {
      batch.delete(ref);
    }
    await batch.commit();
    deleted += chunk.length;
    onBatch(chunk.length);
  }
  return deleted;
}

/**
 * Client-side batched Danger Zone purge.
 * Order: reporter private -> reviewQueue -> publicStatus -> incidents.
 * Preserves accounts, auditLogs, and counters. Writes ONE final audit record.
 */
export async function purgeAllComplaintsInFirestore(params: {
  adminUid: string;
  adminLabel: string;
  onProgress?: (progress: PurgeProgress) => void;
}): Promise<PurgeProgress> {
  const adminDb = getAdminDb();
  const operationId = `PURGE-${Date.now()}`;

  const incidentsList = await scanAllIncidentRefs();

  // Also collect all reviewQueue doc IDs (including orphans!)
  const reviewIds: string[] = [];
  let revCursor: QueryDocumentSnapshot<DocumentData> | null = null;
  while (true) {
    const q = revCursor
      ? query(collection(adminDb, "reviewQueue"), startAfter(revCursor), limit(250))
      : query(collection(adminDb, "reviewQueue"), limit(250));
    const snap = await getDocs(q);
    if (snap.empty) break;
    for (const d of snap.docs) reviewIds.push(d.id);
    revCursor = snap.docs[snap.docs.length - 1];
    if (snap.docs.length < 250) break;
  }

  const privateRefs = incidentsList
    .filter((i) => !i.anonymous)
    .map((i) => doc(adminDb, "incidents", i.id, "private", "reporter"));
  const reviewRefs = reviewIds.map((id) => doc(adminDb, "reviewQueue", id));
  const publicStatusRefs = incidentsList
    .filter((i) => Boolean(i.publicStatusKey))
    .map((i) => doc(adminDb, "publicStatus", i.publicStatusKey!));
  const incidentRefs = incidentsList.map((i) => doc(adminDb, "incidents", i.id));

  const progress: PurgeProgress = {
    phase: "Deleting private reporter records...",
    deletedPrivate: 0,
    deletedReview: 0,
    deletedPublicStatus: 0,
    deletedIncidents: 0,
    totalEstimate:
      privateRefs.length + reviewRefs.length + publicStatusRefs.length + incidentRefs.length,
    operationId,
  };
  params.onProgress?.({ ...progress });

  await deleteDocRefsInBatches(adminDb, privateRefs, (n) => {
    progress.deletedPrivate += n;
    params.onProgress?.({ ...progress });
  });

  progress.phase = "Deleting review queue records...";
  params.onProgress?.({ ...progress });
  await deleteDocRefsInBatches(adminDb, reviewRefs, (n) => {
    progress.deletedReview += n;
    params.onProgress?.({ ...progress });
  });

  progress.phase = "Deleting public tracking status records...";
  params.onProgress?.({ ...progress });
  await deleteDocRefsInBatches(adminDb, publicStatusRefs, (n) => {
    progress.deletedPublicStatus += n;
    params.onProgress?.({ ...progress });
  });

  progress.phase = "Deleting complaint records...";
  params.onProgress?.({ ...progress });
  await deleteDocRefsInBatches(adminDb, incidentRefs, (n) => {
    progress.deletedIncidents += n;
    params.onProgress?.({ ...progress });
  });

  // Write ONE final audit log preserving accounts, counters, and existing auditLogs
  const logId = `LOG-PURGE-${Date.now()}`;
  const batch = writeBatch(adminDb);
  batch.set(doc(adminDb, "auditLogs", logId), {
    logId,
    ownerId: params.adminUid,
    incidentId: operationId,
    action: "All Complaints Cleared",
    complianceStatus: "Purged",
    status: "completed",
    details: clampStr(
      `Cleared by ${params.adminLabel}: ${progress.deletedIncidents} complaints, ${progress.deletedReview} review items, ${progress.deletedPrivate} private records, ${progress.deletedPublicStatus} tracking records. Audit logs and counters preserved.`,
      BLUEPRINT_LIMITS.actionDetailsMax
    ),
    automated: false,
    policiesChecked: [
      "CSV Backup Exported",
      "Password Reauthentication",
      "Batched Record Deletion",
    ],
    createdAt: serverTimestamp(),
  });
  await batch.commit();

  progress.phase = "Completed";
  params.onProgress?.({ ...progress });
  return progress;
}

export async function previewResolvedOlderThan(days: number): Promise<{
  count: number;
  sensitiveCount: number;
}> {
  const cutoffMs = Date.now() - Math.max(1, days) * 86_400_000;
  const all = await scanAllIncidentRefs();
  const matching = all.filter(
    (item) =>
      item.status === "resolved" &&
      (item.resolvedAtMs ?? item.createdAtMs) <= cutoffMs
  );
  return {
    count: matching.length,
    sensitiveCount: matching.filter((item) => isAlwaysReviewCategory(item.incidentType)).length,
  };
}

export async function deleteResolvedOlderThanInFirestore(params: {
  days: number;
  adminUid: string;
  adminLabel: string;
}): Promise<{ deletedIncidents: number }> {
  const adminDb = getAdminDb();
  const cutoffMs = Date.now() - Math.max(1, params.days) * 86_400_000;
  const all = await scanAllIncidentRefs();
  const matching = all.filter(
    (item) =>
      item.status === "resolved" &&
      (item.resolvedAtMs ?? item.createdAtMs) <= cutoffMs
  );

  if (matching.length === 0) return { deletedIncidents: 0 };

  const privateRefs = matching
    .filter((i) => !i.anonymous)
    .map((i) => doc(adminDb, "incidents", i.id, "private", "reporter"));
  const reviewRefs = matching.map((i) => doc(adminDb, "reviewQueue", i.id));
  const publicStatusRefs = matching
    .filter((i) => Boolean(i.publicStatusKey))
    .map((i) => doc(adminDb, "publicStatus", i.publicStatusKey!));
  const incidentRefs = matching.map((i) => doc(adminDb, "incidents", i.id));

  await deleteDocRefsInBatches(adminDb, privateRefs, () => {});
  await deleteDocRefsInBatches(adminDb, reviewRefs, () => {});
  await deleteDocRefsInBatches(adminDb, publicStatusRefs, () => {});
  const deletedIncidents = await deleteDocRefsInBatches(adminDb, incidentRefs, () => {});

  const opId = `RETENTION-${Date.now()}`;
  const batch = writeBatch(adminDb);
  batch.set(doc(adminDb, "auditLogs", `LOG-${opId}`), {
    logId: `LOG-${opId}`,
    ownerId: params.adminUid,
    incidentId: opId,
    action: "Old Resolved Complaints Deleted",
    complianceStatus: "Retention",
    status: "completed",
    details: clampStr(
      `Deleted ${deletedIncidents} resolved complaints older than ${params.days} days by ${params.adminLabel}.`,
      BLUEPRINT_LIMITS.actionDetailsMax
    ),
    automated: false,
    policiesChecked: [
      "Password Reauthentication",
      "Retention Window Filter",
      "Batched Record Deletion",
    ],
    createdAt: serverTimestamp(),
  });
  await batch.commit();

  return { deletedIncidents };
}

/**
 * Helper to keep publicStatus/{statusKey} synced during admin updates.
 */
export function buildPublicStatusSyncUpdate(params: {
  status: "unresolved" | "in_progress" | "resolved" | "spam";
  statusNote: string;
  includeResolvedAt?: "set" | "clear" | "keep";
}): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    status: params.status,
    statusNote: clampStr(params.statusNote, 240),
    updatedAt: serverTimestamp(),
  };
  if (params.includeResolvedAt === "set") {
    payload.resolvedAt = serverTimestamp();
  } else if (params.includeResolvedAt === "clear") {
    payload.resolvedAt = deleteField();
  }
  return payload;
}
