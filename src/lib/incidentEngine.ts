export const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

export const BLUEPRINT_LIMITS = {
  idMax: 128,
  displayNameMax: 120,
  emailMax: 200,
  universityIdMax: 64,
  contactMax: 120,
  locationMin: 2,
  locationMax: 160,
  descriptionMin: 5,
  descriptionMax: 2000,
  descriptionSummaryMax: 500,
  explanationMax: 500,
  resolutionReasonMax: 500,
  resolutionFeedbackMax: 1000,
  spamReasonMax: 300,
  actionDetailsMax: 400,
  notesMax: 1000,
  listItemMax: 240,
  reviewReasonsMax: 5,
  immediateActionsMax: 6,
  policiesCheckedMax: 6,
} as const;

export const ALLOWED_INCIDENT_TYPES = [
  "theft",
  "harassment",
  "medical",
  "vandalism",
  "safety",
  "maintenance",
  "other",
] as const;

export const ALLOWED_SEVERITIES = ["low", "medium", "high", "critical"] as const;
export const ALLOWED_PRIORITIES = ["low", "medium", "high", "critical", "urgent"] as const;
export const ALLOWED_ROLES = ["student", "faculty", "staff", "visitor"] as const;

export type IncidentType = (typeof ALLOWED_INCIDENT_TYPES)[number];
export type SeverityLevel = (typeof ALLOWED_SEVERITIES)[number];
export type PriorityLevel = (typeof ALLOWED_PRIORITIES)[number];
export type ReporterRole = (typeof ALLOWED_ROLES)[number];

export function clampStr(val: string | undefined | null, maxLen: number): string {
  return (val || "").trim().slice(0, maxLen);
}

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, BLUEPRINT_LIMITS.idMax);
  return cleaned || `ID-${Date.now()}`;
}

export interface SpamResult {
  isSpam: boolean;
  category: string;
  reason: string;
  confidence: number;
}

export function detectSpam(text: string): SpamResult {
  const lower = text.toLowerCase().trim();
  if (lower.length < 5) {
    return {
      isSpam: true,
      category: "gibberish",
      reason: "Report text is too short or lacks substantive incident information",
      confidence: 0.95,
    };
  }
  if (/(.)\1{5,}/.test(lower)) {
    return {
      isSpam: true,
      category: "gibberish",
      reason: "Report contains repetitive character sequences indicative of keyboard spam",
      confidence: 0.98,
    };
  }
  const gibberishKeywords = [
    "asdfgh",
    "qwertyui",
    "zxcvbnm",
    "lkjhgfds",
    "testtesttest",
    "blahblahblah",
    "lorem ipsum",
  ];
  for (const kw of gibberishKeywords) {
    if (lower.includes(kw)) {
      return {
        isSpam: true,
        category: "gibberish",
        reason: `Report contains nonsensical keyboard mash patterns ('${kw}')`,
        confidence: 0.99,
      };
    }
  }
  const spamKeywords = [
    "click here to win",
    "crypto investment",
    "buy cheap watches",
    "free gift card",
    "casino jackpot",
    "viagra",
  ];
  for (const kw of spamKeywords) {
    if (lower.includes(kw)) {
      return {
        isSpam: true,
        category: "commercial_spam",
        reason: `Report contains prohibited commercial solicitation keyword ('${kw}')`,
        confidence: 0.98,
      };
    }
  }
  return { isSpam: false, category: "none", reason: "", confidence: 0 };
}

export interface ImageAnalysisResult {
  file_id: string;
  filename: string;
  content_type: string;
  size: number;
  ai_analysis: {
    objects_detected: string[];
    scene_description: string;
    confidence: number;
    real_world_score: number;
    is_real_world_content: boolean;
    content_type: string;
  };
  authenticity_analysis: {
    authenticity_score: number;
    manipulation_detected: boolean;
    metadata_consistent: boolean;
  };
  requires_human_review: boolean;
}

