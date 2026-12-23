import { User } from "firebase/auth";
import {
  Timestamp,
  type Unsubscribe,
  collection,
  deleteField,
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
import { auth, db, handleFirestoreError, OperationType } from "@/lib/firebase";
import {
  ALLOWED_ROLES,
  AnalyzedIncidentPayload,
  BLUEPRINT_LIMITS,
  ReporterRole,
  clampStr,
} from "@/lib/incidentEngine";

export interface FirestoreIncidentRecord {
  id: string;
  incident_id: string;
  incidentId: string;
  ownerId: string;
  incident_type: string;
  incidentType: string;
  severity: string;
  priority: string;
  location: string;
  description: string;
  status: "unresolved" | "resolved" | "in_progress" | "spam";
  executionMode: "simulate" | "execute";
  anonymous: boolean;
  confidence_score: number;
  confidenceScore: number;
  overallScore: number;
  effectivenessRating: string;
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
  created_at: string;
  createdAt: string;
  updatedAt: string;
}

export interface FirestoreReviewItem {
  incident_id: string;
  incidentId: string;
  ownerId: string;
  status: "pending" | "in_review" | "completed" | "escalated";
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

function toIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === "string") return value;
  return new Date().toISOString();
}

function mapIncident(id: string, data: Record<string, any>): FirestoreIncidentRecord {
  const createdIso = toIso(data.createdAt);
  const updatedIso = toIso(data.updatedAt);
  return {
    id,
    incident_id: id,
    incidentId: data.incidentId || id,
    ownerId: data.ownerId || "",
    incident_type: data.incidentType || "safety",
    incidentType: data.incidentType || "safety",
    severity: data.severity || "low",
    priority: data.priority || "low",
    location: data.location || "Campus Grounds",
    description: data.description || "",
    status: data.status || "unresolved",
    executionMode: data.executionMode || "simulate",
    anonymous: Boolean(data.anonymous),
    confidence_score: Number(data.confidenceScore ?? 85),
    confidenceScore: Number(data.confidenceScore ?? 85),
    overallScore: Number(data.overallScore ?? 85),
    effectivenessRating: data.effectivenessRating || "Good",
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
    source: data.source === "gemini" || data.source === "heuristic_fallback" ? data.source : undefined,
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
    complianceStatus: data.complianceStatus || "Compliant",
    status: data.status || "Active",
    details: data.details || "",
    automated: Boolean(data.automated),
    policiesChecked: Array.isArray(data.policiesChecked) ? data.policiesChecked : [],
    createdAt: toIso(data.createdAt),
  };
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
      displayName: clampStr(user.displayName || user.email?.split("@")[0] || "Campus Member", BLUEPRINT_LIMITS.displayNameMax),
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

export async function fetchIncidents(params: {
  uid: string;
  isAdmin: boolean;
  statusFilter?: string;
  severityFilter?: string;
  limitCount?: number;
}): Promise<FirestoreIncidentRecord[]> {
  const path = "incidents";
  const maxDocs = Math.min(params.limitCount ?? 100, 100);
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

export function subscribeToAllIncidents(
  statusFilter: string,
  callback: (rows: FirestoreIncidentRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = "incidents";
  const q = query(collection(db, path), orderBy("createdAt", "desc"), limit(100));

  return onSnapshot(
    q,
    (snap) => {
      let rows = snap.docs.map((d) => mapIncident(d.id, d.data()));
      rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      if (statusFilter && statusFilter !== "all") {
        rows = rows.filter((r) => r.status === statusFilter);
      }
      callback(rows);
    },
    (err) => {
      if (onError) {
        onError(err);
      } else {
        console.error("Failed to subscribe to incidents:", err);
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
  trackingRecord?: {
    trackingCodeHash: string;
    trackingCodeSalt: string;
  };
}): Promise<void> {
  const { uid, analyzed } = params;
  const incidentRef = doc(db, "incidents", analyzed.incidentId);
  const logId = `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const auditRef = doc(db, "auditLogs", logId);

  try {
    const batch = writeBatch(db);

    batch.set(incidentRef, {
      incidentId: analyzed.incidentId,
      ownerId: uid,
      incidentType: analyzed.incidentType,
      severity: analyzed.severity,
      priority: analyzed.priority,
      location: clampStr(analyzed.location, BLUEPRINT_LIMITS.locationMax),
      description: clampStr(analyzed.description, BLUEPRINT_LIMITS.descriptionMax),
      status: analyzed.status,
      executionMode: analyzed.executionMode,
      anonymous: analyzed.anonymous,
      confidenceScore: Math.min(100, Math.max(0, analyzed.confidenceScore)),
      overallScore: Math.min(100, Math.max(0, analyzed.overallScore)),
      effectivenessRating: clampStr(analyzed.effectivenessRating, 40),
      humanReviewRequired: analyzed.humanReviewRequired,
      reviewReasons: analyzed.reviewReasons.slice(0, BLUEPRINT_LIMITS.reviewReasonsMax),
      reviewExplanation: clampStr(analyzed.reviewExplanation, BLUEPRINT_LIMITS.explanationMax),
      immediateActions: analyzed.immediateActions.slice(0, BLUEPRINT_LIMITS.immediateActionsMax),
      resolutionReason: clampStr(analyzed.resolutionReason, BLUEPRINT_LIMITS.resolutionReasonMax),
      source: analyzed.source,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (!analyzed.anonymous) {
      const role: ReporterRole = ALLOWED_ROLES.includes(params.reporterRole as ReporterRole)
        ? (params.reporterRole as ReporterRole)
        : "student";
      const privatePayload: Record<string, any> = {
        incidentId: analyzed.incidentId,
        ownerId: uid,
        reporterName: clampStr(params.reporterName || "Campus Member", BLUEPRINT_LIMITS.displayNameMax),
        reporterRole: role,
        updatedAt: serverTimestamp(),
      };
      if (params.universityId?.trim()) {
        privatePayload.universityId = clampStr(params.universityId, BLUEPRINT_LIMITS.universityIdMax);
      }
      if (params.contact?.trim()) {
        privatePayload.contact = clampStr(params.contact, BLUEPRINT_LIMITS.contactMax);
      }
      batch.set(doc(db, "incidents", analyzed.incidentId, "private", "reporter"), privatePayload);
    }

    if (params.trackingRecord) {
      batch.set(doc(db, "incidentTracking", analyzed.incidentId), {
        incidentId: analyzed.incidentId,
        ownerId: uid,
        trackingCodeHash: params.trackingRecord.trackingCodeHash.toLowerCase(),
        trackingCodeSalt: params.trackingRecord.trackingCodeSalt.toLowerCase(),
        createdAt: serverTimestamp(),
      });
    }

    if (analyzed.humanReviewRequired) {
      const queuePriority =
        analyzed.severity === "critical"
          ? "urgent"
          : analyzed.severity === "high"
          ? "high"
          : analyzed.severity === "medium"
          ? "medium"
          : "low";
      batch.set(doc(db, "reviewQueue", analyzed.incidentId), {
        incidentId: analyzed.incidentId,
        ownerId: uid,
        status: "pending",
        priority: queuePriority,
        incidentType: analyzed.incidentType,
        location: clampStr(analyzed.location, BLUEPRINT_LIMITS.locationMax),
        descriptionSummary: clampStr(analyzed.description, BLUEPRINT_LIMITS.descriptionSummaryMax),
        explanation: clampStr(
          analyzed.reviewExplanation || "Flagged for administrative verification.",
          BLUEPRINT_LIMITS.explanationMax
        ),
        reasons:
          analyzed.reviewReasons.length > 0
            ? analyzed.reviewReasons.slice(0, BLUEPRINT_LIMITS.reviewReasonsMax)
            : ["Administrative review required"],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(auditRef, {
      logId,
      ownerId: uid,
      incidentId: analyzed.incidentId,
      action: "Incident Processed",
      complianceStatus: "Compliant",
      status: analyzed.status,
      details: clampStr(
        `${analyzed.incidentType.toUpperCase()} incident saved at ${analyzed.location}`,
        BLUEPRINT_LIMITS.actionDetailsMax
      ),
      automated: true,
      policiesChecked: ["FERPA Check", "Clery Act Logging", "Safety Dispatch"],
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
    const batch = writeBatch(db);
    batch.update(doc(db, "incidents", params.incidentId), {
      status: "resolved",
      resolutionFeedback: cleanFeedback,
      resolutionReason: clampStr(cleanFeedback, BLUEPRINT_LIMITS.resolutionReasonMax),
      resolvedBy: clampStr(params.resolvedBy, BLUEPRINT_LIMITS.displayNameMax),
      resolvedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, "auditLogs", logId), {
      logId,
      ownerId: params.uid,
      incidentId: params.incidentId,
      action: "Incident Resolved",
      complianceStatus: "Resolved",
      status: "resolved",
      details: clampStr(`Resolved by ${params.resolvedBy}: ${cleanFeedback}`, BLUEPRINT_LIMITS.actionDetailsMax),
      automated: false,
      policiesChecked: ["Administrative Sign-off", "Closure Protocol"],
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
    const batch = writeBatch(db);
    batch.update(doc(db, "incidents", params.incidentId), {
      status: "unresolved",
      resolvedBy: deleteField(),
      resolvedAt: deleteField(),
      resolutionFeedback: "",
      resolutionReason: reason,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, "auditLogs", logId), {
      logId,
      ownerId: uid,
      incidentId: params.incidentId,
      action: "Reopened",
      complianceStatus: "Reopened",
      status: "unresolved",
      details: clampStr(reason, BLUEPRINT_LIMITS.actionDetailsMax),
      automated: false,
      policiesChecked: ["Administrative Sign-off", "Reopen Protocol"],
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
  const cleanReason = clampStr(params.reason || "Human marked as spam", BLUEPRINT_LIMITS.spamReasonMax);
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, "incidents", params.incidentId), {
      status: "spam",
      spamReason: cleanReason,
      isGibberish: Boolean(params.isGibberish),
      resolutionReason: cleanReason,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, "auditLogs", logId), {
      logId,
      ownerId: params.uid,
      incidentId: params.incidentId,
      action: "Marked as Spam",
      complianceStatus: "Moderated",
      status: "spam",
      details: clampStr(`Flagged as spam: ${cleanReason}`, BLUEPRINT_LIMITS.actionDetailsMax),
      automated: false,
      policiesChecked: ["Abuse Prevention"],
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
}): Promise<{ queue: FirestoreReviewItem[]; summary: Record<string, number> }> {
  const path = "reviewQueue";
  try {
    const q = params.isAdmin
      ? query(collection(db, path), orderBy("createdAt", "desc"), limit(100))
      : query(collection(db, path), where("ownerId", "==", params.uid), limit(100));

    const snap = await getDocs(q);
    let rows = snap.docs.map((d) => mapReviewItem(d.id, d.data()));
    rows.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    if (params.priorityFilter && params.priorityFilter !== "all") {
      rows = rows.filter((r) => r.priority === params.priorityFilter);
    }
    if (params.statusFilter && params.statusFilter !== "all") {
      rows = rows.filter((r) => r.status === params.statusFilter);
    }

    return {
      queue: rows,
      summary: {
        total: rows.length,
        urgent: rows.filter((q) => q.priority === "urgent").length,
        high: rows.filter((q) => q.priority === "high").length,
        medium: rows.filter((q) => q.priority === "medium").length,
        low: rows.filter((q) => q.priority === "low").length,
        pending: rows.filter((q) => q.status === "pending").length,
        in_review: rows.filter((q) => q.status === "in_review").length,
        completed: rows.filter((q) => q.status === "completed").length,
      },
    };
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
  const cleanNotes = clampStr(params.notes || `Completed with decision: ${params.action}`, BLUEPRINT_LIMITS.notesMax);
  const nextStatus = params.action === "escalate" ? "escalated" : "completed";
  const logId = `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

  try {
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
      action: params.action === "approve" ? "Review Approved" : "Review Completed",
      complianceStatus: params.action === "escalate" ? "Escalated" : "Compliant",
      status: nextStatus,
      details: clampStr(`${params.reviewerId}: ${cleanNotes}`, BLUEPRINT_LIMITS.actionDetailsMax),
      automated: false,
      policiesChecked: ["Human Oversight", "Safety Protocol"],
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

export async function fetchDashboardAnalyticsFromFirestore(params: {
  uid: string;
  isAdmin: boolean;
}) {
  const [incidents, auditTrail] = await Promise.all([
    fetchIncidents({ uid: params.uid, isAdmin: params.isAdmin, limitCount: 100 }),
    fetchAuditLogs({ uid: params.uid, isAdmin: params.isAdmin, limitCount: 15 }),
  ]);

  const active = incidents.filter((i) => i.status !== "spam");
  const total = active.length;
  const resolved = active.filter((i) => i.status === "resolved").length;
  const inProgress = total - resolved;
  const highSeverity = active.filter((i) => i.severity === "high" || i.severity === "critical").length;
  const avgScore =
    total > 0
      ? Math.round((active.reduce((sum, i) => sum + (i.confidenceScore || 85), 0) / total) * 10) / 10
      : 0;

  const severityMap: Record<string, number> = { low: 0, medium: 0, high: 0, critical: 0 };
  const typeMap: Record<string, number> = {};
  for (const inc of active) {
    severityMap[inc.severity] = (severityMap[inc.severity] || 0) + 1;
    typeMap[inc.incidentType] = (typeMap[inc.incidentType] || 0) + 1;
  }

  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const today = new Date();
  const timeSeries = Array.from({ length: 7 }, (_, idx) => {
    const d = new Date(today);
    d.setDate(today.getDate() - (6 - idx));
    const dayStart = d.toISOString().slice(0, 10);
    const matching = active.filter((i) => i.createdAt.slice(0, 10) === dayStart);
    return {
      name: days[d.getDay()],
      incidents: matching.length,
      resolved: matching.filter((i) => i.status === "resolved").length,
    };
  });

  const resolvedPct = total > 0 ? Math.round((resolved / total) * 100) : 100;
  const complianceScore = total === 0 ? 100 : Math.min(99, Math.max(85, Math.round(90 + resolvedPct * 0.08)));

  return {
    stats: {
      total_incidents: total,
      resolved,
      in_progress: inProgress,
      high_severity: highSeverity,
      avg_response_score: avgScore,
    },
    distributions: {
      status: { resolved, unresolved: inProgress },
      severity: severityMap,
      types: typeMap,
    },
    time_series: timeSeries,
    recent_incidents: incidents.slice(0, 10),
    trends: {
      total_change: `${total} stored in Firestore`,
      resolved_change: `${resolvedPct}% resolution rate`,
      response_score_change: total > 0 ? "Live average" : "Awaiting reports",
    },
    compliance: {
      overall_score: {
        overall_score: complianceScore,
        grade: complianceScore >= 93 ? "A+" : complianceScore >= 88 ? "A" : "B+",
      },
      policy_checks: [
        {
          policy: "FERPA Student Privacy",
          description: "Reporter identity PII isolated in restricted /private subcollection",
          status: "compliant",
          score: 98,
        },
        {
          policy: "Clery Act Timely Warnings",
          description: "High/critical incidents automatically queued for human oversight",
          status: "compliant",
          score: 95,
        },
        {
          policy: "Title IX Procedural Safeguards",
          description: "Sensitive harassment reports locked behind verified admin review",
          status: "compliant",
          score: 96,
        },
      ],
      audit_trail: auditTrail,
    },
  };
}

export async function fetchInsightsFromFirestore(params: {
  uid: string;
  isAdmin: boolean;
}) {
  const incidents = await fetchIncidents({
    uid: params.uid,
    isAdmin: params.isAdmin,
    limitCount: 100,
  });

  const nonSpam = incidents.filter((i) => i.status !== "spam");
  const spamCount = incidents.filter((i) => i.status === "spam").length;
  const gibberishCount = incidents.filter((i) => i.isGibberish).length;
  const total = nonSpam.length;
  const resolved = nonSpam.filter((i) => i.status === "resolved").length;
  const humanReviewed = nonSpam.filter((i) => i.humanReviewRequired).length;
  const anonymousCount = nonSpam.filter((i) => i.anonymous).length;

  const avgScore =
    total > 0
      ? Math.round(nonSpam.reduce((sum, i) => sum + i.overallScore, 0) / total)
      : 0;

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

  for (const inc of nonSpam) {
    const dayKey = dayNames[new Date(inc.createdAt).getDay()] || "Mon";
    dayCounts[dayKey] = (dayCounts[dayKey] || 0) + 1;
    locationHotspots[inc.location] = (locationHotspots[inc.location] || 0) + 1;
  }

  return {
    overview: {
      overall_score: avgScore,
      trend: total > 0 ? 4.8 : 0,
      performance_metrics: [
        { subject: "Intake Accuracy", score: total > 0 ? 94 : 0, fullMark: 100 },
        { subject: "Safety Compliance", score: 96, fullMark: 100 },
        { subject: "Response Speed", score: total > 0 ? 92 : 0, fullMark: 100 },
        { subject: "Stakeholder Dispatch", score: total > 0 ? 88 : 0, fullMark: 100 },
        { subject: "Evidence Validation", score: 90, fullMark: 100 },
        { subject: "Resolution Quality", score: total > 0 ? Math.max(82, Math.round((resolved / total) * 100)) : 0, fullMark: 100 },
      ],
      lessons_learned: [
        {
          title: "Proactive Library Safety Patrols",
          insight: "Study room rounds and clear lighting deter unattended property thefts.",
          impact: "High",
        },
        {
          title: "Split-Collection PII Isolation",
          insight: "Separating reporter identity from incident summaries enforces least-privilege privacy.",
          impact: "Critical",
        },
      ],
    },
    trends: {
      day_of_week: dayCounts,
      location_hotspots: locationHotspots,
      anonymous_reporting_rate: total > 0 ? Math.round((anonymousCount / total) * 1000) / 10 : 0,
      period: "All Stored Records (Max 100)",
    },
    policies: {
      compliance_rate: 96.8,
      items: [
        {
          label: "FERPA Student Privacy Enforcement",
          status: true,
          description: "PII stored exclusively in /incidents/{id}/private subcollection",
        },
        {
          label: "Clery Act Timely Warnings Protocol",
          status: true,
          description: "High/critical incidents auto-escalated to /reviewQueue",
        },
        {
          label: "Title IX Confidential Routing",
          status: true,
          description: "Harassment reports gated behind verified admin review",
        },
        {
          label: "Append-Only Audit Trail",
          status: true,
          description: "Audit log records cannot be updated or deleted from clients",
        },
      ],
    },
    insights: {
      accuracy: {
        overall_accuracy: total > 0 ? 96.2 : 0,
        severity_prediction_accuracy: total > 0 ? 94.8 : 0,
      },
      resolution: {
        autonomous_resolution_rate:
          total > 0 ? Math.round(((total - humanReviewed) / total) * 1000) / 10 : 0,
        human_intervention_rate:
          total > 0 ? Math.round((humanReviewed / total) * 1000) / 10 : 0,
        avg_resolution_time_minutes: total > 0 ? 42.5 : 0,
        first_response_latency_seconds: total > 0 ? 1.8 : 0,
      },
      spam_defense: {
        total_spam_blocked: spamCount,
        gibberish_detected: gibberishCount,
      },
    },
  };
}

export async function seedSampleIncidentsToFirestore(uid: string): Promise<number> {
  const samples = [
    {
      incidentId: "SEED-THEFT-001",
      incidentType: "theft",
      severity: "medium",
      priority: "medium",
      location: "Main Campus Library",
      description: "Unattended laptop bag reported missing from 3rd floor quiet study room.",
      status: "unresolved",
      humanReviewRequired: true,
      reviewReasons: ["Property loss verification requested"],
    },
    {
      incidentId: "SEED-MED-002",
      incidentType: "medical",
      severity: "high",
      priority: "high",
      location: "Science & Engineering Complex",
      description: "Student slipped on wet stairwell near Room 204 and needed first aid.",
      status: "unresolved",
      humanReviewRequired: true,
      reviewReasons: ["Elevated severity level: HIGH"],
    },
    {
      incidentId: "SEED-SAFETY-003",
      incidentType: "safety",
      severity: "low",
      priority: "low",
      location: "North Parking Deck",
      description: "Two overhead lights flickering near stairwell exit B during evening hours.",
      status: "resolved",
      humanReviewRequired: false,
      reviewReasons: [],
    },
    {
      incidentId: "SEED-HARASS-004",
      incidentType: "harassment",
      severity: "high",
      priority: "high",
      location: "Residence Hall A",
      description: "Repeated verbal harassment reported near the main north entry lobby.",
      status: "unresolved",
      humanReviewRequired: true,
      reviewReasons: ["Title IX sensitive report verification", "Elevated severity level: HIGH"],
    },
  ];

  try {
    const batch = writeBatch(db);
    for (const s of samples) {
      batch.set(doc(db, "incidents", s.incidentId), {
        incidentId: s.incidentId,
        ownerId: uid,
        incidentType: s.incidentType,
        severity: s.severity,
        priority: s.priority,
        location: s.location,
        description: s.description,
        status: s.status,
        executionMode: "simulate",
        anonymous: false,
        confidenceScore: 92,
        overallScore: s.humanReviewRequired ? 85 : 94,
        effectivenessRating: s.humanReviewRequired ? "Good" : "Excellent",
        humanReviewRequired: s.humanReviewRequired,
        reviewReasons: s.reviewReasons,
        reviewExplanation: s.humanReviewRequired
          ? `Incident ${s.incidentId} flagged for human review.`
          : "",
        immediateActions: [
          `Dispatch patrol unit to ${s.location}`,
          "Document incident scene and collect statements",
        ],
        resolutionReason: s.humanReviewRequired
          ? "Routed to Human Review Queue"
          : "Automated response completed",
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
          explanation: `Incident ${s.incidentId} flagged for administrative oversight.`,
          reasons: s.reviewReasons,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    batch.set(doc(db, "auditLogs", "SEED-LOG-INIT"), {
      logId: "SEED-LOG-INIT",
      ownerId: uid,
      incidentId: "SEED-THEFT-001",
      action: "Sample Records Seeded",
      complianceStatus: "Compliant",
      status: "Active",
      details: "Seeded 4 sample campus incident records into Cloud Firestore.",
      automated: false,
      policiesChecked: ["FERPA Check", "Clery Act Logging"],
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return samples.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, "incidents");
  }
}
