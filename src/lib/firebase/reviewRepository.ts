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
  type ReviewDecision,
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
  const maxDocs = Math.max(10, Math.min(params.limitCount ?? 100, 500));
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
  const maxDocs = Math.min(params.limitCount ?? 200, 500);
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