export function analyzeImageLocally(file: File): ImageAnalysisResult {
  const filename = file.name.toLowerCase();
  const aiKeywords = [
    "ai-generated",
    "synthetic",
    "cgi",
    "render",
    "fake",
    "abstract",
    "wallpaper",
    "digital-art",
  ];
  const isSynthetic = aiKeywords.some((kw) => filename.includes(kw));
  const realWorldScore = isSynthetic ? 20.0 : 92.5;
  const isRealWorld = realWorldScore > 50;
  const authenticityScore = isRealWorld ? 94.0 : 25.0;

  return {
    file_id: `IMG-${Date.now()}`,
    filename: clampStr(file.name, 120) || "image",
    content_type: file.type || "image/unknown",
    size: file.size,
    ai_analysis: {
      objects_detected: isRealWorld
        ? ["Campus Facility Scene", "Physical Artifacts", "Contextual Signage"]
        : ["Abstract Pattern", "Synthetic Imagery"],
      scene_description: isRealWorld
        ? `Real-world campus location photo: ${file.name}`
        : `Synthetic or abstract visual detected in ${file.name}. Verification flagged.`,
      confidence: 91,
      real_world_score: realWorldScore,
      is_real_world_content: isRealWorld,
      content_type: isRealWorld ? "real_world" : "non_real_world",
    },
    authenticity_analysis: {
      authenticity_score: authenticityScore,
      manipulation_detected: !isRealWorld,
      metadata_consistent: true,
    },
    requires_human_review: !isRealWorld || authenticityScore < 80,
  };
}

export interface IncidentDraftInput {
  report: string;
  executionMode: "simulate" | "execute";
  incidentType: string;
  severity: string;
  location: string;
  anonymous: boolean;
  reporterName?: string;
  universityId?: string;
  reporterRole?: string;
  contact?: string;
  uploadedImages?: ImageAnalysisResult[];
}

export interface AnalyzedIncidentPayload {
  incidentId: string;
  incidentType: IncidentType;
  severity: SeverityLevel;
  priority: PriorityLevel;
  location: string;
  description: string;
  status: "unresolved" | "resolved";
  executionMode: "simulate" | "execute";
  anonymous: boolean;
  confidenceScore: number;
  overallScore: number;
  effectivenessRating: string;
  humanReviewRequired: boolean;
  reviewReasons: string[];
  reviewExplanation: string;
  immediateActions: string[];
  resolutionReason: string;
  categoryScores: Array<{ category: string; score: number }>;
  successRate: number;
  preparednessScore: number;
}

