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
export const INSTITUTION_NAME = "Campus Safety & Vigilance Cell";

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
