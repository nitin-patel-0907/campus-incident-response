import {
  type DocumentData,
  type QueryConstraint,
  type QueryDocumentSnapshot,
  type Unsubscribe,
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  where,
  writeBatch,
} from "firebase/firestore";
import {
  OperationType,
  getAdminDb,
  getFirestoreForRole,
  handleFirestoreError,
} from "@/lib/firebase/client";
import { getReviewTargetHoursForPriority } from "@/lib/config/campusConfig";
import {
  isMissingIndexError,
  mapReviewItem,
  type FirestoreReviewItem,
  type PaginatedReviewQueueResult,
  type ReviewDecision,
  type ReviewQueueCounts,
} from "@/lib/firebase/types";
import { BLUEPRINT_LIMITS, clampStr } from "@/lib/validation/incidentEngine";
import { buildPublicStatusSyncUpdate } from "@/lib/firebase/adminMaintenance";

export const REVIEW_PRIORITY_RANK: Record<string, number> = {
  critical: 4,
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

/**
 * Sorts review queue items by priority first (Critical/Urgent -> High -> Medium -> Low).
 * Within each priority, oldest waiting complaints come first.
 */
export function sortReviewQueuePriorityFirst(
  items: FirestoreReviewItem[]
): FirestoreReviewItem[] {
  return [...items].sort((a, b) => {
    const rankDiff =
      (REVIEW_PRIORITY_RANK[(b.priority || "").toLowerCase()] || 0) -
      (REVIEW_PRIORITY_RANK[(a.priority || "").toLowerCase()] || 0);
    if (rankDiff !== 0) return rankDiff;
    const aTime = new Date(a.created_at).getTime();
    const bTime = new Date(b.created_at).getTime();
    if (Number.isFinite(aTime) && Number.isFinite(bTime) && aTime !== bTime) {
      return aTime - bTime; // oldest waiting first
    }
    return a.incidentId.localeCompare(b.incidentId);
  });
}

export interface ReviewAgeingInfo {
  ageMinutes: number;
  targetHours: number;
  isOverdue: boolean;
  label: string;
}

export function computeReviewAgeing(
  createdAtIso: string,
  status: string,
  priority: string,
  nowMs = Date.now(),
  overrideTargetHours?: number
): ReviewAgeingInfo {
  const targetHours =
    typeof overrideTargetHours === "number" && overrideTargetHours > 0
      ? overrideTargetHours
      : getReviewTargetHoursForPriority(priority);
  const createdMs = new Date(createdAtIso).getTime();
  const ageMinutes = Number.isFinite(createdMs)
    ? Math.max(0, Math.round((nowMs - createdMs) / 60000))
    : 0;
  const isOpen = status !== "completed";
  const isOverdue = isOpen && ageMinutes > targetHours * 60;

  let label = "< 1 min";
  if (ageMinutes >= 1440) {
    const days = Math.floor(ageMinutes / 1440);
    const hrs = Math.floor((ageMinutes % 1440) / 60);
    label = hrs > 0 ? `${days}d ${hrs}h` : `${days}d`;
  } else if (ageMinutes >= 60) {
    const hrs = Math.floor(ageMinutes / 60);
    const mins = ageMinutes % 60;
    label = mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  } else if (ageMinutes >= 1) {
    label = `${ageMinutes} min`;
  }

  return { ageMinutes, targetHours, isOverdue, label };
}

/**
 * Exact database-wide counts across all reviewQueue status buckets (no document ceiling).
 * Throws on error so UI never masks query failures as zeroes.
 */
export async function fetchReviewQueueCounts(params: {
  uid: string;
  isAdmin: boolean;
}): Promise<ReviewQueueCounts> {
  const path = "reviewQueue";
  const activeDb = getFirestoreForRole(params.isAdmin);
  const col = collection(activeDb, path);
  const ownerFilter = params.isAdmin ? [] : [where("ownerId", "==", params.uid)];

  try {
    const [totalSnap, pendingSnap, inReviewSnap, awaitingInfoSnap, escalatedSnap, completedSnap, highOpenSnap] =
      await Promise.all([
        getCountFromServer(query(col, ...ownerFilter)),
        getCountFromServer(query(col, ...ownerFilter, where("status", "==", "pending"))),
        getCountFromServer(query(col, ...ownerFilter, where("status", "==", "in_review"))),
        getCountFromServer(query(col, ...ownerFilter, where("status", "==", "awaiting_info"))),
        getCountFromServer(query(col, ...ownerFilter, where("status", "==", "escalated"))),
        getCountFromServer(query(col, ...ownerFilter, where("status", "==", "completed"))),
        getCountFromServer(
          query(
            col,
            ...ownerFilter,
            where("priority", "in", ["urgent", "high"]),
            where("status", "in", ["pending", "in_review", "awaiting_info", "escalated"])
          )
        ),
      ]);

    return {
      total: totalSnap.data().count,
      pending: pendingSnap.data().count,
      highPriorityOpen: highOpenSnap.data().count,
      inReview: inReviewSnap.data().count,
      awaitingInfo: awaitingInfoSnap.data().count,
      escalated: escalatedSnap.data().count,
      completed: completedSnap.data().count,
    };
  } catch (err) {
    // Fallback if composite index for priority+status isn't deployed yet
    if (isMissingIndexError(err)) {
      try {
        const baseQ = query(col, ...ownerFilter);
        const snap = await getDocs(baseQ);
        const rows = snap.docs.map((d) => mapReviewItem(d.id, d.data()));
        return {
          total: rows.length,
          pending: rows.filter((r) => r.status === "pending").length,
          highPriorityOpen: rows.filter(
            (r) => r.status !== "completed" && (r.priority === "urgent" || r.priority === "high")
          ).length,
          inReview: rows.filter((r) => r.status === "in_review").length,
          awaitingInfo: rows.filter((r) => r.status === "awaiting_info").length,
          escalated: rows.filter((r) => r.status === "escalated").length,
          completed: rows.filter((r) => r.status === "completed").length,
        };
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

/**
 * True cursor-based pagination for the Complaint Review Queue with NO 500-record ceiling.
 */
export async function fetchReviewQueuePage(params: {
  uid: string;
  isAdmin: boolean;
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  statusFilter?: string;
  priorityFilter?: string;
}): Promise<PaginatedReviewQueueResult> {
  const path = "reviewQueue";
  const pageSize = Math.max(10, Math.min(params.pageSize ?? 25, 200));
  const activeDb = getFirestoreForRole(params.isAdmin);
  const col = collection(activeDb, path);

  const buildConstraints = (includeEquality: boolean): QueryConstraint[] => {
    const constraints: QueryConstraint[] = [];
    if (!params.isAdmin) {
      constraints.push(where("ownerId", "==", params.uid));
    } else if (includeEquality) {
      if (params.statusFilter && params.statusFilter !== "all") {
        constraints.push(where("status", "==", params.statusFilter));
      } else if (params.priorityFilter && params.priorityFilter !== "all") {
        constraints.push(where("priority", "==", params.priorityFilter));
      }
    }
    // Order oldest-first in Firestore so longest-waiting items load first across pages
    constraints.push(orderBy("createdAt", "asc"));
    return constraints;
  };

  try {
    let snap;
    let indexFallbackUsed = false;
    try {
      const base = buildConstraints(true);
      const q = params.cursor
        ? query(col, ...base, startAfter(params.cursor), limit(pageSize))
        : query(col, ...base, limit(pageSize));
      snap = await getDocs(q);
    } catch (indexErr) {
      if (isMissingIndexError(indexErr)) {
        indexFallbackUsed = true;
        const base = params.isAdmin
          ? [orderBy("createdAt", "asc")]
          : [where("ownerId", "==", params.uid)];
        const q = params.cursor
          ? query(col, ...base, startAfter(params.cursor), limit(pageSize))
          : query(col, ...base, limit(pageSize));
        snap = await getDocs(q);
      } else {
        throw indexErr;
      }
    }

    const rows = sortReviewQueuePriorityFirst(
      snap.docs.map((d) => mapReviewItem(d.id, d.data()))
    );
    const lastDoc = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    const hasMore = snap.docs.length === pageSize;

    return {
      rows,
      lastDoc,
      hasMore,
      indexFallbackUsed,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export function subscribeToReviewQueue(params: {
  uid: string;
  isAdmin: boolean;
  limitCount?: number;
  onData: (rows: FirestoreReviewItem[], hasMore: boolean) => void;
  onError?: (err: Error) => void;
}): Unsubscribe {
  const path = "reviewQueue";
  const maxDocs = Math.max(10, Math.min(params.limitCount ?? 100, 1000));
  const activeDb = getFirestoreForRole(params.isAdmin);
  let fallbackUnsub: Unsubscribe | null = null;
  let disposed = false;

  const emitSnapshot = (docs: QueryDocumentSnapshot<DocumentData>[]) => {
    const rows = sortReviewQueuePriorityFirst(docs.map((d) => mapReviewItem(d.id, d.data())));
    params.onData(rows, docs.length === maxDocs);
  };

  const q = params.isAdmin
    ? query(collection(activeDb, path), orderBy("createdAt", "asc"), limit(maxDocs))
    : query(
        collection(activeDb, path),
        where("ownerId", "==", params.uid),
        orderBy("createdAt", "asc"),
        limit(maxDocs)
      );

  const primaryUnsub = onSnapshot(
    q,
    (snap) => emitSnapshot(snap.docs),
    (err) => {
      if (!params.isAdmin && isMissingIndexError(err) && !disposed) {
        console.warn(
          "Deploy firebase/firestore.indexes.json to enable server-side ordering for reviewQueue queries."
        );
        const fallbackQuery = query(
          collection(activeDb, path),
          where("ownerId", "==", params.uid),
          limit(maxDocs)
        );
        fallbackUnsub = onSnapshot(
          fallbackQuery,
          (snap) => emitSnapshot(snap.docs),
          (fallbackErr) => {
            if (params.onError) params.onError(fallbackErr);
          }
        );
        return;
      }
      if (params.onError) {
        params.onError(err);
      } else {
        console.error("Failed to subscribe to reviewQueue:", err instanceof Error ? err.name : "error");
      }
    }
  );

  return () => {
    disposed = true;
    primaryUnsub();
    if (fallbackUnsub) fallbackUnsub();
  };
}

export async function fetchReviewQueue(params: {
  uid: string;
  isAdmin: boolean;
  priorityFilter?: string;
  statusFilter?: string;
  limitCount?: number;
}): Promise<{ queue: FirestoreReviewItem[]; summary: Record<string, number> }> {
  const path = "reviewQueue";
  const maxDocs = Math.max(10, Math.min(params.limitCount ?? 200, 1000));
  const activeDb = getFirestoreForRole(params.isAdmin);
  try {
    const q = params.isAdmin
      ? query(collection(activeDb, path), orderBy("createdAt", "asc"), limit(maxDocs))
      : query(
          collection(activeDb, path),
          where("ownerId", "==", params.uid),
          orderBy("createdAt", "asc"),
          limit(maxDocs)
        );

    let snap;
    try {
      snap = await getDocs(q);
    } catch (indexErr) {
      if (!params.isAdmin && isMissingIndexError(indexErr)) {
        snap = await getDocs(
          query(collection(activeDb, path), where("ownerId", "==", params.uid), limit(maxDocs))
        );
      } else {
        throw indexErr;
      }
    }

    let rows = sortReviewQueuePriorityFirst(snap.docs.map((d) => mapReviewItem(d.id, d.data())));

    const summary = {
      total: rows.length,
      urgent: rows.filter((item) => item.priority === "urgent").length,
      high: rows.filter((item) => item.priority === "high").length,
      high_priority_open: rows.filter(
        (item) =>
          item.status !== "completed" &&
          (item.priority === "urgent" || item.priority === "high")
      ).length,
      medium: rows.filter((item) => item.priority === "medium").length,
      low: rows.filter((item) => item.priority === "low").length,
      pending: rows.filter((item) => item.status === "pending").length,
      in_review: rows.filter((item) => item.status === "in_review").length,
      awaiting_info: rows.filter((item) => item.status === "awaiting_info").length,
      escalated: rows.filter((item) => item.status === "escalated").length,
      completed: rows.filter((item) => item.status === "completed").length,
    };

    if (params.priorityFilter && params.priorityFilter !== "all") {
      rows = rows.filter((r) => r.priority === params.priorityFilter);
    }
    if (params.statusFilter && params.statusFilter !== "all") {
      rows = rows.filter((r) => r.status === params.statusFilter);
    }

    return { queue: rows, summary };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function startReviewInFirestore(params: {
  incidentId: string;
  reviewerUid: string;
  reviewerId: string;
}): Promise<void> {
  const adminDb = getAdminDb();
  const logId = `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  try {
    const batch = writeBatch(adminDb);
    batch.update(doc(adminDb, "reviewQueue", params.incidentId), {
      status: "in_review",
      reviewerUid: params.reviewerUid,
      reviewerId: clampStr(params.reviewerId, BLUEPRINT_LIMITS.displayNameMax),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(adminDb, "auditLogs", logId), {
      logId,
      ownerId: params.reviewerUid,
      incidentId: params.incidentId,
      action: "Review Started",
      complianceStatus: "In Review",
      status: "in_review",
      details: clampStr(
        `${params.reviewerId} started human verification review.`,
        BLUEPRINT_LIMITS.actionDetailsMax
      ),
      automated: false,
      policiesChecked: ["Human Oversight"],
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `reviewQueue/${params.incidentId}`);
  }
}

export async function completeReviewInFirestore(params: {
  incidentId: string;
  reviewerUid: string;
  reviewerId: string;
  action: ReviewDecision;
  notes: string;
}): Promise<void> {
  const adminDb = getAdminDb();
  const trimmedNotes = (params.notes || "").trim();

  if (params.action === "mark_invalid" && trimmedNotes.length < 5) {
    throw new Error("Please provide a reason (at least 5 characters) before marking a complaint invalid.");
  }

  const cleanNotes = clampStr(
    trimmedNotes || `Updated with human review decision: ${params.action.replace(/_/g, " ")}`,
    BLUEPRINT_LIMITS.notesMax
  );
  const nextStatus =
    params.action === "escalate"
      ? "escalated"
      : params.action === "request_info"
      ? "awaiting_info"
      : "completed";
  const logId = `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

  try {
    const incSnap = await getDoc(doc(adminDb, "incidents", params.incidentId));
    const incStatus = incSnap.exists() ? incSnap.data().status : null;

    if (params.action === "approve" && incStatus === "spam") {
      throw new Error(
        "This complaint is marked as spam/invalid. Reopen it from the Admin Panel before approving and resolving."
      );
    }
    if (params.action === "escalate" && incStatus === "spam") {
      throw new Error(
        "This complaint is marked as spam/invalid. Reopen it before escalating."
      );
    }

    const batch = writeBatch(adminDb);
    batch.update(doc(adminDb, "reviewQueue", params.incidentId), {
      status: nextStatus,
      reviewerUid: params.reviewerUid,
      reviewerId: clampStr(params.reviewerId, BLUEPRINT_LIMITS.displayNameMax),
      decision: params.action,
      notes: cleanNotes,
      updatedAt: serverTimestamp(),
    });

    if (params.action === "approve") {
      batch.update(doc(adminDb, "incidents", params.incidentId), {
        status: "resolved",
        resolutionFeedback: cleanNotes,
        resolutionReason: clampStr(cleanNotes, BLUEPRINT_LIMITS.resolutionReasonMax),
        resolvedBy: clampStr(params.reviewerId, BLUEPRINT_LIMITS.displayNameMax),
        resolvedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (params.action === "escalate" && incSnap.exists()) {
      const existingReasons: string[] = Array.isArray(incSnap.data().reviewReasons)
        ? incSnap.data().reviewReasons
        : [];
      batch.update(doc(adminDb, "incidents", params.incidentId), {
        status: "in_progress",
        humanReviewRequired: true,
        reviewReasons: Array.from(
          new Set([...existingReasons, "Escalated during human verification"])
        ).slice(0, BLUEPRINT_LIMITS.reviewReasonsMax),
        reviewExplanation: clampStr(cleanNotes, BLUEPRINT_LIMITS.explanationMax),
        updatedAt: serverTimestamp(),
      });
    } else if (params.action === "mark_duplicate" && incSnap.exists()) {
      const dupReason = clampStr(
        `Duplicate complaint: ${cleanNotes}`,
        BLUEPRINT_LIMITS.spamReasonMax
      );
      batch.update(doc(adminDb, "incidents", params.incidentId), {
        status: "spam",
        spamReason: dupReason,
        isGibberish: false,
        resolutionReason: dupReason,
        updatedAt: serverTimestamp(),
      });
    } else if (params.action === "mark_invalid" && incSnap.exists()) {
      const invReason = clampStr(
        `Invalid complaint: ${cleanNotes}`,
        BLUEPRINT_LIMITS.spamReasonMax
      );
      batch.update(doc(adminDb, "incidents", params.incidentId), {
        status: "spam",
        spamReason: invReason,
        isGibberish: false,
        resolutionReason: invReason,
        updatedAt: serverTimestamp(),
      });
    }

    const publicStatusKey =
      incSnap.exists() && typeof incSnap.data().publicStatusKey === "string"
        ? incSnap.data().publicStatusKey
        : null;
    if (publicStatusKey && publicStatusKey.length === 64) {
      if (params.action === "approve") {
        batch.update(
          doc(adminDb, "publicStatus", publicStatusKey),
          buildPublicStatusSyncUpdate({
            status: "resolved",
            statusNote: "Verified and resolved by campus administration.",
            includeResolvedAt: "set",
          })
        );
      } else if (params.action === "escalate") {
        batch.update(
          doc(adminDb, "publicStatus", publicStatusKey),
          buildPublicStatusSyncUpdate({
            status: "in_progress",
            statusNote: "Escalated for urgent review.",
            includeResolvedAt: "keep",
          })
        );
      } else if (params.action === "request_info") {
        batch.update(
          doc(adminDb, "publicStatus", publicStatusKey),
          buildPublicStatusSyncUpdate({
            status: "in_progress",
            statusNote: "Additional details requested during review.",
            includeResolvedAt: "keep",
          })
        );
      } else if (params.action === "mark_duplicate" || params.action === "mark_invalid") {
        batch.update(
          doc(adminDb, "publicStatus", publicStatusKey),
          buildPublicStatusSyncUpdate({
            status: "spam",
            statusNote: "Closed as duplicate or invalid after review.",
            includeResolvedAt: "keep",
          })
        );
      }
    }

    const actionLabelMap: Record<ReviewDecision, string> = {
      approve: "Verified & Resolved",
      escalate: "Review Escalated",
      request_info: "Information Requested",
      mark_duplicate: "Marked as Duplicate",
      mark_invalid: "Marked as Invalid",
    };

    const complianceMap: Record<ReviewDecision, string> = {
      approve: "Resolved",
      escalate: "Escalated",
      request_info: "Awaiting Info",
      mark_duplicate: "Duplicate",
      mark_invalid: "Invalid",
    };

    batch.set(doc(adminDb, "auditLogs", logId), {
      logId,
      ownerId: params.reviewerUid,
      incidentId: params.incidentId,
      action: actionLabelMap[params.action],
      complianceStatus: complianceMap[params.action],
      status: nextStatus,
      details: clampStr(`${params.reviewerId}: ${cleanNotes}`, BLUEPRINT_LIMITS.actionDetailsMax),
      automated: false,
      policiesChecked: ["Human Oversight"],
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `reviewQueue/${params.incidentId}`);
  }
}