export function analyzeIncidentLocally(input: IncidentDraftInput): AnalyzedIncidentPayload {
  const reportText = clampStr(input.report, BLUEPRINT_LIMITS.descriptionMax);
  const lower = reportText.toLowerCase();

  let incidentType: IncidentType = "safety";
  if (ALLOWED_INCIDENT_TYPES.includes(input.incidentType as IncidentType)) {
    incidentType = input.incidentType as IncidentType;
  } else if (
    lower.includes("theft") ||
    lower.includes("stole") ||
    lower.includes("laptop") ||
    lower.includes("backpack") ||
    lower.includes("rob")
  ) {
    incidentType = "theft";
  } else if (
    lower.includes("harass") ||
    lower.includes("stalk") ||
    lower.includes("threat") ||
    lower.includes("assault")
  ) {
    incidentType = "harassment";
  } else if (
    lower.includes("medical") ||
    lower.includes("injury") ||
    lower.includes("unconscious") ||
    lower.includes("seizure") ||
    lower.includes("bleed")
  ) {
    incidentType = "medical";
  } else if (
    lower.includes("vandal") ||
    lower.includes("graffiti") ||
    lower.includes("broken window") ||
    lower.includes("damage")
  ) {
    incidentType = "vandalism";
  } else if (lower.includes("light") || lower.includes("repair") || lower.includes("printer")) {
    incidentType = "maintenance";
  }

  let severity: SeverityLevel = "low";
  if (ALLOWED_SEVERITIES.includes(input.severity as SeverityLevel)) {
    severity = input.severity as SeverityLevel;
  } else if (
    lower.includes("emergency") ||
    lower.includes("weapon") ||
    lower.includes("unconscious") ||
    lower.includes("critical") ||
    lower.includes("immediate danger")
  ) {
    severity = "critical";
  } else if (
    lower.includes("injury") ||
    lower.includes("threat") ||
    lower.includes("high") ||
    lower.includes("assault")
  ) {
    severity = "high";
  } else if (lower.includes("stolen") || lower.includes("broken") || lower.includes("medium")) {
    severity = "medium";
  }

  let location = clampStr(input.location, BLUEPRINT_LIMITS.locationMax);
  if (!location || location === "Campus Grounds") {
    if (lower.includes("library")) location = "Main Campus Library";
    else if (lower.includes("dorm") || lower.includes("hall")) location = "Residence Hall A";
    else if (lower.includes("cafeteria") || lower.includes("dining"))
      location = "Student Union Dining Hall";
    else if (lower.includes("parking") || lower.includes("lot")) location = "North Parking Deck";
    else if (lower.includes("gym") || lower.includes("athletic")) location = "Recreation Center";
    else if (lower.includes("lab") || lower.includes("science"))
      location = "Science & Engineering Complex";
    else location = "Campus Grounds";
  }

  const incidentId = `INC-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

  const reviewReasons: string[] = [];
  if (severity === "critical" || severity === "high") {
    reviewReasons.push(`Elevated severity level: ${severity.toUpperCase()}`);
  }
  if (incidentType === "harassment") {
    reviewReasons.push("Title IX sensitive report verification");
  }
  if (input.uploadedImages && input.uploadedImages.some((img) => img.requires_human_review)) {
    reviewReasons.push("Uploaded media flagged for authenticity verification");
  } else if (input.uploadedImages && input.uploadedImages.length > 0) {
    reviewReasons.push("Uploaded media evidence attached");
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
        `Incident ${incidentId} flagged for human review: ${boundedReasons.join("; ")}.`,
        BLUEPRINT_LIMITS.explanationMax
      )
    : "";

  const confidenceScore = 90 + (incidentType === "theft" || incidentType === "medical" ? 4 : 1);
  const overallScore = humanReviewRequired ? 84 : 93;
  const status: "unresolved" | "resolved" = humanReviewRequired ? "unresolved" : "resolved";

  const immediateActions = [
    clampStr(`Dispatch patrol unit to verify situation at ${location}`, BLUEPRINT_LIMITS.listItemMax),
    clampStr("Secure scene and collect preliminary statements", BLUEPRINT_LIMITS.listItemMax),
    clampStr("Review security camera footage covering nearby zone", BLUEPRINT_LIMITS.listItemMax),
  ];

  const priority: PriorityLevel =
    severity === "critical" ? "urgent" : severity === "high" ? "high" : severity === "medium" ? "medium" : "low";

  return {
    incidentId,
    incidentType,
    severity,
    priority,
    location,
    description: reportText,
    status,
    executionMode: input.executionMode,
    anonymous: input.anonymous,
    confidenceScore,
    overallScore,
    effectivenessRating: overallScore > 90 ? "Excellent" : "Good",
    humanReviewRequired,
    reviewReasons: boundedReasons,
    reviewExplanation,
    immediateActions,
    resolutionReason: humanReviewRequired
      ? "Routed to Human Review Queue for administrative verification"
      : "Automated response and mitigation completed",
    categoryScores: [
      { category: "Intake & Classification", score: 95 },
      { category: "Response Plan Formulation", score: 92 },
      { category: "Safety Policy Compliance", score: 98 },
      { category: "Execution Readiness", score: 89 },
    ],
    successRate: 94,
    preparednessScore: 95,
  };
}
