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
  hasEmergencySignal?: boolean;
  isUnsure?: boolean;
}

export interface ImageHeuristicAnalysis {
  objects_detected: string[];
  scene_description: string;
  is_real_world_content: boolean;
  authenticity_score: number | null;
  requires_human_review: boolean;
  analyzed: boolean;
  source: ClassificationSource;
}

export function clampStr(val: string | undefined | null, maxLen: number): string {
  return (val || "").trim().slice(0, maxLen);
}

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, BLUEPRINT_LIMITS.idMax);
  return cleaned || `ID-${Date.now()}`;
}

const SEVERITY_RANK: Record<SeverityLevel, number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

export function pickHigherSeverity(
  userSeverityRaw: string | undefined | null,
  aiSeverity: SeverityLevel
): { effective: SeverityLevel; userSelected: SeverityLevel | null; aiSuggested: SeverityLevel } {
  const userSelected = ALLOWED_SEVERITIES.includes(userSeverityRaw as SeverityLevel)
    ? (userSeverityRaw as SeverityLevel)
    : null;
  if (!userSelected) {
    return { effective: aiSeverity, userSelected: null, aiSuggested: aiSeverity };
  }
  const effective =
    SEVERITY_RANK[userSelected] >= SEVERITY_RANK[aiSeverity] ? userSelected : aiSeverity;
  return { effective, userSelected, aiSuggested: aiSeverity };
}

