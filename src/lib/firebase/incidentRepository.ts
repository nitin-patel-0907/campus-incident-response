import {
  type DocumentData,
  type QueryDocumentSnapshot,
  type Unsubscribe,
  collection,
  deleteField,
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
  db,
  getAdminAuth,
  getAdminDb,
  getFirestoreForRole,
  handleFirestoreError,
} from "@/lib/firebase/client";
import {
  isMissingIndexError,
  mapIncident,
  type FirestoreIncidentRecord,
  type PaginatedIncidentsResult,
} from "@/lib/firebase/types";
import {
  ALLOWED_ROLES,
  BLUEPRINT_LIMITS,
  clampStr,
  type AnalyzedIncidentPayload,
  type ReporterRole,
} from "@/lib/validation/incidentEngine";

function buildScopedIncidentQueryBase(params: { uid: string; isAdmin: boolean }) {
  const activeDb = getFirestoreForRole(params.isAdmin);
  return params.isAdmin
    ? query(collection(activeDb, "incidents"))
    : query(collection(activeDb, "incidents"), where("ownerId", "==", params.uid));
}

export async function fetchIncidentTotalCount(params: {
  uid: string;
  isAdmin: boolean;
}): Promise<number> {
  try {
    const snap = await getCountFromServer(buildScopedIncidentQueryBase(params));
    return snap.data().count;
  } catch {
    return 0;
  }
}

export async function fetchIncidentsPage(params: {
  uid: string;
  isAdmin: boolean;
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}): Promise<PaginatedIncidentsResult> {
  const path = "incidents";
  const pageSize = Math.max(10, Math.min(params.pageSize ?? 25, 100));
  const activeDb = getFirestoreForRole(params.isAdmin);
  try {
    const orderedBase = params.isAdmin
      ? query(collection(activeDb, path), orderBy("createdAt", "desc"))
      : query(
          collection(activeDb, path),
          where("ownerId", "==", params.uid),
          orderBy("createdAt", "desc")
        );

    const pagedQuery = params.cursor
      ? query(orderedBase, startAfter(params.cursor), limit(pageSize))
      : query(orderedBase, limit(pageSize));

    let snap;
    try {
      snap = await getDocs(pagedQuery);
    } catch (indexErr) {
      if (!params.isAdmin && isMissingIndexError(indexErr)) {
        console.warn(
          "Deploy firebase/firestore.indexes.json to enable server-side ordering for user incident queries."
        );
        snap = await getDocs(
          query(collection(activeDb, path), where("ownerId", "==", params.uid), limit(pageSize))
        );
      } else {
        throw indexErr;
      }
    }

    const totalCount = await fetchIncidentTotalCount({ uid: params.uid, isAdmin: params.isAdmin });
    const rows = snap.docs.map((d) => mapIncident(d.id, d.data()));
    rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const lastDoc = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    const hasMore = snap.docs.length === pageSize;

    return {
      rows,
      lastDoc,
      hasMore,
      totalCount: Math.max(totalCount, rows.length),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchIncidents(params: {
  uid: string;
  isAdmin: boolean;
  statusFilter?: string;
  severityFilter?: string;
  limitCount?: number;
}): Promise<FirestoreIncidentRecord[]> {
  const path = "incidents";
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
          "Deploy firebase/firestore.indexes.json to enable server-side ordering for user incident queries."
        );
        snap = await getDocs(
          query(collection(activeDb, path), where("ownerId", "==", params.uid), limit(maxDocs))
        );
      } else {
        throw indexErr;
      }
    }

    let rows = snap.docs.map((d) => mapIncident(d.id, d.data()));
    rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    if (params.statusFilter && params.statusFilter !== "all") {
      rows = rows.filter((r) => r.status === params.statusFilter);
    }
    if (params.severityFilter && params.severityFilter !== "all") {
      rows = rows.filter((r) => r.severity === params.severityFilter);
    }
    return rows;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export function subscribeToIncidents(params: {
  uid: string;
  isAdmin: boolean;
  statusFilter?: string;
  limitCount?: number;
  onData: (rows: FirestoreIncidentRecord[], hasMore: boolean) => void;
  onError?: (err: Error) => void;
}): Unsubscribe {
  const path = "incidents";
  const maxDocs = Math.max(10, Math.min(params.limitCount ?? 50, 250));
  const activeDb = getFirestoreForRole(params.isAdmin);
  let fallbackUnsub: Unsubscribe | null = null;
  let disposed = false;

  const emitSnapshot = (docs: QueryDocumentSnapshot<DocumentData>[]) => {
    let rows = docs.map((d) => mapIncident(d.id, d.data()));
    rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const hasMore = docs.length === maxDocs;
    if (params.statusFilter && params.statusFilter !== "all") {
      rows = rows.filter((r) => r.status === params.statusFilter);
    }
    params.onData(rows, hasMore);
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
          "Deploy firebase/firestore.indexes.json to enable server-side ordering for user incident subscriptions."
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
        console.error("Failed to subscribe to incidents:", err instanceof Error ? err.name : "error");
      }
    }
  );

  return () => {
    disposed = true;
    primaryUnsub();
    if (fallbackUnsub) fallbackUnsub();
  };
}

