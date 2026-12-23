import {
  type DocumentData,
  type QueryConstraint,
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
  type AdminKpiCounts,
  type FirestoreIncidentRecord,
  type FullIncidentsFetchResult,
  type IncidentQueryFilters,
  type PaginatedIncidentsResult,
} from "@/lib/firebase/types";
import { toIstDateKey } from "@/lib/utils/cn";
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

/**
 * Returns exact Firestore document count. Throws on failure so callers never display errors as 0.
 */
export async function fetchIncidentTotalCount(params: {
  uid: string;
  isAdmin: boolean;
}): Promise<number> {
  try {
    const snap = await getCountFromServer(buildScopedIncidentQueryBase(params));
    return snap.data().count;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "incidents");
  }
}

/**
 * Runs exact Firestore aggregation counts for Admin Panel KPI cards.
 * Propagates errors instead of swallowing them as zeroes.
 */
export async function fetchAdminKpiCounts(): Promise<AdminKpiCounts> {
  const activeDb = getAdminDb();
  const incCol = collection(activeDb, "incidents");
  const revCol = collection(activeDb, "reviewQueue");
  try {
    const [totalSnap, pendingSnap, highCritSnap, reviewSnap, resolvedSnap, spamSnap] =
      await Promise.all([
        getCountFromServer(query(incCol)),
        getCountFromServer(query(incCol, where("status", "in", ["unresolved", "in_progress"]))),
        getCountFromServer(query(incCol, where("severity", "in", ["high", "critical"]))),
        getCountFromServer(
          query(revCol, where("status", "in", ["pending", "in_review", "awaiting_info", "escalated"]))
        ),
        getCountFromServer(query(incCol, where("status", "==", "resolved"))),
        getCountFromServer(query(incCol, where("status", "==", "spam"))),
      ]);

    return {
      totalComplaints: totalSnap.data().count,
      pendingComplaints: pendingSnap.data().count,
      highCriticalComplaints: highCritSnap.data().count,
      underHumanReview: reviewSnap.data().count,
      resolvedComplaints: resolvedSnap.data().count,
      spamComplaints: spamSnap.data().count,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "incidents");
  }
}

