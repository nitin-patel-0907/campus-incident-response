import { Timestamp, type DocumentData, type QueryDocumentSnapshot } from "firebase/firestore";
import type { MediaAttachmentMetadata } from "@/lib/validation/incidentEngine";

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
  publicStatusKey?: string;
  created_at: string;
  createdAt: string;
  updatedAt: string;
}

export interface PublicStatusRecord {
  statusKey: string;
  incidentId: string;
  status: "unresolved" | "in_progress" | "resolved" | "spam";
  incidentType: string;
  severity: string;
  location: string;
  statusNote?: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string;
}

export type ReviewDecision =
  | "approve"
  | "escalate"
  | "request_info"
  | "mark_duplicate"
  | "mark_invalid";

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
  decision?: ReviewDecision | string;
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

export interface IncidentQueryFilters {
  status?: string;
  incidentType?: string;
  severity?: string;
  location?: string;
  reporterType?: "all" | "anonymous" | "identified";
  source?: "all" | "gemini" | "heuristic_fallback";
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  includeSampleData?: boolean;
}

export interface AdminKpiCounts {
  totalComplaints: number;
  pendingComplaints: number;
  highCriticalComplaints: number;
  underHumanReview: number;
  resolvedComplaints: number;
  spamComplaints: number;
  sampleComplaintsCount: number;
  includeSampleData: boolean;
}

export interface ReviewQueueCounts {
  total: number;
  pending: number;
  highPriorityOpen: number;
  inReview: number;
  awaitingInfo: number;
  escalated: number;
  completed: number;
}

export interface PaginatedReviewQueueResult {
  rows: FirestoreReviewItem[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
  indexFallbackUsed: boolean;
}

export interface PaginatedIncidentsResult {
  rows: FirestoreIncidentRecord[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
  totalCount: number;
  indexFallbackUsed?: boolean;
}

export interface FullIncidentsFetchResult {
  rows: FirestoreIncidentRecord[];
  totalDatabaseCount: number;
  sampleDatabaseCount: number;
  sampleExcludedCount: number;
  truncated: boolean;
  indexFallbackUsed: boolean;
  serverDateFiltered: boolean;
  serverConstraintsApplied: string[];
}

export function toIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === "string") return value;
  return new Date().toISOString();
}

export function isMissingIndexError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = "code" in err ? String((err as { code?: unknown }).code) : "";
  const message = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return code === "failed-precondition" || message.includes("requires an index");
}

export function mapMediaAttachments(raw: unknown): MediaAttachmentMetadata[] {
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

export function mapIncident(id: string, data: Record<string, any>): FirestoreIncidentRecord {
  const createdIso = toIso(data.createdAt);
  const updatedIso = toIso(data.updatedAt);
  const source =
    data.source === "gemini" || data.source === "heuristic_fallback" ? data.source : undefined;
  const confidenceScore =
    source === "gemini" &&
    typeof data.confidenceScore === "number" &&
    Number.isFinite(data.confidenceScore)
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
    publicStatusKey:
      typeof data.publicStatusKey === "string" ? data.publicStatusKey : undefined,
    created_at: createdIso,
    createdAt: createdIso,
    updatedAt: updatedIso,
  };
}

export function mapReviewItem(id: string, data: Record<string, any>): FirestoreReviewItem {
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

export function mapAuditLog(id: string, data: Record<string, any>): FirestoreAuditLog {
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