// Whole-word emergency patterns (English + plurals/verbs + Hindi/Hinglish terms)
const CRITICAL_EMERGENCY_PATTERNS: RegExp[] = [
  // Fire, smoke, explosion, gas leak
  /\b(fires?|on fire|burning|flames?|inferno|blaze|blazing)\b/i,
  /\b(smok(?:e|ing|y)|thick smoke)\b/i,
  /\b(gas\s*leaks?|leaking\s*gas|lpg\s*leak|cylinder\s*leak|chemical\s*spill|fumes?)\b/i,
  /\b(bombs?|explosions?|explod(?:e|ed|es|ing)|blast|grenades?)\b/i,
  // Weapons & active violence
  /\b(guns?|gunshots?|gunman|armed|rifles?|pistols?|handguns?|shotguns?|shoot(?:ing|er|s|ed)?|shot)\b/i,
  /\b(knives|knife|stab(?:bed|bing|s)?|blades?|machete|dagger|weapons?)\b/i,
  // Life-threatening medical / crisis
  /\b(not\s+breathing|stopped\s+breathing|can'?t\s+breathe|cannot\s+breathe|choking|cardiac\s+arrest|heart\s+attack)\b/i,
  /\b(unconscious|unresponsive|collaps(?:e|ed|es|ing)|passed\s+out|fainted|seizures?|convuls(?:ing|ion|ions))\b/i,
  /\b(bleed(?:ing|s)?|bled|blood|hemorrhag(?:e|ing))\b/i,
  /\b(overdos(?:e|ed|es|ing)|poison(?:ed|ing)?)\b/i,
  /\b(suicid(?:e|al)|self[\s-]*harm|kill(?:ing)?\s+(?:myself|himself|herself|themselves)|end\s+(?:my|their)\s+life|want(?:s)?\s+to\s+die)\b/i,
  /\b(immediate\s+danger|active\s+threat|life[\s-]*threatening)\b/i,
  // Hindi / Hinglish critical terms
  /\b(aag|aag\s+lag(?:i|a|e)?|jal\s+raha|dhua|dhuen|dhuan)\b/i,
  /\b(bandook|banduk|chaku|chaaku|hathiyar|goli|goli\s+chal(?:i|a|e)?|bam|dhamaka)\b/i,
  /\b(saans\s+nahi|sans\s+nahi|behosh|behoosh|khoon|khun|zeher|zahar)\b/i,
  /\b(atmahatya|aatmahatya|khudkushi|mar\s+jaunga|mar\s+jaungi|jaan\s+ka\s+khatra)\b/i,
];

const HIGH_EMERGENCY_PATTERNS: RegExp[] = [
  /\b(emergency|urgent|help\s+me|rescue|evacuat(?:e|e?d|ion|ing)|trapped)\b/i,
  /\b(assault(?:ed|ing|s)?|attack(?:ed|ing|s)?|beat(?:en|ing)?|fight(?:ing)?|violenc(?:e|t)|mugg(?:ed|ing)?)\b/i,
  /\b(threat(?:s|en|ened|ening)?|stalk(?:er|ing|ed|s)?|harass(?:ed|ing|ment|es)?|molest(?:ed|ing|ation)?|rape|sexual\s+assault)\b/i,
  /\b(injur(?:y|ed|ies)|broken\s+bone|fractur(?:e|ed)|burn(?:s|ed|t)?|electrocution|electric\s+shock)\b/i,
  /\b(rob(?:bed|bery|bing|ber|s)?|burglar(?:y|s)?|kidnap(?:ped|ping)?|abduct(?:ed|ion)?)\b/i,
  /\b(intruder|trespass(?:er|ing)?|suspicious\s+package|short\s+circuit|spark(?:s|ing)?)\b/i,
  // Hindi / Hinglish high-urgency terms
  /\b(hamla|maarpeet|marpeet|chot|ghayal|madad|bachao|bachaao|khatra|chori|dhamki|picha|chedchad|chhedchhad)\b/i,
];

const FIRE_SAFETY_PATTERNS: RegExp[] = [
  /\b(fires?|burning|flames?|inferno|blaze|blazing|smok(?:e|ing|y)|gas\s*leaks?|leaking\s*gas|lpg\s*leak|cylinder\s*leak|chemical\s*spill|fumes?|alarms?|evacuat(?:e|ed|ion|ing)|short\s+circuit|spark(?:s|ing)?|bombs?|explosions?|blast|guns?|gunshots?|armed|knives|knife|stab(?:bed|bing|s)?|weapons?|shoot(?:ing|er)?|aag|dhua|dhuen|dhuan|bandook|banduk|chaku|chaaku|hathiyar|goli|bam|dhamaka|khatra)\b/i,
];

const MEDICAL_PATTERNS: RegExp[] = [
  /\b(medical|injur(?:y|ed|ies)|unconscious|unresponsive|collaps(?:e|ed|es|ing)|fainted|passed\s+out|seizures?|bleed(?:ing|s)?|bled|blood|not\s+breathing|stopped\s+breathing|can'?t\s+breathe|choking|cardiac|heart\s+attack|overdos(?:e|ed|ing)|poison(?:ed|ing)?|suicid(?:e|al)|self[\s-]*harm|kill\s+myself|ambulance|first\s+aid|slipped|fractur(?:e|ed)|burn(?:s|ed|t)?|saans\s+nahi|behosh|khoon|zeher|atmahatya|khudkushi|chot|ghayal)\b/i,
];

const HARASSMENT_PATTERNS: RegExp[] = [
  /\b(harass(?:ed|ing|ment|es)?|stalk(?:er|ing|ed|s)?|threat(?:s|en|ened|ening)?|assault(?:ed|ing|s)?|attack(?:ed|ing|s)?|molest(?:ed|ing|ation)?|bullying|bullied|bully|abuse(?:d|s)?|abusive|rape|sexual|intimidation|hamla|maarpeet|marpeet|dhamki|picha|chedchad|chhedchhad)\b/i,
];

const THEFT_PATTERNS: RegExp[] = [
  /\b(theft|thief|thieves|stole|stolen|steal(?:ing|s)?|rob(?:bed|bery|bing|ber|s)?|burglar(?:y|s)?|missing\s+(?:laptop|phone|wallet|bag|backpack|bike|bicycle|keys|item)|pickpocket(?:ed|ing)?|chori)\b/i,
];

const VANDALISM_PATTERNS: RegExp[] = [
  /\b(vandal(?:ism|ized|ize|izing|s)?|graffiti|broken\s+(?:window|glass|door|lock)|smash(?:ed|ing)?|damag(?:e|ed|ing)|defac(?:e|ed|ing)|destroy(?:ed|ing)?)\b/i,
];

const MAINTENANCE_PATTERNS: RegExp[] = [
  /\b(light(?:s|ing)?|flicker(?:ing)?|lamp|bulb|repair(?:s|ed|ing)?|printer|elevator|lift|water\s+leak|pipe\s+leak|toilet|restroom|ac|air\s+conditioning|heater|pothole|door\s+stuck|wi[\s-]?fi|outage|power\s+cut)\b/i,
];

const LOCATION_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\b(library|quiet\s+study|reading\s+room)\b/i, label: "Main Campus Library" },
  { pattern: /\b(dorm(?:itory|s)?|residence\s+hall|hostel)\b/i, label: "Residence Hall A" },
  { pattern: /\b(cafeteria|dining\s+hall|canteen|mess\s+hall|food\s+court)\b/i, label: "Student Union Dining Hall" },
  { pattern: /\b(parking\s+(?:deck|lot|garage|area)|car\s+park|bike\s+stand)\b/i, label: "North Parking Deck" },
  { pattern: /\b(gym(?:nasium)?|athletic\s+center|sports\s+complex|stadium|recreation\s+center)\b/i, label: "Athletic Center" },
  { pattern: /\b(lab(?:oratory|s)?|science\s+(?:building|block|complex)|engineering\s+(?:building|block|complex))\b/i, label: "Science & Engineering Complex" },
  { pattern: /\b(health\s+center|clinic|infirmary|medical\s+room)\b/i, label: "Campus Health Center" },
  { pattern: /\b(main\s+quad|courtyard|amphitheater)\b/i, label: "Main Quad" },
  { pattern: /\b(student\s+union|auditorium)\b/i, label: "Student Union Building" },
];

