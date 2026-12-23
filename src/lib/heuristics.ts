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
export const ALLOWED_ROLES = ["student", "faculty", "staff", "other", "visitor"] as const;
export const ALLOWED_CLASSIFICATION_SOURCES = ["gemini", "heuristic_fallback"] as const;

export type IncidentType = (typeof ALLOWED_INCIDENT_TYPES)[number];
export type SeverityLevel = (typeof ALLOWED_SEVERITIES)[number];
export type PriorityLevel = (typeof ALLOWED_PRIORITIES)[number];
export type ReporterRole = (typeof ALLOWED_ROLES)[number];
export type ClassificationSource = (typeof ALLOWED_CLASSIFICATION_SOURCES)[number];

export interface SpamResult {
  isSpam: boolean;
  category: string;
  reason: string;
  confidence: number;
}

export interface IncidentClassificationResult {
  incidentType: IncidentType;
  severity: SeverityLevel;
  location: string;
  isSpam: boolean;
  spamReason: string;
  confidence: number;
  reasoningSummary: string;
  source: ClassificationSource;
}

export interface ImageHeuristicAnalysis {
  objects_detected: string[];
  scene_description: string;
  is_real_world_content: boolean;
  authenticity_score: number;
  requires_human_review: boolean;
  source: ClassificationSource;
}

export function clampStr(val: string | undefined | null, maxLen: number): string {
  return (val || "").trim().slice(0, maxLen);
}

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, BLUEPRINT_LIMITS.idMax);
  return cleaned || `ID-${Date.now()}`;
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

export function classifyIncidentHeuristic(reportText: string): IncidentClassificationResult {
  const clamped = clampStr(reportText, BLUEPRINT_LIMITS.descriptionMax);
  const lower = clamped.toLowerCase();
  const spam = detectSpam(clamped);

  let incidentType: IncidentType = "safety";
  if (
    lower.includes("theft") ||
    lower.includes("stole") ||
    lower.includes("stolen") ||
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
  if (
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

  let location = "Campus Grounds";
  if (lower.includes("library")) location = "Main Campus Library";
  else if (lower.includes("dorm") || lower.includes("hall")) location = "Residence Hall A";
  else if (lower.includes("cafeteria") || lower.includes("dining"))
    location = "Student Union Dining Hall";
  else if (lower.includes("parking") || lower.includes("lot")) location = "North Parking Deck";
  else if (lower.includes("gym") || lower.includes("athletic")) location = "Recreation Center";
  else if (lower.includes("lab") || lower.includes("science"))
    location = "Science & Engineering Complex";

  const confidence = spam.isSpam
    ? Math.round(spam.confidence * 100)
    : incidentType === "theft" || incidentType === "medical"
    ? 94
    : 91;

  return {
    incidentType,
    severity,
    location,
    isSpam: spam.isSpam,
    spamReason: clampStr(spam.reason, BLUEPRINT_LIMITS.spamReasonMax),
    confidence,
    reasoningSummary: spam.isSpam
      ? clampStr(`Rule-based spam check flagged report: ${spam.reason}`, BLUEPRINT_LIMITS.explanationMax)
      : clampStr(
          `Rule-based keyword triage classified report as ${incidentType} (${severity}) at ${location}.`,
          BLUEPRINT_LIMITS.explanationMax
        ),
    source: "heuristic_fallback",
  };
}

export function analyzeImageHeuristic(filenameRaw: string): ImageHeuristicAnalysis {
  const filename = clampStr(filenameRaw, 120) || "image";
  const lower = filename.toLowerCase();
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
  const isSynthetic = aiKeywords.some((kw) => lower.includes(kw));
  const isRealWorld = !isSynthetic;
  const authenticityScore = isRealWorld ? 90 : 25;

  return {
    objects_detected: isRealWorld
      ? ["Unverified Image Metadata", "Manual Review Available"]
      : ["Suspicious Filename Indicator"],
    scene_description: isRealWorld
      ? `Filename-based fallback check passed for ${filename} (Gemini vision unavailable).`
      : `Filename '${filename}' matches synthetic/non-photo indicators. Flagged for human review.`,
    is_real_world_content: isRealWorld,
    authenticity_score: authenticityScore,
    requires_human_review: !isRealWorld || authenticityScore < 80,
    source: "heuristic_fallback",
  };
}