export async function fetchIncidentById(
  incidentId: string,
  options?: { isAdmin?: boolean }
): Promise<FirestoreIncidentRecord | null> {
  const path = `incidents/${incidentId}`;
  const activeDb = getFirestoreForRole(Boolean(options?.isAdmin));
  try {
    const snap = await getDoc(doc(activeDb, "incidents", incidentId));
    return snap.exists() ? mapIncident(snap.id, snap.data()) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export function applyClientIncidentFilters(
  rows: FirestoreIncidentRecord[],
  filters?: IncidentQueryFilters
): { filtered: FirestoreIncidentRecord[]; sampleExcludedCount: number } {
  const includeSample = Boolean(filters?.includeSampleData);
  let sampleExcludedCount = 0;
  const searchLower = (filters?.search || "").trim().toLowerCase();

  const filtered = rows.filter((row) => {
    if (!includeSample && row.isSampleData) {
      sampleExcludedCount += 1;
      return false;
    }
    if (filters?.status && filters.status !== "all" && row.status !== filters.status) {
      return false;
    }
    if (
      filters?.incidentType &&
      filters.incidentType !== "all" &&
      row.incidentType !== filters.incidentType
    ) {
      return false;
    }
    if (filters?.severity && filters.severity !== "all" && row.severity !== filters.severity) {
      return false;
    }
    if (filters?.location && filters.location !== "all" && row.location !== filters.location) {
      return false;
    }
    if (filters?.reporterType && filters.reporterType !== "all") {
      if (filters.reporterType === "anonymous" && !row.anonymous) return false;
      if (filters.reporterType === "identified" && row.anonymous) return false;
    }
    if (filters?.source && filters.source !== "all" && row.source !== filters.source) {
      return false;
    }
    if (filters?.dateFrom || filters?.dateTo) {
      const istDay = toIstDateKey(row.createdAt);
      if (filters.dateFrom && istDay && istDay < filters.dateFrom) return false;
      if (filters.dateTo && istDay && istDay > filters.dateTo) return false;
    }
    if (searchLower) {
      const haystack = [
        row.id,
        row.incidentType,
        row.severity,
        row.priority,
        row.location,
        row.status,
        row.description,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(searchLower)) return false;
    }
    return true;
  });

  return { filtered, sampleExcludedCount };
}

/**
 * Fetches all matching complaints across Firestore pages (no 250-record cap).
 * Used for complete Insights analytics and full-database CSV export.
 * Explicitly reports truncation if `maxRecords` ceiling is reached.
 */
export async function fetchAllMatchingIncidents(params: {
  uid: string;
  isAdmin: boolean;
  filters?: IncidentQueryFilters;
  maxRecords?: number;
  batchSize?: number;
}): Promise<FullIncidentsFetchResult> {
  const path = "incidents";
  const activeDb = getFirestoreForRole(params.isAdmin);
  const maxRecords = Math.max(100, Math.min(params.maxRecords ?? 5000, 10000));
  const batchSize = Math.max(50, Math.min(params.batchSize ?? 200, 500));
  const filters = params.filters;

  const buildServerConstraints = (useFilterConstraints: boolean): QueryConstraint[] => {
    const constraints: QueryConstraint[] = [];
    if (!params.isAdmin) {
      constraints.push(where("ownerId", "==", params.uid));
    } else if (useFilterConstraints) {
      // Apply at most one equality filter server-side to minimize composite index requirements.
      if (filters?.status && filters.status !== "all") {
        constraints.push(where("status", "==", filters.status));
      } else if (filters?.severity && filters.severity !== "all") {
        constraints.push(where("severity", "==", filters.severity));
      } else if (filters?.incidentType && filters.incidentType !== "all") {
        constraints.push(where("incidentType", "==", filters.incidentType));
      } else if (filters?.location && filters.location !== "all") {
        constraints.push(where("location", "==", filters.location));
      }
    }
    constraints.push(orderBy("createdAt", "desc"));
    return constraints;
  };

  const scan = async (useFilterConstraints: boolean) => {
    const collected: FirestoreIncidentRecord[] = [];
    let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
    let hasMore = true;
    let truncated = false;
    const baseConstraints = buildServerConstraints(useFilterConstraints);

    while (hasMore) {
      const remaining = maxRecords - collected.length;
      if (remaining <= 0) {
        truncated = true;
        break;
      }
      const stepLimit = Math.min(batchSize, remaining);
      const q = cursor
        ? query(collection(activeDb, path), ...baseConstraints, startAfter(cursor), limit(stepLimit))
        : query(collection(activeDb, path), ...baseConstraints, limit(stepLimit));
      const snap = await getDocs(q);
      if (snap.empty) {
        hasMore = false;
        break;
      }
      for (const docSnap of snap.docs) {
        collected.push(mapIncident(docSnap.id, docSnap.data()));
      }
      cursor = snap.docs[snap.docs.length - 1];
      if (snap.docs.length < stepLimit) {
        hasMore = false;
      } else if (collected.length >= maxRecords) {
        truncated = true;
        break;
      }
    }
    return { collected, truncated };
  };

  try {
    let indexFallbackUsed = false;
    let rawRows: FirestoreIncidentRecord[] = [];
    let truncated = false;

    try {
      const result = await scan(true);
      rawRows = result.collected;
      truncated = result.truncated;
    } catch (indexErr) {
      if (isMissingIndexError(indexErr)) {
        indexFallbackUsed = true;
        if (params.isAdmin) {
          console.warn(
            "Composite index missing for filtered admin query; falling back to ordered scan with client refinement. Deploy firebase/firestore.indexes.json for faster DB-side filtering."
          );
          const result = await scan(false);
          rawRows = result.collected;
          truncated = result.truncated;
        } else {
          const snap = await getDocs(
            query(collection(activeDb, path), where("ownerId", "==", params.uid), limit(maxRecords))
          );
          rawRows = snap.docs.map((d) => mapIncident(d.id, d.data()));
          truncated = snap.docs.length === maxRecords;
        }
      } else {
        throw indexErr;
      }
    }

    const totalDatabaseCount = await fetchIncidentTotalCount({
      uid: params.uid,
      isAdmin: params.isAdmin,
    });

    rawRows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const { filtered, sampleExcludedCount } = applyClientIncidentFilters(rawRows, filters);

    return {
      rows: filtered,
      totalDatabaseCount: Math.max(totalDatabaseCount, rawRows.length),
      sampleExcludedCount,
      truncated,
      indexFallbackUsed,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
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
    let indexFallbackUsed = false;
    try {
      snap = await getDocs(pagedQuery);
    } catch (indexErr) {
      if (!params.isAdmin && isMissingIndexError(indexErr)) {
        indexFallbackUsed = true;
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
      indexFallbackUsed,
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
  const maxDocs = Math.min(params.limitCount ?? 100, 500);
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
      throw new Error("Roll Number / University ID is required for identified reports.");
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
        `${analyzed.incidentType.toUpperCase()} complaint saved at ${analyzed.location}`,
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

export async function escalateIncidentInFirestore(params: {
  incidentId: string;
  uid: string;
  escalatedBy: string;
  notes: string;
}): Promise<void> {
  const adminDb = getAdminDb();
  const logId = `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const cleanNotes = clampStr(
    params.notes || "Escalated by administrator for urgent human verification.",
    BLUEPRINT_LIMITS.notesMax
  );

  try {
    const [incSnap, reviewSnap] = await Promise.all([
      getDoc(doc(adminDb, "incidents", params.incidentId)),
      getDoc(doc(adminDb, "reviewQueue", params.incidentId)),
    ]);
    if (!incSnap.exists()) {
      throw new Error("Complaint record could not be found.");
    }
    const incData = incSnap.data();
    if (incData.status === "spam") {
      throw new Error("Cannot escalate a complaint marked as spam. Reopen it first.");
    }

    const batch = writeBatch(adminDb);
    const existingReasons: string[] = Array.isArray(incData.reviewReasons)
      ? incData.reviewReasons
      : [];
    const nextReasons = Array.from(
      new Set([...existingReasons, "Escalated by administrator for review"])
    ).slice(0, BLUEPRINT_LIMITS.reviewReasonsMax);

    batch.update(doc(adminDb, "incidents", params.incidentId), {
      status: "in_progress",
      humanReviewRequired: true,
      reviewReasons: nextReasons,
      reviewExplanation: clampStr(cleanNotes, BLUEPRINT_LIMITS.explanationMax),
      updatedAt: serverTimestamp(),
    });

    if (reviewSnap.exists()) {
      batch.update(doc(adminDb, "reviewQueue", params.incidentId), {
        status: "escalated",
        reviewerUid: params.uid,
        reviewerId: clampStr(params.escalatedBy, BLUEPRINT_LIMITS.displayNameMax),
        decision: "escalate",
        notes: cleanNotes,
        updatedAt: serverTimestamp(),
      });
    } else {
      const queuePriority =
        incData.severity === "critical"
          ? "urgent"
          : incData.severity === "high"
          ? "high"
          : incData.severity === "medium"
          ? "medium"
          : "low";
      batch.set(doc(adminDb, "reviewQueue", params.incidentId), {
        incidentId: params.incidentId,
        ownerId: incData.ownerId,
        status: "escalated",
        priority: queuePriority,
        incidentType: clampStr(incData.incidentType || "safety", 40),
        location: clampStr(incData.location || "Campus Grounds", BLUEPRINT_LIMITS.locationMax),
        descriptionSummary: clampStr(
          incData.description || "Escalated complaint",
          BLUEPRINT_LIMITS.descriptionSummaryMax
        ),
        explanation: clampStr(cleanNotes, BLUEPRINT_LIMITS.explanationMax),
        reasons: nextReasons,
        reviewerUid: params.uid,
        reviewerId: clampStr(params.escalatedBy, BLUEPRINT_LIMITS.displayNameMax),
        decision: "escalate",
        notes: cleanNotes,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(adminDb, "auditLogs", logId), {
      logId,
      ownerId: params.uid,
      incidentId: params.incidentId,
      action: "Complaint Escalated",
      complianceStatus: "Escalated",
      status: "in_progress",
      details: clampStr(
        `Escalated by ${params.escalatedBy}: ${cleanNotes}`,
        BLUEPRINT_LIMITS.actionDetailsMax
      ),
      automated: false,
      policiesChecked: ["Human Oversight", "Escalation Protocol"],
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `incidents/${params.incidentId}`);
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
    params.feedback || "Complaint resolved after administrative verification.",
    BLUEPRINT_LIMITS.resolutionFeedbackMax
  );
  try {
    const [incSnap, reviewSnap] = await Promise.all([
      getDoc(doc(adminDb, "incidents", params.incidentId)),
      getDoc(doc(adminDb, "reviewQueue", params.incidentId)),
    ]);
    if (incSnap.exists() && incSnap.data().status === "spam") {
      throw new Error("Cannot resolve a complaint currently marked as spam. Reopen it first.");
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
      action: "Complaint Resolved",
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
      action: "Complaint Reopened",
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
        decision: "mark_invalid",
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
