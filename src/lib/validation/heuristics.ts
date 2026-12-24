export const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

export const BLUEPRINT_LIMITS = {
  idMax: 128,
  displayNameMax: 120,
  emailMax: 200,
  universityIdMin: 2,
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

export const ACTIVE_INCIDENT_TYPES = [
  "ragging",
  "sexual_harassment",
  "discrimination",
  "harassment",
  "medical",
  "fire_electrical",
  "theft",
  "damage",
  "hostel_mess_water",
  "cyber",
  "other",
] as const;

export const LEGACY_INCIDENT_TYPES = ["vandalism", "safety", "maintenance"] as const;

export const ALLOWED_INCIDENT_TYPES = [
  ...ACTIVE_INCIDENT_TYPES,
  ...LEGACY_INCIDENT_TYPES,
] as const;

export const ALWAYS_REVIEW_INCIDENT_TYPES = [
  "ragging",
  "sexual_harassment",
  "harassment",
] as const;

export const ALLOWED_SEVERITIES = ["low", "medium", "high", "critical"] as const;
export const ALLOWED_PRIORITIES = ["low", "medium", "high", "critical", "urgent"] as const;
export const ALLOWED_ROLES = ["student", "faculty", "staff", "other", "visitor"] as const;
export const ALLOWED_CLASSIFICATION_SOURCES = ["gemini", "heuristic_fallback"] as const;

export type ActiveIncidentType = (typeof ACTIVE_INCIDENT_TYPES)[number];
export type IncidentType = (typeof ALLOWED_INCIDENT_TYPES)[number];
export type SeverityLevel = (typeof ALLOWED_SEVERITIES)[number];
export type PriorityLevel = (typeof ALLOWED_PRIORITIES)[number];

export const CATEGORY_LABELS: Record<IncidentType, string> = {
  ragging: "Ragging",
  sexual_harassment: "Sexual harassment",
  discrimination: "Caste or other discrimination",
  harassment: "Harassment or bullying",
  medical: "Medical",
  fire_electrical: "Fire or electrical",
  theft: "Theft",
  damage: "Damage",
  hostel_mess_water: "Hostel / Mess / Water",
  cyber: "Cyber (fraud, fake profile)",
  other: "Other",
  // Legacy record display labels
  vandalism: "Damage (legacy)",
  safety: "Safety hazard (legacy)",
  maintenance: "Maintenance (legacy)",
};

export const ACTIVE_CATEGORY_OPTIONS: ReadonlyArray<{ value: ActiveIncidentType; label: string }> =
  ACTIVE_INCIDENT_TYPES.map((value) => ({ value, label: CATEGORY_LABELS[value] }));

export const FILTER_CATEGORY_OPTIONS: ReadonlyArray<{ value: IncidentType; label: string }> = [
  ...ACTIVE_INCIDENT_TYPES.map((value) => ({ value, label: CATEGORY_LABELS[value] })),
  ...LEGACY_INCIDENT_TYPES.map((value) => ({ value, label: CATEGORY_LABELS[value] })),
];

export function getCategoryLabel(type?: string | null): string {
  if (!type) return "Other";
  if (type in CATEGORY_LABELS) {
    return CATEGORY_LABELS[type as IncidentType];
  }
  return type
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function isAlwaysReviewCategory(type?: string | null): boolean {
  return (ALWAYS_REVIEW_INCIDENT_TYPES as readonly string[]).includes(String(type || ""));
}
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
  /\b(fires?|on fire|burning|flames?|inferno|blaze|blazing)\b/i,
  /\b(smok(?:e|ing|y)|thick smoke)\b/i,
  /\b(gas\s*leaks?|leaking\s*gas|lpg\s*leak|cylinder\s*leak|chemical\s*spill|fumes?)\b/i,
  /\b(bombs?|explosions?|explod(?:e|ed|es|ing)|blast|grenades?)\b/i,
  /\b(guns?|gunshots?|gunman|armed|rifles?|pistols?|handguns?|shotguns?|shoot(?:ing|er|s|ed)?|shot)\b/i,
  /\b(knives|knife|stab(?:bed|bing|s)?|blades?|machete|dagger|weapons?)\b/i,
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
  /\b(ragging|ragged|forced\s+to\s+strip|senior\s+torment)\b/i,
  /\b(threat(?:s|en|ened|ening)?|stalk(?:er|ing|ed|s)?|harass(?:ed|ing|ment|es)?|molest(?:ed|ing|ation)?|rape|sexual\s+assault|grope(?:d|ing)?|eve[\s-]*teasing)\b/i,
  /\b(injur(?:y|ed|ies)|broken\s+bone|fractur(?:e|ed)|burn(?:s|ed|t)?|electrocution|electric\s+shock)\b/i,
  /\b(rob(?:bed|bery|bing|ber|s)?|burglar(?:y|s)?|kidnap(?:ped|ping)?|abduct(?:ed|ion)?)\b/i,
  /\b(intruder|trespass(?:er|ing)?|suspicious\s+package|short\s+circuit|spark(?:s|ing)?)\b/i,
  /\b(hamla|maarpeet|marpeet|chot|ghayal|madad|bachao|bachaao|khatra|chori|dhamki|picha|chedchad|chhedchhad|bura\s+touch|galat\s+touch|jaati\s+suchak)\b/i,
];

const RAGGING_PATTERNS: RegExp[] = [
  /\b(ragging|ragged|anti[\s-]*ragging|senior(?:s)?\s+(?:ne|are|were|forcing|beating|forcing\s+us|humiliat)|freshers?\s+(?:forced|beaten|harass|humiliat)|forced\s+(?:to\s+strip|to\s+dance|sit[\s-]*ups|intro\s+session|slap(?:ped|ping)?))\b/i,
  /\b(senior(?:s)?\s+tanga?\s+kar|ragging\s+ho\s+rahi|senior\s+pareshan|fresher\s+ko\s+maar)\b/i,
];

const SEXUAL_HARASSMENT_PATTERNS: RegExp[] = [
  /\b(sexual\s+(?:harass(?:ment|ed|ing)?|assault|abuse|favou?r|comment|advance)|molest(?:ed|ation|ing)?|rape|grope(?:d|ing)?|eve[\s-]*teas(?:e|ing)|indecent|inappropriate\s+touch|unwanted\s+touch|stalk(?:er|ing|ed)?|peep(?:ing|er)|flashing|lewd|catcall(?:ing|ed)?)\b/i,
  /\b(chedchad|chhedchhad|chedkhani|chhedkhani|bura\s+touch|galat\s+touch|ashleel|gandi\s+baat|badtameezi|picha\s+kar\s+raha|pichha\s+kar\s+raha)\b/i,
];

const DISCRIMINATION_PATTERNS: RegExp[] = [
  /\b(discriminat(?:e|ed|ion|ing)|caste(?:ist|ism)?|slur|untouchab|dalit|sc[\s/]*st|obc|tribal|racis(?:t|m)|regionalism|xenophob|homophob|transphob|religious\s+abuse|communal|gender\s+bias|disability\s+bias|prejudice|segregat(?:e|ed|ion))\b/i,
  /\b(jaati|jati|jaati\s+suchak|bhedbhav|bhed\s*bhav|neech\s+jaat|chamar|bhangi|dharam\s+ke\s+naam|rang\s+bhed)\b/i,
];

const FIRE_ELECTRICAL_PATTERNS: RegExp[] = [
  /\b(fires?|burning|flames?|inferno|blaze|blazing|smok(?:e|ing|y)|gas\s*leaks?|leaking\s*gas|lpg\s*leak|cylinder\s*leak|chemical\s*spill|fumes?|alarms?|evacuat(?:e|ed|ion|ing)|short\s+circuit|spark(?:s|ing)?|electrocution|electric\s+shock|live\s+wire|open\s+wire|exposed\s+wire|fuse\s+blown|mcb\s+trip|transformer|power\s+outage|voltage\s+surge|shock\s+lag|wiring\s+burn)\b/i,
  /\b(bombs?|explosions?|blast|guns?|gunshots?|armed|knives|knife|stab(?:bed|bing|s)?|weapons?|shoot(?:ing|er)?)\b/i,
  /\b(aag|dhua|dhuen|dhuan|bijli|current\s+lag|karant|taar\s+jala|bandook|banduk|chaku|chaaku|hathiyar|goli|bam|dhamaka|khatra)\b/i,
];

const MEDICAL_PATTERNS: RegExp[] = [
  /\b(medical|injur(?:y|ed|ies)|unconscious|unresponsive|collaps(?:e|ed|es|ing)|fainted|passed\s+out|seizures?|bleed(?:ing|s)?|bled|blood|not\s+breathing|stopped\s+breathing|can'?t\s+breathe|choking|cardiac|heart\s+attack|overdos(?:e|ed|ing)|poison(?:ed|ing)?|suicid(?:e|al)|self[\s-]*harm|kill\s+myself|ambulance|first\s+aid|slipped|fractur(?:e|ed)|burn(?:s|ed|t)?|fever|food\s+poisoning|vomit(?:ing)?|chest\s+pain|saans\s+nahi|behosh|khoon|zeher|atmahatya|khudkushi|chot|ghayal|tabiyat|chakkar|ulti)\b/i,
];

const HARASSMENT_PATTERNS: RegExp[] = [
  /\b(harass(?:ed|ing|ment|es)?|threat(?:s|en|ened|ening)?|assault(?:ed|ing|s)?|attack(?:ed|ing|s)?|bullying|bullied|bully|abuse(?:d|s)?|abusive|intimidation|extort(?:ion|ed|ing)?|blackmail(?:ed|ing)?|fight(?:ing)?|beat(?:en|ing)?|slap(?:ped)?|humiliat(?:e|ed|ing|ion))\b/i,
  /\b(hamla|maarpeet|marpeet|dhamki|picha|pareshan|tanga?\s+kar|gaali|gali|ladai|jhagda|mara|pitai)\b/i,
];

const CYBER_PATTERNS: RegExp[] = [
  /\b(cyber|online\s+(?:fraud|scam|harass|abuse|threat)|upi\s+(?:fraud|scam)|phishing|otp\s+scam|hack(?:ed|ing|er)?|fake\s+(?:profile|account|id|instagram|whatsapp)|impersonat(?:e|ed|ing|ion)|morph(?:ed|ing)?|deepfake|leaked\s+(?:photo|video|chat)|non[\s-]*consensual|intimate\s+(?:photo|video)|sextortion|telegram\s+group|whatsapp\s+leak|password\s+stolen|identity\s+theft|scam(?:mer|med)?|fraud)\b/i,
  /\b(fake\s+id|nakli\s+account|paise\s+(?:loot|kat|fraud|thagi)|thagi|dhoka|photo\s+viral|video\s+viral|blackmail)\b/i,
];

const THEFT_PATTERNS: RegExp[] = [
  /\b(theft|thief|thieves|stole|stolen|steal(?:ing|s)?|rob(?:bed|bery|bing|ber|s)?|burglar(?:y|s)?|missing\s+(?:laptop|phone|wallet|bag|backpack|bike|bicycle|keys|item|cycle|helmet)|pickpocket(?:ed|ing)?|chori|chura|gayab)\b/i,
];

const DAMAGE_PATTERNS: RegExp[] = [
  /\b(vandal(?:ism|ized|ize|izing|s)?|graffiti|broken\s+(?:window|glass|door|lock|bench|desk|chair|fan|mirror|wall|gate|cctv)|smash(?:ed|ing)?|damag(?:e|ed|ing)|defac(?:e|ed|ing)|destroy(?:ed|ing)?|tod[\s-]*phod|toot(?:a|i)?|tuta|phoda|kharab\s+kar\s+diya)\b/i,
];

const HOSTEL_MESS_WATER_PATTERNS: RegExp[] = [
  /\b(hostel|mess|canteen|food\s+quality|stale\s+food|insect\s+in\s+food|hair\s+in\s+food|cockroach|rotten\s+food|water\s+(?:leak|supply|shortage|dirty|problem|cooler|filter|purifier|ro\b)|drinking\s+water|no\s+water|pipe\s+leak|toilet|washroom|restroom|bathroom|flush|sewage|drain|clogged|unhygienic|dirty\s+room|room\s+allotment|warden|curfew|light(?:s|ing)?|flicker(?:ing)?|lamp|bulb|repair(?:s|ed|ing)?|elevator|lift|ac\b|air\s+conditioning|heater|pothole|door\s+stuck|wi[\s-]?fi|internet|fan\s+not\s+working|geyser)\b/i,
  /\b(paani|pani|ganda\s+paani|paani\s+nahi|khana|khane\s+me|keeda|baasi\s+khana|ganda\s+khana|safai|gandagi|nali|bathroom|pankha|bijli\s+nahi|kamra|hostel\s+me)\b/i,
];

const LOCATION_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\b(library|quiet\s+study|reading\s+room)\b/i, label: "Central Library" },
  { pattern: /\b(girls?\s+hostel)\b/i, label: "Girls Hostel" },
  { pattern: /\b(boys?\s+hostel)\b/i, label: "Boys Hostel" },
  { pattern: /\b(hostel\s+mess|mess\s+hall|\bmess\b)\b/i, label: "Hostel Mess" },
  { pattern: /\b(dorm(?:itory|s)?|residence\s+hall|hostel)\b/i, label: "Boys Hostel" },
  { pattern: /\b(cafeteria|dining\s+hall|canteen|food\s+court)\b/i, label: "Canteen" },
  { pattern: /\b(parking\s+(?:deck|lot|garage|area)|car\s+park|bike\s+stand|two[\s-]?wheeler\s+stand)\b/i, label: "Parking Area" },
  { pattern: /\b(gym(?:nasium)?|athletic\s+cent(?:er|re)|sports\s+complex|stadium|playground|recreation\s+cent(?:er|re))\b/i, label: "Sports Complex" },
  { pattern: /\b(department\s+block|dept\.?\s+block|faculty\s+block)\b/i, label: "Department Block" },
  { pattern: /\b(academic\s+block|lecture\s+hall|classroom|lab(?:oratory|s)?|science\s+(?:building|block|complex)|engineering\s+(?:building|block|complex))\b/i, label: "Academic Block A" },
  { pattern: /\b(health\s+cent(?:er|re)|clinic|infirmary|medical\s+room|dispensary)\b/i, label: "Campus Health Centre" },
  { pattern: /\b(main\s+gate|security\s+post|guard\s+room|campus\s+security)\b/i, label: "Campus Security / Main Gate" },
  { pattern: /\b(admin(?:istrative)?\s+block|principal\s+office|registrar)\b/i, label: "Administrative Block" },
  { pattern: /\b(auditorium|seminar\s+hall|main\s+quad|courtyard|amphitheater)\b/i, label: "Auditorium" },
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
    case "ragging":
      return [
        ...prefixUrgent,
        clampStr("Call the UGC National Anti-Ragging Helpline at 1800-180-5522 (24x7, toll-free) or 112 if anyone is unsafe.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("Move to a safe, populated place near a faculty office, warden desk, or security post.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("Save messages, call logs, dates, and names of witnesses without confronting the seniors.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("This complaint is automatically queued for confidential human review.", BLUEPRINT_LIMITS.listItemMax),
      ].slice(0, BLUEPRINT_LIMITS.immediateActionsMax);

    case "sexual_harassment":
      return [
        ...prefixUrgent,
        clampStr("If unsafe right now, call 112 or Women's Helpline 181 immediately.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("Move to a safe, well-lit area with trusted friends, staff, or campus security.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("Keep screenshots, messages, dates, and witness details safe. This report is queued for confidential review by the Internal Complaints Committee (ICC) process.", BLUEPRINT_LIMITS.listItemMax),
      ].slice(0, BLUEPRINT_LIMITS.immediateActionsMax);

    case "discrimination":
      return [
        ...prefixUrgent,
        clampStr("Save any messages, notices, screenshots, dates, and witness details carefully.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("Move away from any confrontation and speak with a trusted faculty advisor or student welfare officer if comfortable.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("A campus administrator will review this complaint privately and coordinate appropriate committee action.", BLUEPRINT_LIMITS.listItemMax),
      ].slice(0, BLUEPRINT_LIMITS.immediateActionsMax);

    case "medical":
      return [
        ...prefixUrgent,
        clampStr(`Stay with the person at ${loc} if it is safe, and do not move them unless they are in immediate danger.`, BLUEPRINT_LIMITS.listItemMax),
        clampStr("Keep doorways and walkways clear so ambulance or health centre staff can reach quickly.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("Have someone note the time symptoms began and meet responders at the nearest entrance.", BLUEPRINT_LIMITS.listItemMax),
      ].slice(0, BLUEPRINT_LIMITS.immediateActionsMax);

    case "harassment":
      return [
        ...prefixUrgent,
        clampStr("Move to a well-lit, populated area or near a staff desk if you feel unsafe.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("Preserve relevant messages, screenshots, dates, and witness names without confronting the person.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("This complaint is automatically queued for private human review.", BLUEPRINT_LIMITS.listItemMax),
      ].slice(0, BLUEPRINT_LIMITS.immediateActionsMax);

    case "cyber":
      return [
        ...prefixUrgent,
        clampStr("For financial fraud or online abuse, call Cyber Crime Helpline 1930 or report at cybercrime.gov.in.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("Do not delete messages, links, transaction IDs, or fake profile screenshots — save them as proof.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("Change passwords, enable two-step verification, and block the account after saving screenshots.", BLUEPRINT_LIMITS.listItemMax),
      ].slice(0, BLUEPRINT_LIMITS.immediateActionsMax);

    case "theft":
      return [
        ...prefixUrgent,
        clampStr(`Leave the area at ${loc} undisturbed if possible until campus security can check it.`, BLUEPRINT_LIMITS.listItemMax),
        clampStr("Write down serial numbers, IMEI, and the last time you saw the item.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("Change passwords or lock lost devices, and notify the campus security or lost-and-found desk.", BLUEPRINT_LIMITS.listItemMax),
      ].slice(0, BLUEPRINT_LIMITS.immediateActionsMax);

    case "damage":
    case "vandalism":
      return [
        ...prefixUrgent,
        clampStr(`Avoid broken glass or damaged fixtures at ${loc} and keep others at a safe distance.`, BLUEPRINT_LIMITS.listItemMax),
        clampStr("If safe, take a clear photo of the damage for campus records.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("Maintenance or security staff will inspect the area and arrange cleanup or repairs.", BLUEPRINT_LIMITS.listItemMax),
      ].slice(0, BLUEPRINT_LIMITS.immediateActionsMax);

    case "hostel_mess_water":
    case "maintenance":
      return [
        ...prefixUrgent,
        clampStr(`Avoid unsafe areas at ${loc} (such as wet floors, dark stairwells, or contaminated drinking water).`, BLUEPRINT_LIMITS.listItemMax),
        clampStr("If this affects food safety or drinking water for many students, alert the hostel warden right away.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("This complaint will be reviewed for action with hostel, mess, or maintenance staff.", BLUEPRINT_LIMITS.listItemMax),
      ].slice(0, BLUEPRINT_LIMITS.immediateActionsMax);

    case "fire_electrical":
    case "safety":
      return [
        ...prefixUrgent,
        clampStr(`Move away from fire, smoke, gas leaks, or live wires at ${loc} — do not use lifts or touch switches.`, BLUEPRINT_LIMITS.listItemMax),
        clampStr("Evacuate via the nearest safe exit and warn nearby people only if safe to do so.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("Share clear landmark details with campus security or emergency responders (112).", BLUEPRINT_LIMITS.listItemMax),
      ].slice(0, BLUEPRINT_LIMITS.immediateActionsMax);

    case "other":
    default:
      return [
        ...prefixUrgent,
        clampStr(`Ensure you and others near ${loc} are in a safe spot.`, BLUEPRINT_LIMITS.listItemMax),
        clampStr("Note any useful details such as time, landmarks, or witnesses while fresh.", BLUEPRINT_LIMITS.listItemMax),
        clampStr("A campus safety administrator will review this complaint and decide next steps.", BLUEPRINT_LIMITS.listItemMax),
      ].slice(0, BLUEPRINT_LIMITS.immediateActionsMax);
  }
}

export function classifyIncidentHeuristic(reportText: string): IncidentClassificationResult {
  const clamped = clampStr(reportText, BLUEPRINT_LIMITS.descriptionMax);
  const spam = detectSpam(clamped);

  const isCritical = CRITICAL_EMERGENCY_PATTERNS.some((re) => re.test(clamped));
  const isHigh = HIGH_EMERGENCY_PATTERNS.some((re) => re.test(clamped));
  const emergencySignal = isCritical || isHigh;

  const isRagging = RAGGING_PATTERNS.some((re) => re.test(clamped));
  const isSexualHarassment = SEXUAL_HARASSMENT_PATTERNS.some((re) => re.test(clamped));
  const isDiscrimination = DISCRIMINATION_PATTERNS.some((re) => re.test(clamped));
  const isFireOrElectrical = FIRE_ELECTRICAL_PATTERNS.some((re) => re.test(clamped));
  const isMedical = MEDICAL_PATTERNS.some((re) => re.test(clamped));
  const isCyber = CYBER_PATTERNS.some((re) => re.test(clamped));
  const isHarassment = HARASSMENT_PATTERNS.some((re) => re.test(clamped));
  const isTheft = THEFT_PATTERNS.some((re) => re.test(clamped));
  const isDamage = DAMAGE_PATTERNS.some((re) => re.test(clamped));
  const isHostelMessWater = HOSTEL_MESS_WATER_PATTERNS.some((re) => re.test(clamped));

  let incidentType: IncidentType = "other";
  let matchedType = true;

  if (isFireOrElectrical) {
    incidentType = "fire_electrical";
  } else if (isMedical) {
    incidentType = "medical";
  } else if (isSexualHarassment) {
    incidentType = "sexual_harassment";
  } else if (isRagging) {
    incidentType = "ragging";
  } else if (isDiscrimination) {
    incidentType = "discrimination";
  } else if (isCyber) {
    incidentType = "cyber";
  } else if (isHarassment) {
    incidentType = "harassment";
  } else if (isTheft) {
    incidentType = "theft";
  } else if (isDamage) {
    incidentType = "damage";
  } else if (isHostelMessWater) {
    incidentType = "hostel_mess_water";
  } else {
    incidentType = "other";
    matchedType = false;
  }

  let severity: SeverityLevel;
  let isUnsure = false;

  if (isCritical) {
    severity = "critical";
  } else if (isHigh || isRagging || isSexualHarassment || isHarassment || isDiscrimination) {
    severity = "high";
  } else if (/\b(stolen|stole|robbery|broken\s+(?:window|glass|door|lock)|damaged|fraud|scam|hacked|leaked|morphed)\b/i.test(clamped)) {
    severity = "medium";
  } else if (isHostelMessWater && !emergencySignal) {
    severity = "low";
  } else if (!matchedType) {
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

  const label = getCategoryLabel(incidentType);
  const reasoningSummary = spam.isSpam
    ? clampStr(
        `Basic screening noted unusual text: ${spam.reason} Saved as unresolved for staff review.`,
        BLUEPRINT_LIMITS.explanationMax
      )
    : isUnsure
    ? clampStr(
        `Automatic keyword check could not clearly categorize this complaint. Routed as ${severity} priority for human review.`,
        BLUEPRINT_LIMITS.explanationMax
      )
    : clampStr(
        `Automatic keyword check categorized this complaint as ${label} (${severity}) at ${location}.`,
        BLUEPRINT_LIMITS.explanationMax
      );

  return {
    incidentType,
    severity,
    location,
    isSpam: spam.isSpam,
    spamReason: clampStr(spam.reason, BLUEPRINT_LIMITS.spamReasonMax),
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
