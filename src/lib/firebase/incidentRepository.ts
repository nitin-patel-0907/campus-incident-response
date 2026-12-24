import {
  Timestamp,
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
  runTransaction,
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
  MAX_COMPLAINT_SEQUENCE,
  formatComplaintId,
  getIstYear,
} from "@/lib/utils/complaintId";
import {
  computePublicStatusKey,
  generateTrackingCode,
} from "@/lib/utils/publicTracking";
import { buildPublicStatusSyncUpdate } from "@/lib/firebase/adminMaintenance";
import {
  ALLOWED_ROLES,
  BLUEPRINT_LIMITS,
  clampStr,
  isAlwaysReviewCategory,
  type AnalyzedIncidentPayload,
  type ReporterRole,
} from "@/lib/validation/incidentEngine";

const OPEN_REVIEW_STATUSES = ["pending", "in_review", "awaiting_info", "escalated"] as const;

function buildScopedIncidentQueryBase(params: { uid: string; isAdmin: boolean }) {
  const activeDb = getFirestoreForRole(params.isAdmin);
  return params.isAdmin
    ? query(collection(activeDb, "incidents"))
    : query(collection(activeDb, "incidents"), where("ownerId", "==", params.uid));
}

export function computeKpiCountsFromTotalsAndSamples(params: {
  rawTotals: {
    total: number;
    pending: number;
    highCritical: number;
    underHumanReview: number;
    resolved: number;
    spam: number;
  };
  sampleBreakdown: {
    total: number;
    pending: number;
    highCritical: number;
    openReview: number;
    resolved: number;
    spam: number;
  };
  includeSampleData: boolean;
}): AdminKpiCounts {
  const { rawTotals, sampleBreakdown, includeSampleData } = params;
  if (includeSampleData) {
    return {
      totalComplaints: rawTotals.total,
      pendingComplaints: rawTotals.pending,
      highCriticalComplaints: rawTotals.highCritical,
      underHumanReview: rawTotals.underHumanReview,
      resolvedComplaints: rawTotals.resolved,
      spamComplaints: rawTotals.spam,
      sampleComplaintsCount: sampleBreakdown.total,
      includeSampleData: true,
    };
  }
  return {
    totalComplaints: Math.max(0, rawTotals.total - sampleBreakdown.total),
    pendingComplaints: Math.max(0, rawTotals.pending - sampleBreakdown.pending),
    highCriticalComplaints: Math.max(0, rawTotals.highCritical - sampleBreakdown.highCritical),
    underHumanReview: Math.max(0, rawTotals.underHumanReview - sampleBreakdown.openReview),
    resolvedComplaints: Math.max(0, rawTotals.resolved - sampleBreakdown.resolved),
    spamComplaints: Math.max(0, rawTotals.spam - sampleBreakdown.spam),
    sampleComplaintsCount: sampleBreakdown.total,
    includeSampleData: false,
  };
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

export async function fetchAdminCollectionCounts(): Promise<{
  incidents: number;
  reviewQueue: number;
  auditLogs: number;
  sampleIncidents: number;
}> {
  const activeDb = getAdminDb();
  try {
    const [incSnap, revSnap, auditSnap, sampleSnap] = await Promise.all([
      getCountFromServer(collection(activeDb, "incidents")),
      getCountFromServer(collection(activeDb, "reviewQueue")),
      getCountFromServer(collection(activeDb, "auditLogs")),
      getCountFromServer(query(collection(activeDb, "incidents"), where("isSampleData", "==", true))),
    ]);
    return {
      incidents: incSnap.data().count,
      reviewQueue: revSnap.data().count,
      auditLogs: auditSnap.data().count,
      sampleIncidents: sampleSnap.data().count,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "incidents");
  }
}

/**
 * Runs exact Firestore aggregation counts for Administrator Panel and Dashboard KPIs.
 * Because Firestore `where("isSampleData", "!=", true)` omits documents without the field,
 * we subtract exact `isSampleData == true` counts when includeSampleData is false.
 * Propagates errors instead of swallowing them as zeroes.
 */
export async function fetchAdminKpiCounts(options?: {
  includeSampleData?: boolean;
}): Promise<AdminKpiCounts> {
  const includeSampleData = Boolean(options?.includeSampleData);
  const activeDb = getAdminDb();
  const incCol = collection(activeDb, "incidents");
  const revCol = collection(activeDb, "reviewQueue");
  try {
    const [totalSnap, pendingSnap, highCritSnap, reviewSnap, resolvedSnap, spamSnap, sampleDocsSnap] =
      await Promise.all([
        getCountFromServer(query(incCol)),
        getCountFromServer(query(incCol, where("status", "in", ["unresolved", "in_progress"]))),
        getCountFromServer(query(incCol, where("severity", "in", ["high", "critical"]))),
        getCountFromServer(
          query(revCol, where("status", "in", [...OPEN_REVIEW_STATUSES]))
        ),
        getCountFromServer(query(incCol, where("status", "==", "resolved"))),
        getCountFromServer(query(incCol, where("status", "==", "spam"))),
        getDocs(query(incCol, where("isSampleData", "==", true))),
      ]);

    const sampleDocs = sampleDocsSnap.docs.map((d) => mapIncident(d.id, d.data()));
    let sampleOpenReview = 0;

    if (!includeSampleData && sampleDocs.length > 0) {
      const reviewChecks = await Promise.all(
        sampleDocs.map((item) => getDoc(doc(activeDb, "reviewQueue", item.id)))
      );
      sampleOpenReview = reviewChecks.filter((snap) => {
        if (!snap.exists()) return false;
        const st = String(snap.data().status || "");
        return (OPEN_REVIEW_STATUSES as readonly string[]).includes(st);
      }).length;
    }

    return computeKpiCountsFromTotalsAndSamples({
      rawTotals: {
        total: totalSnap.data().count,
        pending: pendingSnap.data().count,
        highCritical: highCritSnap.data().count,
        underHumanReview: reviewSnap.data().count,
        resolved: resolvedSnap.data().count,
        spam: spamSnap.data().count,
      },
      sampleBreakdown: {
        total: sampleDocs.length,
        pending: sampleDocs.filter((d) => d.status === "unresolved" || d.status === "in_progress").length,
        highCritical: sampleDocs.filter((d) => d.severity === "high" || d.severity === "critical").length,
        openReview: sampleOpenReview,
        resolved: sampleDocs.filter((d) => d.status === "resolved").length,
        spam: sampleDocs.filter((d) => d.status === "spam").length,
      },
      includeSampleData,
    });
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

function buildIstRangeConstraints(filters?: IncidentQueryFilters): {
  constraints: QueryConstraint[];
  applied: string[];
  hasDateBounds: boolean;
} {
  const constraints: QueryConstraint[] = [];
  const applied: string[] = [];
  let hasDateBounds = false;

  if (filters?.dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(filters.dateFrom)) {
    const start = new Date(`${filters.dateFrom}T00:00:00+05:30`);
    if (!Number.isNaN(start.getTime())) {
      constraints.push(where("createdAt", ">=", Timestamp.fromDate(start)));
      applied.push(`dateFrom:${filters.dateFrom}`);
      hasDateBounds = true;
    }
  }
  if (filters?.dateTo && /^\d{4}-\d{2}-\d{2}$/.test(filters.dateTo)) {
    const end = new Date(`${filters.dateTo}T23:59:59.999+05:30`);
    if (!Number.isNaN(end.getTime())) {
      constraints.push(where("createdAt", "<=", Timestamp.fromDate(end)));
      applied.push(`dateTo:${filters.dateTo}`);
      hasDateBounds = true;
    }
  }

  return { constraints, applied, hasDateBounds };
}

/**
 * Fetches all matching complaints across Firestore pages using cursor pagination.
 * Applies IST date-range bounds and equality filters directly in Firestore queries.
 * By default there is NO 5,000-record ceiling; pass `maxRecords` only if an explicit cap is desired.
 */
export async function fetchAllMatchingIncidents(params: {
  uid: string;
  isAdmin: boolean;
  filters?: IncidentQueryFilters;
  maxRecords?: number | null;
  batchSize?: number;
}): Promise<FullIncidentsFetchResult> {
  const path = "incidents";
  const activeDb = getFirestoreForRole(params.isAdmin);
  const maxRecords =
    typeof params.maxRecords === "number" && Number.isFinite(params.maxRecords) && params.maxRecords > 0
      ? Math.round(params.maxRecords)
      : null;
  const batchSize = Math.max(50, Math.min(params.batchSize ?? 250, 500));
  const filters = params.filters;
  const istRange = buildIstRangeConstraints(filters);

  const buildServerConstraints = (mode: "full" | "single" | "date_only"): {
    constraints: QueryConstraint[];
    applied: string[];
    dateFiltered: boolean;
  } => {
    const constraints: QueryConstraint[] = [];
    const applied: string[] = [];

    if (!params.isAdmin) {
      constraints.push(where("ownerId", "==", params.uid));
      applied.push("ownerId");
    } else if (mode === "full") {
      if (filters?.status && filters.status !== "all") {
        constraints.push(where("status", "==", filters.status));
        applied.push(`status:${filters.status}`);
      }
      if (filters?.severity && filters.severity !== "all") {
        constraints.push(where("severity", "==", filters.severity));
        applied.push(`severity:${filters.severity}`);
      }
      if (filters?.incidentType && filters.incidentType !== "all") {
        constraints.push(where("incidentType", "==", filters.incidentType));
        applied.push(`category:${filters.incidentType}`);
      }
      if (filters?.location && filters.location !== "all") {
        constraints.push(where("location", "==", filters.location));
        applied.push(`location:${filters.location}`);
      }
    } else if (mode === "single") {
      if (filters?.status && filters.status !== "all") {
        constraints.push(where("status", "==", filters.status));
        applied.push(`status:${filters.status}`);
      } else if (filters?.severity && filters.severity !== "all") {
        constraints.push(where("severity", "==", filters.severity));
        applied.push(`severity:${filters.severity}`);
      } else if (filters?.incidentType && filters.incidentType !== "all") {
        constraints.push(where("incidentType", "==", filters.incidentType));
        applied.push(`category:${filters.incidentType}`);
      } else if (filters?.location && filters.location !== "all") {
        constraints.push(where("location", "==", filters.location));
        applied.push(`location:${filters.location}`);
      }
    }

    if (istRange.hasDateBounds) {
      constraints.push(...istRange.constraints);
      applied.push(...istRange.applied);
    }

    constraints.push(orderBy("createdAt", "desc"));
    return { constraints, applied, dateFiltered: istRange.hasDateBounds };
  };

  const scan = async (mode: "full" | "single" | "date_only") => {
    const collected: FirestoreIncidentRecord[] = [];
    let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
    let hasMore = true;
    let truncated = false;
    const { constraints, applied, dateFiltered } = buildServerConstraints(mode);

    while (hasMore) {
      const stepLimit =
        maxRecords !== null ? Math.min(batchSize, maxRecords - collected.length) : batchSize;
      if (maxRecords !== null && stepLimit <= 0) {
        truncated = true;
        break;
      }
      const q = cursor
        ? query(collection(activeDb, path), ...constraints, startAfter(cursor), limit(stepLimit))
        : query(collection(activeDb, path), ...constraints, limit(stepLimit));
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
      } else if (maxRecords !== null && collected.length >= maxRecords) {
        truncated = true;
        break;
      }
    }
    return { collected, truncated, applied, dateFiltered };
  };

  try {
    let indexFallbackUsed = false;
    let rawRows: FirestoreIncidentRecord[] = [];
    let truncated = false;
    let appliedConstraints: string[] = [];
    let serverDateFiltered = false;

    const tryModes: Array<"full" | "single" | "date_only"> = params.isAdmin
      ? ["full", "single", "date_only"]
      : ["date_only"];

    let succeeded = false;
    let lastIndexError: unknown = null;

    for (let i = 0; i < tryModes.length; i++) {
      const mode = tryModes[i];
      try {
        const result = await scan(mode);
        rawRows = result.collected;
        truncated = result.truncated;
        appliedConstraints = result.applied;
        serverDateFiltered = result.dateFiltered;
        if (i > 0) indexFallbackUsed = true;
        succeeded = true;
        break;
      } catch (indexErr) {
        if (isMissingIndexError(indexErr)) {
          lastIndexError = indexErr;
          continue;
        }
        throw indexErr;
      }
    }

    if (!succeeded) {
      indexFallbackUsed = true;
      if (!params.isAdmin && isMissingIndexError(lastIndexError)) {
        const ownerRows: FirestoreIncidentRecord[] = [];
        let ownerCursor: QueryDocumentSnapshot<DocumentData> | null = null;
        while (true) {
          const stepLimit =
            maxRecords !== null ? Math.min(batchSize, maxRecords - ownerRows.length) : batchSize;
          if (maxRecords !== null && stepLimit <= 0) {
            truncated = true;
            break;
          }
          const q = ownerCursor
            ? query(
                collection(activeDb, path),
                where("ownerId", "==", params.uid),
                startAfter(ownerCursor),
                limit(stepLimit)
              )
            : query(collection(activeDb, path), where("ownerId", "==", params.uid), limit(stepLimit));
          const snap = await getDocs(q);
          if (snap.empty) break;
          for (const d of snap.docs) {
            ownerRows.push(mapIncident(d.id, d.data()));
          }
          ownerCursor = snap.docs[snap.docs.length - 1];
          if (snap.docs.length < stepLimit) break;
          if (maxRecords !== null && ownerRows.length >= maxRecords) {
            truncated = true;
            break;
          }
        }
        rawRows = ownerRows;
        appliedConstraints = ["ownerId"];
        serverDateFiltered = false;
      } else {
        throw lastIndexError;
      }
    }

    const [totalDatabaseCount, sampleCountSnap] = await Promise.all([
      fetchIncidentTotalCount({ uid: params.uid, isAdmin: params.isAdmin }),
      params.isAdmin
        ? getCountFromServer(query(collection(activeDb, path), where("isSampleData", "==", true)))
        : Promise.resolve(null),
    ]);

    const sampleDatabaseCount = sampleCountSnap ? sampleCountSnap.data().count : 0;

    rawRows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const { filtered, sampleExcludedCount } = applyClientIncidentFilters(rawRows, filters);

    return {
      rows: filtered,
      totalDatabaseCount: Math.max(totalDatabaseCount, rawRows.length),
      sampleDatabaseCount,
      sampleExcludedCount,
      truncated,
      indexFallbackUsed,
      serverDateFiltered,
      serverConstraintsApplied: appliedConstraints,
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

export interface SubmittedIncidentResult {
  incidentId: string;
  trackingCode: string;
  publicStatusKey: string;
}

export async function submitIncidentToFirestore(params: {
  uid: string;
  analyzed: AnalyzedIncidentPayload;
  reporterName?: string;
  universityId?: string;
  reporterRole?: string;
  contact?: string;
  isSampleData?: boolean;
}): Promise<SubmittedIncidentResult> {
  const { uid, analyzed } = params;

  if (!analyzed.anonymous) {
    const cleanName = clampStr(params.reporterName, BLUEPRINT_LIMITS.displayNameMax);
    const cleanUniId = clampStr(params.universityId, BLUEPRINT_LIMITS.universityIdMax);
    if (cleanName.length < 2) {
      throw new Error("Full name is required for identified complaints.");
    }
    if (cleanUniId.length < BLUEPRINT_LIMITS.universityIdMin) {
      throw new Error("Roll Number / University ID is required for identified complaints.");
    }
  }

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
    isAlwaysReviewCategory(analyzed.incidentType) ||
    sanitizedMedia.some((m) => m.requiresHumanReview || !m.analyzed);

  const trackingCode = generateTrackingCode();
  const year = getIstYear();
  const counterRef = doc(db, "counters", year);
  const logId = `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const auditRef = doc(db, "auditLogs", logId);

  try {
    const result = await runTransaction(db, async (tx) => {
      const counterSnap = await tx.get(counterRef);
      const rawLast = counterSnap.exists() ? counterSnap.data().last : 0;
      const currentLast = typeof rawLast === "number" ? rawLast : NaN;
      if (!Number.isInteger(currentLast) || currentLast < 0 || currentLast >= MAX_COMPLAINT_SEQUENCE) {
        throw new Error("Unable to allocate the next complaint ID. Please try again.");
      }

      const nextLast = currentLast + 1;
      const incidentId = formatComplaintId(year, nextLast);
      const publicStatusKey = await computePublicStatusKey(incidentId, trackingCode);
      const incidentRef = doc(db, "incidents", incidentId);
      const publicStatusRef = doc(db, "publicStatus", publicStatusKey);

      const incidentDoc: Record<string, unknown> = {
        incidentId,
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
        publicStatusKey,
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

      tx.set(counterRef, {
        last: nextLast,
        lastIncidentId: incidentId,
      });

      tx.set(incidentRef, incidentDoc);

      tx.set(publicStatusRef, {
        statusKey: publicStatusKey,
        incidentId,
        ownerId: uid,
        status: "unresolved",
        incidentType: analyzed.incidentType,
        severity: analyzed.severity,
        location: clampStr(analyzed.location, BLUEPRINT_LIMITS.locationMax),
        statusNote: mustReview
          ? "Complaint received and queued for review."
          : "Complaint received and awaiting review.",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (!analyzed.anonymous) {
        const role: ReporterRole = ALLOWED_ROLES.includes(params.reporterRole as ReporterRole)
          ? (params.reporterRole as ReporterRole)
          : "student";
        const privatePayload: Record<string, unknown> = {
          incidentId,
          ownerId: uid,
          reporterName: clampStr(params.reporterName, BLUEPRINT_LIMITS.displayNameMax),
          universityId: clampStr(params.universityId, BLUEPRINT_LIMITS.universityIdMax),
          reporterRole: role,
          updatedAt: serverTimestamp(),
        };
        if (params.contact?.trim()) {
          privatePayload.contact = clampStr(params.contact, BLUEPRINT_LIMITS.contactMax);
        }
        tx.set(doc(db, "incidents", incidentId, "private", "reporter"), privatePayload);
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
        tx.set(doc(db, "reviewQueue", incidentId), {
          incidentId,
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

      tx.set(auditRef, {
        logId,
        ownerId: uid,
        incidentId,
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

      return { incidentId, trackingCode, publicStatusKey };
    });

    return result;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `counters/${year}`);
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

    if (typeof incData.publicStatusKey === "string" && incData.publicStatusKey.length === 64) {
      batch.update(
        doc(adminDb, "publicStatus", incData.publicStatusKey),
        buildPublicStatusSyncUpdate({
          status: "in_progress",
          statusNote: "Escalated for urgent review by campus administration.",
          includeResolvedAt: "keep",
        })
      );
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

    if (
      incSnap.exists() &&
      typeof incSnap.data().publicStatusKey === "string" &&
      incSnap.data().publicStatusKey.length === 64
    ) {
      batch.update(
        doc(adminDb, "publicStatus", incSnap.data().publicStatusKey),
        buildPublicStatusSyncUpdate({
          status: "resolved",
          statusNote: "Resolved after administrative review.",
          includeResolvedAt: "set",
        })
      );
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
    const [incSnap, reviewSnap] = await Promise.all([
      getDoc(doc(adminDb, "incidents", params.incidentId)),
      getDoc(doc(adminDb, "reviewQueue", params.incidentId)),
    ]);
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

    if (
      incSnap.exists() &&
      typeof incSnap.data().publicStatusKey === "string" &&
      incSnap.data().publicStatusKey.length === 64
    ) {
      batch.update(
        doc(adminDb, "publicStatus", incSnap.data().publicStatusKey),
        buildPublicStatusSyncUpdate({
          status: "unresolved",
          statusNote: "Reopened for further review.",
          includeResolvedAt: "clear",
        })
      );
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
    const [incSnap, reviewSnap] = await Promise.all([
      getDoc(doc(adminDb, "incidents", params.incidentId)),
      getDoc(doc(adminDb, "reviewQueue", params.incidentId)),
    ]);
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

    if (
      incSnap.exists() &&
      typeof incSnap.data().publicStatusKey === "string" &&
      incSnap.data().publicStatusKey.length === 64
    ) {
      batch.update(
        doc(adminDb, "publicStatus", incSnap.data().publicStatusKey),
        buildPublicStatusSyncUpdate({
          status: "spam",
          statusNote: "Closed as invalid or spam after review.",
          includeResolvedAt: "keep",
        })
      );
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
