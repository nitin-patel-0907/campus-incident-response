import { User } from "firebase/auth";
import {
  Timestamp,
  type QueryDocumentSnapshot,
  type DocumentData,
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
import { auth, db, handleFirestoreError, OperationType } from "@/lib/firebase";
import {
  ALLOWED_ROLES,
  AnalyzedIncidentPayload,
  BLUEPRINT_LIMITS,
  MediaAttachmentMetadata,
  ReporterRole,
  clampStr,
  getSuggestedActions,
} from "@/lib/incidentEngine";
import { toLocalDateKey } from "@/lib/utils";

export interface FirestoreIncidentRecord {
  id: string;
  incident_id: string;
  incidentId: string;
  ownerId: string;
  incident_type: string;
  incidentType: string;
  severity: string;
  userSelectedSeverity?: string;
  aiSuggestedSeverity?: string;
  priority: string;
  location: string;
  description: string;
  status: "unresolved" | "resolved" | "in_progress" | "spam";
  anonymous: boolean;
  confidence_score: number | null;
  confidenceScore: number | null;
  humanReviewRequired: boolean;
  reviewReasons: string[];
  reviewExplanation: string;
  immediateActions: string[];
  resolutionReason: string;
  resolutionFeedback?: string;
  resolvedBy?: string;
  resolvedAt?: string;
  spamReason?: string;
  isGibberish?: boolean;
  source?: "gemini" | "heuristic_fallback";
  mediaAttachments: MediaAttachmentMetadata[];
  isSampleData?: boolean;
  created_at: string;
  createdAt: string;
  updatedAt: string;
}

export interface FirestoreReviewItem {
  incident_id: string;
  incidentId: string;
  ownerId: string;
  status: "pending" | "in_review" | "awaiting_info" | "completed" | "escalated";
  priority: "urgent" | "high" | "medium" | "low";
  incidentType: string;
  location: string;
  descriptionSummary: string;
  explanation: string;
  reasons: string[];
  reviewerId?: string;
  reviewerUid?: string;
  decision?: string;
  notes?: string;
  created_at: string;
  updatedAt: string;
}

export interface FirestoreAuditLog {
  logId: string;
  ownerId: string;
  incidentId: string;
  action: string;
  complianceStatus: string;
  status: string;
  details: string;
  automated: boolean;
  policiesChecked: string[];
  createdAt: string;
}

export interface PaginatedIncidentsResult {
  rows: FirestoreIncidentRecord[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
  totalCount: number;
}

function toIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === "string") return value;
  return new Date().toISOString();
}

function mapMediaAttachments(raw: unknown): MediaAttachmentMetadata[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .slice(0, 5)
    .map((item) => ({
      filename: typeof item.filename === "string" ? item.filename : "image",
      source: item.source === "gemini" ? "gemini" : "heuristic_fallback",
      analyzed: Boolean(item.analyzed),
      requiresHumanReview: Boolean(item.requiresHumanReview),
      summary: typeof item.summary === "string" ? item.summary : "",
      objectsDetected: Array.isArray(item.objectsDetected)
        ? item.objectsDetected.filter((x): x is string => typeof x === "string").slice(0, 5)
        : [],
      authenticityScore:
        typeof item.authenticityScore === "number" && Number.isFinite(item.authenticityScore)
          ? item.authenticityScore
          : null,
    }));
}

