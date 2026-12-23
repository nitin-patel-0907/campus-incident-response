export const DEFAULT_CAMPUS_LOCATIONS = [
  "Academic Block A",
  "Academic Block B",
  "Department Block",
  "Central Library",
  "Boys Hostel",
  "Girls Hostel",
  "Hostel Mess",
  "Canteen",
  "Campus Health Centre",
  "Campus Security / Main Gate",
  "Administrative Block",
  "Auditorium",
  "Sports Complex",
  "Parking Area",
] as const;

export const CAMPUS_TIMEZONE = "Asia/Kolkata";
export const CAMPUS_LOCALE = "en-IN";

function resolveInstitutionName(): string {
  const raw = import.meta.env.VITE_INSTITUTION_NAME;
  if (typeof raw === "string" && raw.trim().length >= 2) {
    return raw.trim().slice(0, 120);
  }
  return "Campus Safety & Vigilance Cell";
}

function resolveReviewTargetHours(): number {
  const raw = Number(import.meta.env.VITE_REVIEW_TARGET_HOURS);
  if (Number.isFinite(raw) && raw >= 1 && raw <= 720) {
    return Math.round(raw);
  }
  return 24;
}

export const INSTITUTION_NAME: string = resolveInstitutionName();
export const REVIEW_TARGET_HOURS: number = resolveReviewTargetHours();

/**
 * Per-priority institutional review targets derived from REVIEW_TARGET_HOURS.
 * Urgent/critical targets are shorter (min 2h, capped at 25% of default target),
 * High targets are 50% of default target (min 4h).
 */
export function getReviewTargetHoursForPriority(priority?: string): number {
  switch ((priority || "").toLowerCase()) {
    case "critical":
    case "urgent":
      return Math.max(2, Math.round(REVIEW_TARGET_HOURS * 0.25));
    case "high":
      return Math.max(4, Math.round(REVIEW_TARGET_HOURS * 0.5));
    case "medium":
      return REVIEW_TARGET_HOURS;
    case "low":
      return Math.round(REVIEW_TARGET_HOURS * 2);
    default:
      return REVIEW_TARGET_HOURS;
  }
}

/**
 * Reads optional comma-separated campus locations from VITE_CAMPUS_LOCATIONS.
 * Falls back to institutional defaults if unset or empty.
 */
function resolveCampusLocations(): string[] {
  const raw = import.meta.env.VITE_CAMPUS_LOCATIONS;
  if (typeof raw === "string" && raw.trim().length > 0) {
    const parsed = raw
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item.length >= 2 && item.length <= 160);
    if (parsed.length > 0) {
      return Array.from(new Set(parsed));
    }
  }
  return [...DEFAULT_CAMPUS_LOCATIONS];
}

export const CAMPUS_LOCATIONS: string[] = resolveCampusLocations();