export function hasEmergencySignal(text: string): boolean {
  const input = (text || "").trim();
  if (!input) return false;
  return (
    CRITICAL_EMERGENCY_PATTERNS.some((re) => re.test(input)) ||
    HIGH_EMERGENCY_PATTERNS.some((re) => re.test(input))
  );
}

export function detectSpam(text: string): SpamResult {
  const raw = (text || "").trim();
  const lower = raw.toLowerCase();

  // Safety rule: never flag a report as spam if it contains any emergency/distress word
  if (hasEmergencySignal(raw)) {
    return { isSpam: false, category: "none", reason: "", confidence: 0 };
  }

  if (lower.length < 5) {
    return {
      isSpam: true,
      category: "gibberish",
      reason: "Report text is too short to determine details — routed for manual review.",
      confidence: 0.9,
    };
  }
  if (/(.)\1{6,}/.test(lower)) {
    return {
      isSpam: true,
      category: "gibberish",
      reason: "Report contains long repeated character sequences — routed for manual review.",
      confidence: 0.85,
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
        reason: `Report contains keyboard-mash pattern ('${kw}') — routed for manual review.`,
        confidence: 0.9,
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
        reason: `Report contains promotional spam phrasing ('${kw}') — routed for manual review.`,
        confidence: 0.9,
      };
    }
  }
  return { isSpam: false, category: "none", reason: "", confidence: 0 };
}

