import {
  type DocumentData,
  type QueryDocumentSnapshot,
  type Unsubscribe,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from "firebase/firestore";
import {
  OperationType,
  getAdminDb,
  getFirestoreForRole,
  handleFirestoreError,
} from "@/lib/firebase/client";
import {
  isMissingIndexError,
  mapReviewItem,
  type FirestoreReviewItem,
} from "@/lib/firebase/types";
import { BLUEPRINT_LIMITS, clampStr } from "@/lib/validation/incidentEngine";

export function subscribeToReviewQueue(params: {
  uid: string;
  isAdmin: boolean;
  limitCount?: number;
  onData: (rows: FirestoreReviewItem[], hasMore: boolean) => void;
  onError?: (err: Error) => void;
}): Unsubscribe {
  const path = "reviewQueue";
  const maxDocs = Math.max(10, Math.min(params.limitCount ?? 50, 250));
  const activeDb = getFirestoreForRole(params.isAdmin);
  let fallbackUnsub: Unsubscribe | null = null;
  let disposed = false;

  const emitSnapshot = (docs: QueryDocumentSnapshot<DocumentData>[]) => {
    const rows = docs.map((d) => mapReviewItem(d.id, d.data()));
    rows.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    params.onData(rows, docs.length === maxDocs);
  };

  const q = params.isAdmin
    ? query(collection(activeDb, path), orderBy("createdAt", "desc"), limit(maxDocs))
    : query(
        collection(activeDb, path),
        where("ownerId", "==", params.uid),
        orderBy("createdAt", "desc"),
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
  const maxDocs = Math.min(params.limitCount ?? 100, 250);
  const activeDb = getFirestoreForRole(params.isAdmin);
  try {
    const q = params.isAdmin
      ? query(collection(activeDb, path), orderBy("createdAt", "desc"), limit(maxDocs))
      : query(
          collection(activeDb, path),
          where("ownerId", "==", params.uid),
          orderBy("createdAt", "desc"),
          limit(maxDocs)
        );

    let snap;
    try {
      snap = await getDocs(q);
    } catch (indexErr) {
      if (!params.isAdmin && isMissingIndexError(indexErr)) {
        console.warn(
          "Deploy firebase/firestore.indexes.json to enable server-side ordering for reviewQueue queries."
        );
        snap = await getDocs(
          query(collection(activeDb, path), where("ownerId", "==", params.uid), limit(maxDocs))
        );
      } else {
        throw indexErr;
      }
    }

    let rows = snap.docs.map((d) => mapReviewItem(d.id, d.data()));
    rows.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    const summary = {
      total: rows.length,
      urgent: rows.filter((item) => item.priority === "urgent").length,
      high: rows.filter((item) => item.priority === "high").length,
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
  try {
    const batch = writeBatch(adminDb);
    batch.update(doc(adminDb, "reviewQueue", params.incidentId), {
      status: "in_review",
      reviewerUid: params.reviewerUid,
      reviewerId: clampStr(params.reviewerId, BLUEPRINT_LIMITS.displayNameMax),
      updatedAt: serverTimestamp(),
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
  action: "approve" | "escalate" | "request_info";
  notes: string;
}): Promise<void> {
  const adminDb = getAdminDb();
  const cleanNotes = clampStr(
    params.notes || `Updated with decision: ${params.action.replace("_", " ")}`,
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
    if (params.action === "approve") {
      const incSnap = await getDoc(doc(adminDb, "incidents", params.incidentId));
      if (incSnap.exists() && incSnap.data().status === "spam") {
        throw new Error(
          "This report is marked as spam. Reopen it from the Admin Console before approving and resolving."
        );
      }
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
    }

    batch.set(doc(adminDb, "auditLogs", logId), {
      logId,
      ownerId: params.reviewerUid,
      incidentId: params.incidentId,
      action:
        params.action === "approve"
          ? "Review Approved"
          : params.action === "escalate"
          ? "Review Escalated"
          : "Information Requested",
      complianceStatus:
        params.action === "escalate"
          ? "Escalated"
          : params.action === "request_info"
          ? "Pending Info"
          : "Resolved",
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
