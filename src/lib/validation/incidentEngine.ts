import {
  ALLOWED_INCIDENT_TYPES,
  ALLOWED_SEVERITIES,
  BLUEPRINT_LIMITS,
  ClassificationSource,
  ImageHeuristicAnalysis,
  IncidentClassificationResult,
  IncidentType,
  PriorityLevel,
  SeverityLevel,
  analyzeImageHeuristic,
  clampStr,
  classifyIncidentHeuristic,
  getSuggestedActions,
  isAlwaysReviewCategory,
  pickHigherSeverity,
} from "@/lib/validation/heuristics";

export {
  VALID_ID_REGEX,
  BLUEPRINT_LIMITS,
  ACTIVE_INCIDENT_TYPES,
  LEGACY_INCIDENT_TYPES,
  ALLOWED_INCIDENT_TYPES,
  ALWAYS_REVIEW_INCIDENT_TYPES,
  CATEGORY_LABELS,
  ACTIVE_CATEGORY_OPTIONS,
  FILTER_CATEGORY_OPTIONS,
  ALLOWED_SEVERITIES,
  ALLOWED_PRIORITIES,
  ALLOWED_ROLES,
  ALLOWED_CLASSIFICATION_SOURCES,
  clampStr,
  sanitizeId,
  detectSpam,
  hasEmergencySignal,
  classifyIncidentHeuristic,
  analyzeImageHeuristic,
  getSuggestedActions,
  getCategoryLabel,
  isAlwaysReviewCategory,
  pickHigherSeverity,
} from "@/lib/validation/heuristics";

export type {
  ActiveIncidentType,
  IncidentType,
  SeverityLevel,
  PriorityLevel,
  ReporterRole,
  ClassificationSource,
  SpamResult,
  IncidentClassificationResult,
  ImageHeuristicAnalysis,
} from "@/lib/validation/heuristics";

export interface ImageAnalysisResult {
  file_id: string;
  filename: string;
  content_type: string;
  size: number;
  source: ClassificationSource;
  analyzed: boolean;
  ai_analysis: {
    objects_detected: string[];
    scene_description: string;
    confidence: number | null;
    real_world_score: number | null;
    is_real_world_content: boolean;
    content_type: string;
  };
  authenticity_analysis: {
    authenticity_score: number | null;
    manipulation_detected: boolean;
    metadata_consistent: boolean;
  };
  requires_human_review: boolean;
}

export function analyzeImageLocally(file: File): ImageAnalysisResult {
  const heuristic = analyzeImageHeuristic(file.name);
  return formatImageAnalysisResult(file, heuristic);
}