export function getSuggestedActions(
  incidentType: IncidentType,
  location: string,
  severity: SeverityLevel
): string[] {
  const loc = clampStr(location, 80) || "the reported area";
  const prefixUrgent =
    severity === "critical" || severity === "high"
      ? [
          clampStr(
            "Call emergency services or campus security directly — submitting this form does not dispatch responders.",
            BLUEPRINT_LIMITS.listItemMax
          ),
        ]
      : [];

  switch (incidentType) {
    case "medical":
      return [
        ...prefixUrgent,
        clampStr(`Stay with the person at ${loc} if it is safe, and do not move them unless they are in immediate danger.`, BLUEPRINT_LIMITS.listItemMax),
        clampStr("Keep doorways and walkways clear so first responders can reach the scene quickly.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("Have someone note the time symptoms began and meet responders at the nearest entrance.", BLUEPRINT_LIMITS.listItemMax),
      ].slice(0, BLUEPRINT_LIMITS.immediateActionsMax);

    case "harassment":
      return [
        ...prefixUrgent,
        clampStr("Move to a well-lit, populated area or near a staff desk if you feel unsafe.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("Preserve relevant messages, screenshots, dates, and witness names without confronting the person.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("An administrator will review this report privately and coordinate follow-up support.", BLUEPRINT_LIMITS.listItemMax),
      ].slice(0, BLUEPRINT_LIMITS.immediateActionsMax);

    case "theft":
      return [
        ...prefixUrgent,
        clampStr(`Leave the area at ${loc} undisturbed if possible until campus security can check it.`, BLUEPRINT_LIMITS.listItemMax),
        clampStr("Write down serial numbers, device identifiers, and the last time you saw the item.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("Change passwords or lock lost devices, and notify the campus lost-and-found desk.", BLUEPRINT_LIMITS.listItemMax),
      ].slice(0, BLUEPRINT_LIMITS.immediateActionsMax);

    case "vandalism":
      return [
        ...prefixUrgent,
        clampStr(`Avoid broken glass or damaged fixtures at ${loc} and keep others at a safe distance.`, BLUEPRINT_LIMITS.listItemMax),
        clampStr("If safe, take a clear photo of the damage for facility records.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("Facilities or security staff will inspect the area and arrange cleanup or repairs.", BLUEPRINT_LIMITS.listItemMax),
      ].slice(0, BLUEPRINT_LIMITS.immediateActionsMax);

    case "maintenance":
      return [
        ...prefixUrgent,
        clampStr(`Use caution near the issue at ${loc} (e.g., avoid wet floors, dark stairwells, or faulty outlets).`, BLUEPRINT_LIMITS.listItemMax),
        clampStr("If a hazard poses immediate risk, alert nearby building staff right away.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("This ticket will be reviewed for scheduling with campus maintenance.", BLUEPRINT_LIMITS.listItemMax),
      ].slice(0, BLUEPRINT_LIMITS.immediateActionsMax);

    case "safety":
      return [
        ...prefixUrgent,
        clampStr(`Move away from immediate hazards at ${loc} and warn nearby people only if safe to do so.`, BLUEPRINT_LIMITS.listItemMax),
        clampStr("For fire, smoke, gas leaks, or weapons, evacuate via the nearest exit — do not use elevators.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("Share clear landmark details with responders once you are in a safe location.", BLUEPRINT_LIMITS.listItemMax),
      ].slice(0, BLUEPRINT_LIMITS.immediateActionsMax);

    case "other":
    default:
      return [
        ...prefixUrgent,
        clampStr(`Ensure you and others near ${loc} are in a safe spot.`, BLUEPRINT_LIMITS.listItemMax),
        clampStr("Note any useful details such as time, landmarks, or witnesses while fresh.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("A campus safety administrator will review this report and determine next steps.", BLUEPRINT_LIMITS.listItemMax),
      ].slice(0, BLUEPRINT_LIMITS.immediateActionsMax);
  }
}

export function classifyIncidentHeuristic(reportText: string): IncidentClassificationResult {
  const clamped = clampStr(reportText, BLUEPRINT_LIMITS.descriptionMax);
  const spam = detectSpam(clamped);

  const isCritical = CRITICAL_EMERGENCY_PATTERNS.some((re) => re.test(clamped));
  const isHigh = HIGH_EMERGENCY_PATTERNS.some((re) => re.test(clamped));
  const emergencySignal = isCritical || isHigh;

  const isMedical = MEDICAL_PATTERNS.some((re) => re.test(clamped));
  const isHarassment = HARASSMENT_PATTERNS.some((re) => re.test(clamped));
  const isFireOrHazard = FIRE_SAFETY_PATTERNS.some((re) => re.test(clamped));
  const isTheft = THEFT_PATTERNS.some((re) => re.test(clamped));
  const isVandalism = VANDALISM_PATTERNS.some((re) => re.test(clamped));
  const isMaintenance = MAINTENANCE_PATTERNS.some((re) => re.test(clamped));

  let incidentType: IncidentType = "other";
  let matchedType = true;

  // Priority order ensures life-safety / medical / harassment always win over minor keywords
  if (isFireOrHazard) {
    incidentType = "safety";
  } else if (isMedical) {
    incidentType = "medical";
  } else if (isHarassment) {
    incidentType = "harassment";
  } else if (isTheft) {
    incidentType = "theft";
  } else if (isVandalism) {
    incidentType = "vandalism";
  } else if (isMaintenance) {
    incidentType = "maintenance";
  } else {
    incidentType = "other";
    matchedType = false;
  }

  let severity: SeverityLevel;
  let isUnsure = false;

  if (isCritical) {
    severity = "critical";
  } else if (isHigh || isHarassment) {
    severity = "high";
  } else if (/\b(stolen|stole|robbery|broken\s+(?:window|glass|door|lock)|damaged)\b/i.test(clamped)) {
    severity = "medium";
  } else if (isMaintenance && !emergencySignal) {
    severity = "low";
  } else if (!matchedType) {
    // Safety-first fallback: when unsure, classify at least medium and flag for human review
    severity = "medium";
    isUnsure = true;
  } else {
    severity = "medium";
  }

  let location = "Campus Grounds";
  for (const entry of LOCATION_PATTERNS) {
    if (entry.pattern.test(clamped)) {
      location = entry.label;
      break;
    }
  }

  const reasoningSummary = spam.isSpam
    ? clampStr(
        `Basic screening noted unusual text: ${spam.reason} Saved as unresolved for staff review.`,
        BLUEPRINT_LIMITS.explanationMax
      )
    : isUnsure
    ? clampStr(
        `Automatic keyword check could not clearly categorize this report. Routed as ${severity} priority for human review.`,
        BLUEPRINT_LIMITS.explanationMax
      )
    : clampStr(
        `Automatic keyword check categorized this report as ${incidentType} (${severity}) at ${location}.`,
        BLUEPRINT_LIMITS.explanationMax
      );

  return {
    incidentType,
    severity,
    location,
    isSpam: spam.isSpam,
    spamReason: clampStr(spam.reason, BLUEPRINT_LIMITS.spamReasonMax),
    // Never invent fake high confidence percentages for rule-based fallback
    confidence: 0,
    reasoningSummary,
    source: "heuristic_fallback",
    hasEmergencySignal: emergencySignal,
    isUnsure,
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

  // Honest fallback: filename checks cannot verify photo authenticity or give a score
  return {
    objects_detected: isSynthetic
      ? ["Filename suggests synthetic content", "Manual check required"]
      : ["Not analyzed, needs manual check"],
    scene_description: isSynthetic
      ? `Filename '${filename}' matches non-photo indicators. Not analyzed automatically; needs manual check.`
      : `Photo '${filename}' was not analyzed automatically. Needs manual check by an administrator.`,
    is_real_world_content: !isSynthetic,
    authenticity_score: null,
    requires_human_review: true,
    analyzed: false,
    source: "heuristic_fallback",
  };
}