export async function fetchIncidentReporterPrivate(
  incidentId: string,
  options?: { isAdmin?: boolean }
): Promise<Record<string, any> | null> {
  const path = `incidents/${incidentId}/private/reporter`;
  const activeDb = getFirestoreForRole(Boolean(options?.isAdmin));
  try {
    const snap = await getDoc(doc(activeDb, "incidents", incidentId, "private", "reporter"));
    return snap.exists() ? snap.data() : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function submitIncidentToFirestore(params: {
  uid: string;
  analyzed: AnalyzedIncidentPayload;
  reporterName?: string;
  universityId?: string;
  reporterRole?: string;
  contact?: string;
  isSampleData?: boolean;
}): Promise<void> {
  const { uid, analyzed } = params;

  if (!analyzed.anonymous) {
    const cleanName = clampStr(params.reporterName, BLUEPRINT_LIMITS.displayNameMax);
    const cleanUniId = clampStr(params.universityId, BLUEPRINT_LIMITS.universityIdMax);
    if (cleanName.length < 2) {
      throw new Error("Full name is required for identified reports.");
    }
    if (cleanUniId.length < BLUEPRINT_LIMITS.universityIdMin) {
      throw new Error("University ID or Roll Number is required for identified reports.");
    }
  }

  const incidentRef = doc(db, "incidents", analyzed.incidentId);
  const logId = `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const auditRef = doc(db, "auditLogs", logId);

  const sanitizedMedia = (analyzed.mediaAttachments || []).slice(0, 5).map((img) => {
    const entry: Record<string, unknown> = {
      filename: clampStr(img.filename, 120) || "image",
      source: img.source === "gemini" ? "gemini" : "heuristic_fallback",
      analyzed: Boolean(img.analyzed),
      requiresHumanReview: Boolean(img.requiresHumanReview),
      summary: clampStr(img.summary, BLUEPRINT_LIMITS.listItemMax),
      objectsDetected: (img.objectsDetected || [])
        .slice(0, 5)
        .map((obj) => clampStr(obj, 80)),
    };
    if (
      img.analyzed &&
      typeof img.authenticityScore === "number" &&
      Number.isFinite(img.authenticityScore)
    ) {
      entry.authenticityScore = Math.max(0, Math.min(100, Math.round(img.authenticityScore)));
    }
    return entry;
  });

  const mustReview =
    analyzed.humanReviewRequired ||
    analyzed.severity === "high" ||
    analyzed.severity === "critical" ||
    analyzed.incidentType === "harassment" ||
    sanitizedMedia.some((m) => m.requiresHumanReview || !m.analyzed);

  try {
    const batch = writeBatch(db);

    const incidentDoc: Record<string, unknown> = {
      incidentId: analyzed.incidentId,
      ownerId: uid,
      incidentType: analyzed.incidentType,
      severity: analyzed.severity,
      priority: analyzed.priority,
      location: clampStr(analyzed.location, BLUEPRINT_LIMITS.locationMax),
      description: clampStr(analyzed.description, BLUEPRINT_LIMITS.descriptionMax),
      status: "unresolved",
      anonymous: analyzed.anonymous,
      humanReviewRequired: mustReview,
      reviewReasons: analyzed.reviewReasons.slice(0, BLUEPRINT_LIMITS.reviewReasonsMax),
      reviewExplanation: clampStr(analyzed.reviewExplanation, BLUEPRINT_LIMITS.explanationMax),
      immediateActions: analyzed.immediateActions.slice(0, BLUEPRINT_LIMITS.immediateActionsMax),
      resolutionReason: clampStr(
        analyzed.resolutionReason || "Submitted — awaiting administrator review",
        BLUEPRINT_LIMITS.resolutionReasonMax
      ),
      aiSuggestedSeverity: analyzed.aiSuggestedSeverity,
      source: analyzed.source,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    if (analyzed.userSelectedSeverity) {
      incidentDoc.userSelectedSeverity = analyzed.userSelectedSeverity;
    }
    if (analyzed.source === "gemini" && typeof analyzed.confidenceScore === "number") {
      incidentDoc.confidenceScore = Math.min(100, Math.max(0, Math.round(analyzed.confidenceScore)));
    }
    if (sanitizedMedia.length > 0) {
      incidentDoc.mediaAttachments = sanitizedMedia;
    }
    if (params.isSampleData) {
      incidentDoc.isSampleData = true;
    }

    batch.set(incidentRef, incidentDoc);

    if (!analyzed.anonymous) {
      const role: ReporterRole = ALLOWED_ROLES.includes(params.reporterRole as ReporterRole)
        ? (params.reporterRole as ReporterRole)
        : "student";
      const privatePayload: Record<string, unknown> = {
        incidentId: analyzed.incidentId,
        ownerId: uid,
        reporterName: clampStr(params.reporterName, BLUEPRINT_LIMITS.displayNameMax),
        universityId: clampStr(params.universityId, BLUEPRINT_LIMITS.universityIdMax),
        reporterRole: role,
        updatedAt: serverTimestamp(),
      };
      if (params.contact?.trim()) {
        privatePayload.contact = clampStr(params.contact, BLUEPRINT_LIMITS.contactMax);
      }
      batch.set(
        doc(db, "incidents", analyzed.incidentId, "private", "reporter"),
        privatePayload
      );
    }

    if (mustReview) {
      const queuePriority =
        analyzed.severity === "critical"
          ? "urgent"
          : analyzed.severity === "high"
          ? "high"
          : analyzed.severity === "medium"
          ? "medium"
          : "low";
      const reasons =
        analyzed.reviewReasons.length > 0
          ? analyzed.reviewReasons.slice(0, BLUEPRINT_LIMITS.reviewReasonsMax)
          : ["Administrative review required"];
      batch.set(doc(db, "reviewQueue", analyzed.incidentId), {
        incidentId: analyzed.incidentId,
        ownerId: uid,
        status: "pending",
        priority: queuePriority,
        incidentType: analyzed.incidentType,
        location: clampStr(analyzed.location, BLUEPRINT_LIMITS.locationMax),
        descriptionSummary: clampStr(analyzed.description, BLUEPRINT_LIMITS.descriptionSummaryMax),
        explanation: clampStr(
          analyzed.reviewExplanation || "Flagged for administrator review.",
          BLUEPRINT_LIMITS.explanationMax
        ),
        reasons,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(auditRef, {
      logId,
      ownerId: uid,
      incidentId: analyzed.incidentId,
      action: "Incident Processed",
      complianceStatus: "Logged",
      status: "unresolved",
      details: clampStr(
        `${analyzed.incidentType.toUpperCase()} report saved at ${analyzed.location}`,
        BLUEPRINT_LIMITS.actionDetailsMax
      ),
      automated: true,
      policiesChecked: ["Separate Private Contact Record", "Human Review Screening"],
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `incidents/${analyzed.incidentId}`);
  }
}

export async function resolveIncidentInFirestore(params: {
  incidentId: string;
  uid: string;
  resolvedBy: string;
  feedback: string;
}): Promise<void> {
  const adminDb = getAdminDb();
  const logId = `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const cleanFeedback = clampStr(
    params.feedback || "Incident resolved after administrative verification.",
    BLUEPRINT_LIMITS.resolutionFeedbackMax
  );
  try {
    const [incSnap, reviewSnap] = await Promise.all([
      getDoc(doc(adminDb, "incidents", params.incidentId)),
      getDoc(doc(adminDb, "reviewQueue", params.incidentId)),
    ]);
    if (incSnap.exists() && incSnap.data().status === "spam") {
      throw new Error("Cannot resolve a report currently marked as spam. Reopen it first.");
    }

    const batch = writeBatch(adminDb);
    batch.update(doc(adminDb, "incidents", params.incidentId), {
      status: "resolved",
      resolutionFeedback: cleanFeedback,
      resolutionReason: clampStr(cleanFeedback, BLUEPRINT_LIMITS.resolutionReasonMax),
      resolvedBy: clampStr(params.resolvedBy, BLUEPRINT_LIMITS.displayNameMax),
      resolvedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (reviewSnap.exists() && reviewSnap.data().status !== "completed") {
      batch.update(doc(adminDb, "reviewQueue", params.incidentId), {
        status: "completed",
        reviewerUid: params.uid,
        reviewerId: clampStr(params.resolvedBy, BLUEPRINT_LIMITS.displayNameMax),
        decision: "approve",
        notes: cleanFeedback,
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(adminDb, "auditLogs", logId), {
      logId,
      ownerId: params.uid,
      incidentId: params.incidentId,
      action: "Incident Resolved",
      complianceStatus: "Resolved",
      status: "resolved",
      details: clampStr(
        `Resolved by ${params.resolvedBy}: ${cleanFeedback}`,
        BLUEPRINT_LIMITS.actionDetailsMax
      ),
      automated: false,
      policiesChecked: ["Administrative Sign-off"],
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `incidents/${params.incidentId}`);
  }
}

export async function reopenIncidentInFirestore(params: {
  incidentId: string;
  reopenedBy: string;
}): Promise<void> {
  const adminDb = getAdminDb();
  const uid = getAdminAuth().currentUser?.uid || "";
  const logId = `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const reason = clampStr(
    `Reopened by ${params.reopenedBy} for further review.`,
    BLUEPRINT_LIMITS.resolutionReasonMax
  );
  try {
    const reviewSnap = await getDoc(doc(adminDb, "reviewQueue", params.incidentId));
    const batch = writeBatch(adminDb);
    batch.update(doc(adminDb, "incidents", params.incidentId), {
      status: "unresolved",
      resolvedBy: deleteField(),
      resolvedAt: deleteField(),
      spamReason: deleteField(),
      isGibberish: deleteField(),
      resolutionFeedback: "",
      resolutionReason: reason,
      updatedAt: serverTimestamp(),
    });

    if (reviewSnap.exists() && reviewSnap.data().status !== "pending") {
      batch.update(doc(adminDb, "reviewQueue", params.incidentId), {
        status: "pending",
        reviewerUid: uid,
        reviewerId: clampStr(params.reopenedBy, BLUEPRINT_LIMITS.displayNameMax),
        notes: reason,
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(adminDb, "auditLogs", logId), {
      logId,
      ownerId: uid,
      incidentId: params.incidentId,
      action: "Reopened",
      complianceStatus: "Reopened",
      status: "unresolved",
      details: clampStr(reason, BLUEPRINT_LIMITS.actionDetailsMax),
      automated: false,
      policiesChecked: ["Administrative Sign-off"],
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `incidents/${params.incidentId}`);
  }
}

export async function markIncidentSpamInFirestore(params: {
  incidentId: string;
  uid: string;
  reason: string;
  isGibberish?: boolean;
}): Promise<void> {
  const adminDb = getAdminDb();
  const adminUser = getAdminAuth().currentUser;
  const logId = `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const cleanReason = clampStr(
    params.reason || "Marked as spam by administrator",
    BLUEPRINT_LIMITS.spamReasonMax
  );
  try {
    const reviewSnap = await getDoc(doc(adminDb, "reviewQueue", params.incidentId));
    const batch = writeBatch(adminDb);
    batch.update(doc(adminDb, "incidents", params.incidentId), {
      status: "spam",
      spamReason: cleanReason,
      isGibberish: Boolean(params.isGibberish),
      resolutionReason: cleanReason,
      updatedAt: serverTimestamp(),
    });

    if (reviewSnap.exists() && reviewSnap.data().status !== "completed") {
      batch.update(doc(adminDb, "reviewQueue", params.incidentId), {
        status: "completed",
        reviewerUid: params.uid,
        reviewerId: clampStr(
          adminUser?.displayName || adminUser?.email || "Administrator",
          BLUEPRINT_LIMITS.displayNameMax
        ),
        notes: cleanReason,
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(adminDb, "auditLogs", logId), {
      logId,
      ownerId: params.uid,
      incidentId: params.incidentId,
      action: "Marked as Spam",
      complianceStatus: "Moderated",
      status: "spam",
      details: clampStr(`Flagged as spam: ${cleanReason}`, BLUEPRINT_LIMITS.actionDetailsMax),
      automated: false,
      policiesChecked: ["Manual Moderation"],
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `incidents/${params.incidentId}`);
  }
}
