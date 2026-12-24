import { CAMPUS_TIMEZONE } from "@/lib/config/campusConfig";

export const COMPLAINT_ID_RE = /^CIR-[0-9]{4}-[0-9]{6}$/;
export const COUNTER_YEAR_RE = /^[0-9]{4}$/;
export const MAX_COMPLAINT_SEQUENCE = 999_999;

/**
 * Returns the 4-digit calendar year in Asia/Kolkata (IST) for complaint ID generation.
 */
export function getIstYear(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: CAMPUS_TIMEZONE,
    year: "numeric",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value || String(date.getUTCFullYear());
  if (!COUNTER_YEAR_RE.test(year)) {
    throw new Error("Unable to determine IST year for complaint ID.");
  }
  return year;
}

/**
 * Formats a sequential complaint ID as CIR-YYYY-000001.
 */
export function formatComplaintId(year: string, sequence: number): string {
  if (!COUNTER_YEAR_RE.test(year)) {
    throw new Error(`Invalid counter year: ${year}`);
  }
  if (!Number.isInteger(sequence) || sequence < 1 || sequence > MAX_COMPLAINT_SEQUENCE) {
    throw new Error(`Invalid complaint sequence number: ${sequence}`);
  }
  return `CIR-${year}-${String(sequence).padStart(6, "0")}`;
}

/**
 * Extracts the 4-digit year segment from a CIR-YYYY-000001 complaint ID.
 */
export function parseComplaintIdYear(incidentId: string): string | null {
  if (!COMPLAINT_ID_RE.test(incidentId)) return null;
  return incidentId.slice(4, 8);
}

/**
 * Mirrors the Firestore security rule invariant for counters/{year}.
 */
export function isValidCounterTransition(params: {
  year: string;
  previousLast: number | null;
  nextLast: number;
  nextIncidentId: string;
}): boolean {
  const { year, previousLast, nextLast, nextIncidentId } = params;
  if (!COUNTER_YEAR_RE.test(year)) return false;
  if (!Number.isInteger(nextLast) || nextLast < 1 || nextLast > MAX_COMPLAINT_SEQUENCE) {
    return false;
  }
  const expectedNext = previousLast === null ? 1 : previousLast + 1;
  if (nextLast !== expectedNext) return false;
  if (!COMPLAINT_ID_RE.test(nextIncidentId)) return false;
  return nextIncidentId === formatComplaintId(year, nextLast);
}