function mapIncident(id: string, data: Record<string, any>): FirestoreIncidentRecord {
  const createdIso = toIso(data.createdAt);
  const updatedIso = toIso(data.updatedAt);
  const source =
    data.source === "gemini" || data.source === "heuristic_fallback" ? data.source : undefined;
  // Never show fabricated confidence percentages for rule-based fallback
  const confidenceScore =
    source === "gemini" && typeof data.confidenceScore === "number" && Number.isFinite(data.confidenceScore)
      ? Math.round(data.confidenceScore)
      : null;

  return {
    id,
    incident_id: id,
    incidentId: data.incidentId || id,
    ownerId: data.ownerId || "",
    incident_type: data.incidentType || "safety",
    incidentType: data.incidentType || "safety",
    severity: data.severity || "low",
    userSelectedSeverity:
      typeof data.userSelectedSeverity === "string" ? data.userSelectedSeverity : undefined,
    aiSuggestedSeverity:
      typeof data.aiSuggestedSeverity === "string" ? data.aiSuggestedSeverity : undefined,
    priority: data.priority || "low",
    location: data.location || "Campus Grounds",
    description: data.description || "",
    status: data.status || "unresolved",
    anonymous: Boolean(data.anonymous),
    confidence_score: confidenceScore,
    confidenceScore,
    humanReviewRequired: Boolean(data.humanReviewRequired),
    reviewReasons: Array.isArray(data.reviewReasons) ? data.reviewReasons : [],
    reviewExplanation: data.reviewExplanation || "",
    immediateActions: Array.isArray(data.immediateActions) ? data.immediateActions : [],
    resolutionReason: data.resolutionReason || "",
    resolutionFeedback: data.resolutionFeedback,
    resolvedBy: data.resolvedBy,
    resolvedAt: data.resolvedAt ? toIso(data.resolvedAt) : undefined,
    spamReason: data.spamReason,
    isGibberish: data.isGibberish,
    source,
    mediaAttachments: mapMediaAttachments(data.mediaAttachments),
    isSampleData: Boolean(data.isSampleData),
    created_at: createdIso,
    createdAt: createdIso,
    updatedAt: updatedIso,
  };
}