function formatImageAnalysisResult(
  file: File,
  analysis: ImageHeuristicAnalysis
): ImageAnalysisResult {
  const isRealWorld = Boolean(analysis.is_real_world_content);
  const wasAnalyzed = Boolean(analysis.analyzed && analysis.source === "gemini");
  const authenticityScore =
    wasAnalyzed &&
    typeof analysis.authenticity_score === "number" &&
    Number.isFinite(analysis.authenticity_score)
      ? Math.max(0, Math.min(100, Math.round(analysis.authenticity_score)))
      : null;

  return {
    file_id: `IMG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    filename: clampStr(file.name, 120) || "image",
    content_type: file.type || "image/unknown",
    size: file.size,
    source: analysis.source,
    analyzed: wasAnalyzed,
    ai_analysis: {
      objects_detected: analysis.objects_detected,
      scene_description: analysis.scene_description,
      confidence: authenticityScore,
      real_world_score: authenticityScore,
      is_real_world_content: isRealWorld,
      content_type: !wasAnalyzed ? "unanalyzed" : isRealWorld ? "real_world" : "non_real_world",
    },
    authenticity_analysis: {
      authenticity_score: authenticityScore,
      manipulation_detected: !isRealWorld,
      metadata_consistent: wasAnalyzed,
    },
    requires_human_review:
      !wasAnalyzed ||
      Boolean(analysis.requires_human_review) ||
      !isRealWorld ||
      (authenticityScore !== null && authenticityScore < 80),
  };
}

export async function analyzeImageWithAI(file: File): Promise<ImageAnalysisResult> {
  try {
    const formData = new FormData();
    formData.append("file", file);

    const res = await fetch("/api/v1/ai/analyze-image", {
      method: "POST",
      body: formData,
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = (await res.json()) as Partial<ImageHeuristicAnalysis>;
    if (
      !Array.isArray(data.objects_detected) ||
      typeof data.scene_description !== "string" ||
      typeof data.is_real_world_content !== "boolean"
    ) {
      throw new Error("Invalid image analysis response shape");
    }

    const isGemini = data.source === "gemini";
    return formatImageAnalysisResult(file, {
      objects_detected: data.objects_detected.map((item) => clampStr(String(item), 120)),
      scene_description: clampStr(data.scene_description, BLUEPRINT_LIMITS.explanationMax),
      is_real_world_content: data.is_real_world_content,
      authenticity_score:
        isGemini && typeof data.authenticity_score === "number" ? data.authenticity_score : null,
      requires_human_review: !isGemini || Boolean(data.requires_human_review),
      analyzed: isGemini,
      source: isGemini ? "gemini" : "heuristic_fallback",
    });
  } catch {
    return analyzeImageLocally(file);
  }
}

export interface MediaAttachmentMetadata {
  filename: string;
  source: ClassificationSource;
  analyzed: boolean;
  requiresHumanReview: boolean;
  summary: string;
  objectsDetected: string[];
  authenticityScore: number | null;
}

export interface IncidentDraftInput {
  report: string;
  incidentType: string;
  severity: string;
  location: string;
  anonymous: boolean;
  reporterName?: string;
  universityId?: string;
  reporterRole?: string;
  contact?: string;
  uploadedImages?: ImageAnalysisResult[];
  executionMode?: "simulate" | "execute";
}

export interface AnalyzedIncidentPayload {
  incidentId: string;
  incidentType: IncidentType;
  severity: SeverityLevel;
  userSelectedSeverity: SeverityLevel | null;
  aiSuggestedSeverity: SeverityLevel;
  priority: PriorityLevel;
  location: string;
  description: string;
  status: "unresolved";
  executionMode: "execute";
  anonymous: boolean;
  confidenceScore: number | null;
  humanReviewRequired: boolean;
  reviewReasons: string[];
  reviewExplanation: string;
  immediateActions: string[];
  resolutionReason: string;
  reasoningSummary: string;
  isSpam: boolean;
  spamReason: string;
  source: ClassificationSource;
  mediaAttachments: MediaAttachmentMetadata[];
}

function buildAnalyzedPayload(
  input: IncidentDraftInput,
  classification: IncidentClassificationResult
): AnalyzedIncidentPayload {
  const reportText = clampStr(input.report, BLUEPRINT_LIMITS.descriptionMax);

  const incidentType: IncidentType = ALLOWED_INCIDENT_TYPES.includes(
    input.incidentType as IncidentType
  )
    ? (input.incidentType as IncidentType)
    : classification.incidentType;

  const severityCheck = pickHigherSeverity(input.severity, classification.severity);
  const severity = severityCheck.effective;

  const explicitLocation = clampStr(input.location, BLUEPRINT_LIMITS.locationMax);
  const location =
    explicitLocation && explicitLocation !== "Campus Grounds"
      ? explicitLocation
      : clampStr(classification.location, BLUEPRINT_LIMITS.locationMax) || "Campus Grounds";

  const incidentId = `INC-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

  const mediaAttachments: MediaAttachmentMetadata[] = (input.uploadedImages || [])
    .slice(0, 5)
    .map((img) => ({
      filename: clampStr(img.filename, 120) || "image",
      source: img.source,
      analyzed: img.analyzed,
      requiresHumanReview: img.requires_human_review,
      summary: clampStr(img.ai_analysis.scene_description, BLUEPRINT_LIMITS.listItemMax),
      objectsDetected: img.ai_analysis.objects_detected
        .slice(0, 5)
        .map((obj) => clampStr(obj, 80)),
      authenticityScore: img.authenticity_analysis.authenticity_score,
    }));

  const reviewReasons: string[] = [];
  if (severity === "critical" || severity === "high") {
    reviewReasons.push(`Elevated severity level: ${severity.toUpperCase()}`);
  }
  if (isAlwaysReviewCategory(incidentType)) {
    reviewReasons.push(
      incidentType === "ragging"
        ? "Ragging complaint always requires confidential human review"
        : incidentType === "sexual_harassment"
        ? "Sexual harassment complaint always requires confidential human review"
        : "Sensitive harassment report requires administrator review"
    );
  }
  if (incidentType === "discrimination") {
    reviewReasons.push("Discrimination complaint requires administrator review");
  }
  if (classification.isSpam) {
    reviewReasons.push(
      clampStr(
        `Suspected spam or low-detail text: ${classification.spamReason || "needs manual check"}`,
        BLUEPRINT_LIMITS.listItemMax
      )
    );
  }
  if (classification.isUnsure) {
    reviewReasons.push("Automatic triage could not determine category with certainty");
  }
  if (mediaAttachments.some((img) => img.requiresHumanReview || !img.analyzed)) {
    reviewReasons.push("Attached photo needs manual authenticity check");
  } else if (mediaAttachments.length > 0) {
    reviewReasons.push("Photo evidence metadata attached");
  }
  if (input.anonymous && (severity === "medium" || severity === "high" || severity === "critical")) {
    reviewReasons.push("Anonymous medium+ severity report");
  }

  const boundedReasons = reviewReasons
    .slice(0, BLUEPRINT_LIMITS.reviewReasonsMax)
    .map((r) => clampStr(r, BLUEPRINT_LIMITS.listItemMax));
  const humanReviewRequired = boundedReasons.length > 0;
  const reviewExplanation = humanReviewRequired
    ? clampStr(
        `Incident ${incidentId} flagged for administrator review: ${boundedReasons.join("; ")}.`,
        BLUEPRINT_LIMITS.explanationMax
      )
    : "";

  const confidenceScore =
    classification.source === "gemini" && Number.isFinite(classification.confidence)
      ? Math.max(0, Math.min(100, Math.round(classification.confidence)))
      : null;

  const status = "unresolved" as const;
  const immediateActions = getSuggestedActions(incidentType, location, severity);

  const priority: PriorityLevel =
    severity === "critical"
      ? "urgent"
      : severity === "high"
      ? "high"
      : severity === "medium"
      ? "medium"
      : "low";

  return {
    incidentId,
    incidentType,
    severity,
    userSelectedSeverity: severityCheck.userSelected,
    aiSuggestedSeverity: severityCheck.aiSuggested,
    priority,
    location,
    description: reportText,
    status,
    executionMode: "execute",
    anonymous: input.anonymous,
    confidenceScore,
    humanReviewRequired,
    reviewReasons: boundedReasons,
    reviewExplanation,
    immediateActions,
    resolutionReason: humanReviewRequired
      ? "Awaiting administrator review"
      : "Submitted — awaiting administrator review",
    reasoningSummary: clampStr(classification.reasoningSummary, BLUEPRINT_LIMITS.explanationMax),
    isSpam: classification.isSpam,
    spamReason: clampStr(classification.spamReason, BLUEPRINT_LIMITS.spamReasonMax),
    source: classification.source,
    mediaAttachments,
  };
}

export function analyzeIncidentHeuristic(input: IncidentDraftInput): AnalyzedIncidentPayload {
  const classification = classifyIncidentHeuristic(input.report);
  return buildAnalyzedPayload(input, classification);
}

export async function classifyIncident(input: IncidentDraftInput): Promise<AnalyzedIncidentPayload> {
  const localHeuristic = classifyIncidentHeuristic(input.report);

  try {
    const res = await fetch("/api/v1/ai/classify-incident", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ reportText: input.report }),
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = (await res.json()) as Partial<IncidentClassificationResult>;
    if (
      !ALLOWED_INCIDENT_TYPES.includes(data.incidentType as IncidentType) ||
      !ALLOWED_SEVERITIES.includes(data.severity as SeverityLevel) ||
      typeof data.location !== "string" ||
      typeof data.isSpam !== "boolean"
    ) {
      throw new Error("Invalid classification response shape");
    }

    const aiSeverity = data.severity as SeverityLevel;
    const mergedSeverity = localHeuristic.hasEmergencySignal
      ? pickHigherSeverity(localHeuristic.severity, aiSeverity).effective
      : aiSeverity;

    const mergedType: IncidentType =
      localHeuristic.hasEmergencySignal && data.incidentType === "other"
        ? localHeuristic.incidentType
        : (data.incidentType as IncidentType);

    const validated: IncidentClassificationResult = {
      incidentType: mergedType,
      severity: mergedSeverity,
      location: clampStr(data.location, BLUEPRINT_LIMITS.locationMax) || localHeuristic.location,
      isSpam: localHeuristic.hasEmergencySignal ? false : Boolean(data.isSpam),
      spamReason: localHeuristic.hasEmergencySignal
        ? ""
        : clampStr(data.spamReason || "", BLUEPRINT_LIMITS.spamReasonMax),
      confidence:
        data.source === "gemini" &&
        typeof data.confidence === "number" &&
        Number.isFinite(data.confidence)
          ? Math.max(0, Math.min(100, data.confidence))
          : 0,
      reasoningSummary: clampStr(data.reasoningSummary || "", BLUEPRINT_LIMITS.explanationMax),
      source: data.source === "gemini" ? "gemini" : "heuristic_fallback",
      hasEmergencySignal: localHeuristic.hasEmergencySignal,
      isUnsure: data.source !== "gemini" && localHeuristic.isUnsure,
    };

    return buildAnalyzedPayload(input, validated);
  } catch {
    return buildAnalyzedPayload(input, localHeuristic);
  }
}