function mapReviewItem(id: string, data: Record<string, any>): FirestoreReviewItem {
  return {
    incident_id: id,
    incidentId: data.incidentId || id,
    ownerId: data.ownerId || "",
    status: data.status || "pending",
    priority: data.priority || "high",
    incidentType: data.incidentType || "safety",
    location: data.location || "Campus Grounds",
    descriptionSummary: data.descriptionSummary || "",
    explanation: data.explanation || "",
    reasons: Array.isArray(data.reasons) ? data.reasons : [],
    reviewerId: data.reviewerId,
    reviewerUid: data.reviewerUid,
    decision: data.decision,
    notes: data.notes,
    created_at: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

function mapAuditLog(id: string, data: Record<string, any>): FirestoreAuditLog {
  return {
    logId: data.logId || id,
    ownerId: data.ownerId || "",
    incidentId: data.incidentId || "",
    action: data.action || "",
    complianceStatus: data.complianceStatus || "Logged",
    status: data.status || "Active",
    details: data.details || "",
    automated: Boolean(data.automated),
    policiesChecked: Array.isArray(data.policiesChecked) ? data.policiesChecked : [],
    createdAt: toIso(data.createdAt),
  };
}

function buildScopedIncidentQueryBase(params: { uid: string; isAdmin: boolean }) {
  return params.isAdmin
    ? query(collection(db, "incidents"))
    : query(collection(db, "incidents"), where("ownerId", "==", params.uid));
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

export async function ensureUserProfile(user: User): Promise<void> {
  const userPath = `users/${user.uid}`;
  const privatePath = `users/${user.uid}/private/info`;
  try {
    const profileSnap = await getDoc(doc(db, "users", user.uid));
    if (profileSnap.exists()) return;

    const batch = writeBatch(db);
    batch.set(doc(db, "users", user.uid), {
      uid: user.uid,
      displayName: clampStr(
        user.displayName || user.email?.split("@")[0] || "Campus Member",
        BLUEPRINT_LIMITS.displayNameMax
      ),
      role: "member",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, "users", user.uid, "private", "info"), {
      uid: user.uid,
      email: clampStr(user.email || "unknown@campus.edu", BLUEPRINT_LIMITS.emailMax),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${userPath} / ${privatePath}`);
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
  try {
    const baseQuery = params.isAdmin
      ? query(collection(db, path), orderBy("createdAt", "desc"))
      : query(collection(db, path), where("ownerId", "==", params.uid));

    const pagedQuery =
      params.isAdmin && params.cursor
        ? query(baseQuery, startAfter(params.cursor), limit(pageSize))
        : query(baseQuery, limit(pageSize));

    const [snap, totalCount] = await Promise.all([
      getDocs(pagedQuery),
      fetchIncidentTotalCount({ uid: params.uid, isAdmin: params.isAdmin }),
    ]);

    const rows = snap.docs.map((d) => mapIncident(d.id, d.data()));
    rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const lastDoc = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    const hasMore = params.isAdmin && snap.docs.length === pageSize;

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
  try {
    const q = params.isAdmin
      ? query(collection(db, path), orderBy("createdAt", "desc"), limit(maxDocs))
      : query(collection(db, path), where("ownerId", "==", params.uid), limit(maxDocs));

    const snap = await getDocs(q);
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
  const q = params.isAdmin
    ? query(collection(db, path), orderBy("createdAt", "desc"), limit(maxDocs))
    : query(collection(db, path), where("ownerId", "==", params.uid), limit(maxDocs));

  return onSnapshot(
    q,
    (snap) => {
      let rows = snap.docs.map((d) => mapIncident(d.id, d.data()));
      rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      const hasMore = snap.docs.length === maxDocs;
      if (params.statusFilter && params.statusFilter !== "all") {
        rows = rows.filter((r) => r.status === params.statusFilter);
      }
      params.onData(rows, hasMore);
    },
    (err) => {
      if (params.onError) {
        params.onError(err);
      } else {
        console.error("Failed to subscribe to incidents:", err);
      }
    }
  );
}

export function subscribeToAllIncidents(
  statusFilter: string,
  callback: (rows: FirestoreIncidentRecord[]) => void,
  onError?: (err: Error) => void,
  limitCount = 50
): Unsubscribe {
  return subscribeToIncidents({
    uid: auth.currentUser?.uid || "",
    isAdmin: true,
    statusFilter,
    limitCount,
    onData: (rows) => callback(rows),
    onError,
  });
}

export function subscribeToReviewQueue(params: {
  uid: string;
  isAdmin: boolean;
  limitCount?: number;
  onData: (rows: FirestoreReviewItem[], hasMore: boolean) => void;
  onError?: (err: Error) => void;
}): Unsubscribe {
  const path = "reviewQueue";
  const maxDocs = Math.max(10, Math.min(params.limitCount ?? 50, 250));
  const q = params.isAdmin
    ? query(collection(db, path), orderBy("createdAt", "desc"), limit(maxDocs))
    : query(collection(db, path), where("ownerId", "==", params.uid), limit(maxDocs));

  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => mapReviewItem(d.id, d.data()));
      rows.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      params.onData(rows, snap.docs.length === maxDocs);
    },
    (err) => {
      if (params.onError) {
        params.onError(err);
      } else {
        console.error("Failed to subscribe to reviewQueue:", err);
      }
    }
  );
}

export async function fetchIncidentReporterPrivate(
  incidentId: string
): Promise<Record<string, any> | null> {
  const path = `incidents/${incidentId}/private/reporter`;
  try {
    const snap = await getDoc(doc(db, "incidents", incidentId, "private", "reporter"));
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

  // Safety rule: high/critical, harassment, or flagged/unanalyzed media MUST create a reviewQueue item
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
        reporterName: clampStr(
          params.reporterName || "Campus Member",
          BLUEPRINT_LIMITS.displayNameMax
        ),
        reporterRole: role,
        updatedAt: serverTimestamp(),
      };
      if (params.universityId?.trim()) {
        privatePayload.universityId = clampStr(
          params.universityId,
          BLUEPRINT_LIMITS.universityIdMax
        );
      }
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
  const logId = `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const cleanFeedback = clampStr(
    params.feedback || "Incident resolved after administrative verification.",
    BLUEPRINT_LIMITS.resolutionFeedbackMax
  );
  try {
    const [incSnap, reviewSnap] = await Promise.all([
      getDoc(doc(db, "incidents", params.incidentId)),
      getDoc(doc(db, "reviewQueue", params.incidentId)),
    ]);
    if (incSnap.exists() && incSnap.data().status === "spam") {
      throw new Error("Cannot resolve a report currently marked as spam. Reopen it first.");
    }

    const batch = writeBatch(db);
    batch.update(doc(db, "incidents", params.incidentId), {
      status: "resolved",
      resolutionFeedback: cleanFeedback,
      resolutionReason: clampStr(cleanFeedback, BLUEPRINT_LIMITS.resolutionReasonMax),
      resolvedBy: clampStr(params.resolvedBy, BLUEPRINT_LIMITS.displayNameMax),
      resolvedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Keep linked reviewQueue entry synchronized in the same atomic batch
    if (reviewSnap.exists() && reviewSnap.data().status !== "completed") {
      batch.update(doc(db, "reviewQueue", params.incidentId), {
        status: "completed",
        reviewerUid: params.uid,
        reviewerId: clampStr(params.resolvedBy, BLUEPRINT_LIMITS.displayNameMax),
        decision: "approve",
        notes: cleanFeedback,
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(db, "auditLogs", logId), {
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
  const uid = auth.currentUser?.uid || "";
  const logId = `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const reason = clampStr(
    `Reopened by ${params.reopenedBy} for further review.`,
    BLUEPRINT_LIMITS.resolutionReasonMax
  );
  try {
    const reviewSnap = await getDoc(doc(db, "reviewQueue", params.incidentId));
    const batch = writeBatch(db);
    batch.update(doc(db, "incidents", params.incidentId), {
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
      batch.update(doc(db, "reviewQueue", params.incidentId), {
        status: "pending",
        reviewerUid: uid,
        reviewerId: clampStr(params.reopenedBy, BLUEPRINT_LIMITS.displayNameMax),
        notes: reason,
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(db, "auditLogs", logId), {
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
  const logId = `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const cleanReason = clampStr(
    params.reason || "Marked as spam by administrator",
    BLUEPRINT_LIMITS.spamReasonMax
  );
  try {
    const reviewSnap = await getDoc(doc(db, "reviewQueue", params.incidentId));
    const batch = writeBatch(db);
    batch.update(doc(db, "incidents", params.incidentId), {
      status: "spam",
      spamReason: cleanReason,
      isGibberish: Boolean(params.isGibberish),
      resolutionReason: cleanReason,
      updatedAt: serverTimestamp(),
    });

    if (reviewSnap.exists() && reviewSnap.data().status !== "completed") {
      batch.update(doc(db, "reviewQueue", params.incidentId), {
        status: "completed",
        reviewerUid: params.uid,
        reviewerId: clampStr(
          auth.currentUser?.displayName || auth.currentUser?.email || "Administrator",
          BLUEPRINT_LIMITS.displayNameMax
        ),
        notes: cleanReason,
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(db, "auditLogs", logId), {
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

export async function fetchReviewQueue(params: {
  uid: string;
  isAdmin: boolean;
  priorityFilter?: string;
  statusFilter?: string;
  limitCount?: number;
}): Promise<{ queue: FirestoreReviewItem[]; summary: Record<string, number> }> {
  const path = "reviewQueue";
  const maxDocs = Math.min(params.limitCount ?? 100, 250);
  try {
    const q = params.isAdmin
      ? query(collection(db, path), orderBy("createdAt", "desc"), limit(maxDocs))
      : query(collection(db, path), where("ownerId", "==", params.uid), limit(maxDocs));

    const snap = await getDocs(q);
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
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, "reviewQueue", params.incidentId), {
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
  const cleanNotes = clampStr(
    params.notes || `Updated with decision: ${params.action.replace("_", " ")}`,
    BLUEPRINT_LIMITS.notesMax
  );
  // "request_info" stays OPEN as "awaiting_info", never "completed"
  const nextStatus =
    params.action === "escalate"
      ? "escalated"
      : params.action === "request_info"
      ? "awaiting_info"
      : "completed";
  const logId = `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

  try {
    if (params.action === "approve") {
      const incSnap = await getDoc(doc(db, "incidents", params.incidentId));
      if (incSnap.exists() && incSnap.data().status === "spam") {
        throw new Error(
          "This report is marked as spam. Reopen it from the Admin Console before approving and resolving."
        );
      }
    }

    const batch = writeBatch(db);
    batch.update(doc(db, "reviewQueue", params.incidentId), {
      status: nextStatus,
      reviewerUid: params.reviewerUid,
      reviewerId: clampStr(params.reviewerId, BLUEPRINT_LIMITS.displayNameMax),
      decision: params.action,
      notes: cleanNotes,
      updatedAt: serverTimestamp(),
    });

    if (params.action === "approve") {
      batch.update(doc(db, "incidents", params.incidentId), {
        status: "resolved",
        resolutionFeedback: cleanNotes,
        resolutionReason: clampStr(cleanNotes, BLUEPRINT_LIMITS.resolutionReasonMax),
        resolvedBy: clampStr(params.reviewerId, BLUEPRINT_LIMITS.displayNameMax),
        resolvedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(db, "auditLogs", logId), {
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

export async function fetchAuditLogs(params: {
  uid: string;
  isAdmin: boolean;
  limitCount?: number;
}): Promise<FirestoreAuditLog[]> {
  const path = "auditLogs";
  const maxDocs = Math.min(params.limitCount ?? 20, 50);
  try {
    const q = params.isAdmin
      ? query(collection(db, path), orderBy("createdAt", "desc"), limit(maxDocs))
      : query(collection(db, path), where("ownerId", "==", params.uid), limit(maxDocs));
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => mapAuditLog(d.id, d.data()));
    rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return rows;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export function buildDashboardAnalyticsFromIncidents(
  incidents: FirestoreIncidentRecord[],
  totalStoredCount: number,
  auditTrail: FirestoreAuditLog[] = []
) {
  const active = incidents.filter((i) => i.status !== "spam");
  const total = active.length;
  const resolved = active.filter((i) => i.status === "resolved").length;
  const inProgress = total - resolved;
  const highSeverity = active.filter(
    (i) => i.severity === "high" || i.severity === "critical"
  ).length;

  // Honest metric: only average confidence over records classified by live Gemini AI
  const geminiScored = active.filter(
    (i) => i.source === "gemini" && typeof i.confidenceScore === "number"
  );
  const avgConfidence: number | null =
    geminiScored.length > 0
      ? Math.round(
          (geminiScored.reduce((sum, i) => sum + (i.confidenceScore || 0), 0) /
            geminiScored.length) *
            10
        ) / 10
      : null;

  const severityMap: Record<string, number> = { low: 0, medium: 0, high: 0, critical: 0 };
  const typeMap: Record<string, number> = {};
  for (const inc of active) {
    severityMap[inc.severity] = (severityMap[inc.severity] || 0) + 1;
    typeMap[inc.incidentType] = (typeMap[inc.incidentType] || 0) + 1;
  }

  // Local calendar date bucketing fixes UTC-vs-local (e.g. IST early morning) shift
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const today = new Date();
  const timeSeries = Array.from({ length: 7 }, (_, idx) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (6 - idx));
    const dayKey = toLocalDateKey(d);
    const matching = active.filter((i) => toLocalDateKey(i.createdAt) === dayKey);
    return {
      name: days[d.getDay()],
      date: dayKey,
      incidents: matching.length,
      resolved: matching.filter((i) => i.status === "resolved").length,
    };
  });

  const resolvedPct = total > 0 ? Math.round((resolved / total) * 100) : null;

  // Real average resolution time from createdAt -> resolvedAt
  const resolvedDurationsMin = active
    .filter((i) => i.status === "resolved" && i.resolvedAt)
    .map((i) => (new Date(i.resolvedAt!).getTime() - new Date(i.createdAt).getTime()) / 60000)
    .filter((min) => Number.isFinite(min) && min >= 0);
  const avgResolutionMinutes: number | null =
    resolvedDurationsMin.length > 0
      ? Math.round(
          (resolvedDurationsMin.reduce((sum, m) => sum + m, 0) / resolvedDurationsMin.length) * 10
        ) / 10
      : null;

  return {
    stats: {
      total_incidents: total,
      total_stored_count: totalStoredCount,
      resolved,
      in_progress: inProgress,
      high_severity: highSeverity,
      avg_confidence_score: avgConfidence,
      gemini_scored_count: geminiScored.length,
      avg_resolution_time_minutes: avgResolutionMinutes,
    },
    distributions: {
      status: { resolved, unresolved: inProgress },
      severity: severityMap,
      types: typeMap,
    },
    time_series: timeSeries,
    recent_incidents: incidents.slice(0, 10),
    trends: {
      total_change:
        totalStoredCount > total
          ? `${total} shown of ${totalStoredCount} stored`
          : `${total} stored record${total === 1 ? "" : "s"}`,
      resolved_change: resolvedPct !== null ? `${resolvedPct}% resolved` : "No reports yet",
      confidence_change:
        geminiScored.length > 0
          ? `Based on ${geminiScored.length} AI-reviewed report${geminiScored.length === 1 ? "" : "s"}`
          : "Not enough data",
    },
    safeguards: [
      {
        title: "Separate Private Contact Record",
        description:
          "When reporters share a name or contact info, it is stored in a separate private record readable only by the reporter and the verified administrator.",
        status: "Active",
      },
      {
        title: "Mandatory Review for Urgent Reports",
        description:
          "High-severity, critical, and harassment reports automatically require a linked item in the review queue before saving.",
        status: "Active",
      },
      {
        title: "Append-Only Event Log",
        description:
          "Submission, review, resolution, reopen, and spam moderation actions are logged in a record that clients cannot edit or delete.",
        status: "Active",
      },
    ],
    audit_trail: auditTrail,
  };
}

export async function fetchDashboardAnalyticsFromFirestore(params: {
  uid: string;
  isAdmin: boolean;
}) {
  const [incidents, totalCount, auditTrail] = await Promise.all([
    fetchIncidents({ uid: params.uid, isAdmin: params.isAdmin, limitCount: 250 }),
    fetchIncidentTotalCount({ uid: params.uid, isAdmin: params.isAdmin }),
    fetchAuditLogs({ uid: params.uid, isAdmin: params.isAdmin, limitCount: 15 }),
  ]);

  return buildDashboardAnalyticsFromIncidents(incidents, Math.max(totalCount, incidents.length), auditTrail);
}

export async function fetchInsightsFromFirestore(params: {
  uid: string;
  isAdmin: boolean;
}) {
  const [incidents, totalStoredCount] = await Promise.all([
    fetchIncidents({ uid: params.uid, isAdmin: params.isAdmin, limitCount: 250 }),
    fetchIncidentTotalCount({ uid: params.uid, isAdmin: params.isAdmin }),
  ]);

  const nonSpam = incidents.filter((i) => i.status !== "spam");
  const spamCount = incidents.filter((i) => i.status === "spam").length;
  const unresolvedCount = nonSpam.filter((i) => i.status !== "resolved").length;
  const resolvedCount = nonSpam.filter((i) => i.status === "resolved").length;
  const humanReviewedCount = nonSpam.filter((i) => i.humanReviewRequired).length;
  const anonymousCount = nonSpam.filter((i) => i.anonymous).length;
  const geminiClassifiedCount = nonSpam.filter((i) => i.source === "gemini").length;
  const heuristicCount = nonSpam.filter((i) => i.source === "heuristic_fallback").length;

  const resolvedDurationsMin = nonSpam
    .filter((i) => i.status === "resolved" && i.resolvedAt)
    .map((i) => (new Date(i.resolvedAt!).getTime() - new Date(i.createdAt).getTime()) / 60000)
    .filter((min) => Number.isFinite(min) && min >= 0);

  const avgResolutionMinutes: number | null =
    resolvedDurationsMin.length > 0
      ? Math.round(
          (resolvedDurationsMin.reduce((sum, m) => sum + m, 0) / resolvedDurationsMin.length) * 10
        ) / 10
      : null;

  const geminiScored = nonSpam.filter(
    (i) => i.source === "gemini" && typeof i.confidenceScore === "number"
  );
  const avgGeminiConfidence: number | null =
    geminiScored.length > 0
      ? Math.round(
          (geminiScored.reduce((sum, i) => sum + (i.confidenceScore || 0), 0) /
            geminiScored.length) *
            10
        ) / 10
      : null;

  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const dayCounts: Record<string, number> = {
    Mon: 0,
    Tue: 0,
    Wed: 0,
    Thu: 0,
    Fri: 0,
    Sat: 0,
    Sun: 0,
  };
  const locationHotspots: Record<string, number> = {};
  const typeCounts: Record<string, number> = {};

  for (const inc of nonSpam) {
    const dayKey = dayNames[new Date(inc.createdAt).getDay()] || "Mon";
    dayCounts[dayKey] = (dayCounts[dayKey] || 0) + 1;
    locationHotspots[inc.location] = (locationHotspots[inc.location] || 0) + 1;
    typeCounts[inc.incidentType] = (typeCounts[inc.incidentType] || 0) + 1;
  }

  return {
    counts: {
      total_stored: Math.max(totalStoredCount, incidents.length),
      analyzed_sample: nonSpam.length,
      resolved: resolvedCount,
      unresolved: unresolvedCount,
      spam_moderated: spamCount,
      human_review_routed: humanReviewedCount,
      anonymous_count: anonymousCount,
      gemini_classified: geminiClassifiedCount,
      heuristic_classified: heuristicCount,
    },
    metrics: {
      resolution_rate_pct:
        nonSpam.length > 0 ? Math.round((resolvedCount / nonSpam.length) * 1000) / 10 : null,
      human_review_rate_pct:
        nonSpam.length > 0 ? Math.round((humanReviewedCount / nonSpam.length) * 1000) / 10 : null,
      anonymous_reporting_rate_pct:
        nonSpam.length > 0 ? Math.round((anonymousCount / nonSpam.length) * 1000) / 10 : null,
      avg_resolution_time_minutes: avgResolutionMinutes,
      resolved_with_timestamps_count: resolvedDurationsMin.length,
      avg_gemini_confidence_pct: avgGeminiConfidence,
      gemini_scored_count: geminiScored.length,
    },
    trends: {
      day_of_week: dayCounts,
      location_hotspots: locationHotspots,
      types: typeCounts,
      period:
        totalStoredCount > incidents.length
          ? `Latest ${incidents.length} of ${totalStoredCount} stored records`
          : `All ${nonSpam.length} non-spam stored record${nonSpam.length === 1 ? "" : "s"}`,
    },
    safeguards: [
      {
        label: "Separate Private Contact Record",
        description:
          "Optional reporter contact info is stored in /incidents/{id}/private, separate from the incident summary.",
      },
      {
        label: "Mandatory Admin Review for Urgent Reports",
        description:
          "High-severity, critical, and harassment reports cannot be saved unless a linked review queue record is created in the same request.",
      },
      {
        label: "Admin-Only Resolution & Moderation",
        description:
          "New reports always save as unresolved. Only a verified administrator with the admin custom claim can resolve, reopen, or mark a report as spam.",
      },
      {
        label: "Append-Only Activity Log",
        description:
          "Key report actions are written to an activity log that clients cannot edit or delete.",
      },
    ],
  };
}

/**
 * Admin-only, idempotent sample loader.
 * All sample records start as "unresolved" (matching firestore.rules) and are labeled isSampleData: true.
 */
export async function seedSampleIncidentsToFirestore(
  uid: string
): Promise<{ created: number; skipped: number }> {
  const samples = [
    {
      incidentId: "SEED-THEFT-001",
      incidentType: "theft" as const,
      severity: "medium" as const,
      priority: "medium" as const,
      location: "Main Campus Library",
      description: "[Sample Data] Unattended laptop bag reported missing from 3rd floor quiet study room.",
      humanReviewRequired: true,
      reviewReasons: ["Sample record: property loss verification"],
    },
    {
      incidentId: "SEED-MED-002",
      incidentType: "medical" as const,
      severity: "high" as const,
      priority: "high" as const,
      location: "Science & Engineering Complex",
      description: "[Sample Data] Student slipped on wet stairwell near Room 204 and needed first aid.",
      humanReviewRequired: true,
      reviewReasons: ["Elevated severity level: HIGH"],
    },
    {
      incidentId: "SEED-SAFETY-003",
      incidentType: "maintenance" as const,
      severity: "low" as const,
      priority: "low" as const,
      location: "North Parking Deck",
      description: "[Sample Data] Two overhead lights flickering near stairwell exit B during evening hours.",
      humanReviewRequired: false,
      reviewReasons: [],
    },
    {
      incidentId: "SEED-HARASS-004",
      incidentType: "harassment" as const,
      severity: "high" as const,
      priority: "high" as const,
      location: "Residence Hall A",
      description: "[Sample Data] Repeated verbal harassment reported near the main north entry lobby.",
      humanReviewRequired: true,
      reviewReasons: [
        "Sensitive harassment report requires administrator review",
        "Elevated severity level: HIGH",
      ],
    },
  ];

  try {
    const existingSnaps = await Promise.all(
      samples.map((s) => getDoc(doc(db, "incidents", s.incidentId)))
    );

    const batch = writeBatch(db);
    let created = 0;
    let skipped = 0;

    samples.forEach((s, idx) => {
      if (existingSnaps[idx].exists()) {
        skipped += 1;
        return;
      }

      created += 1;
      batch.set(doc(db, "incidents", s.incidentId), {
        incidentId: s.incidentId,
        ownerId: uid,
        incidentType: s.incidentType,
        severity: s.severity,
        priority: s.priority,
        location: s.location,
        description: s.description,
        status: "unresolved",
        anonymous: false,
        humanReviewRequired: s.humanReviewRequired,
        reviewReasons: s.reviewReasons,
        reviewExplanation: s.humanReviewRequired
          ? `Sample incident ${s.incidentId} queued for administrator review.`
          : "",
        immediateActions: getSuggestedActions(s.incidentType, s.location, s.severity),
        resolutionReason: "Sample data — awaiting administrator review",
        source: "heuristic_fallback",
        isSampleData: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (s.humanReviewRequired) {
        batch.set(doc(db, "reviewQueue", s.incidentId), {
          incidentId: s.incidentId,
          ownerId: uid,
          status: "pending",
          priority: s.severity === "high" ? "high" : "medium",
          incidentType: s.incidentType,
          location: s.location,
          descriptionSummary: s.description,
          explanation: `Sample incident ${s.incidentId} flagged for administrator review.`,
          reasons: s.reviewReasons,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });

    if (created > 0) {
      const logId = `LOG-SEED-${Date.now()}`;
      batch.set(doc(db, "auditLogs", logId), {
        logId,
        ownerId: uid,
        incidentId: "SEED-THEFT-001",
        action: "Sample Records Loaded",
        complianceStatus: "Sample Data",
        status: "unresolved",
        details: `Loaded ${created} sample record${created === 1 ? "" : "s"} (${skipped} already present).`,
        automated: false,
        policiesChecked: ["Admin Sample Seeding"],
        createdAt: serverTimestamp(),
      });
      await batch.commit();
    }

    return { created, skipped };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, "incidents");
  }
}
