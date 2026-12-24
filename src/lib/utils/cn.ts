import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

import { CAMPUS_TIMEZONE } from "@/lib/config/campusConfig";

const SHORT_MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

function getIstParts(date: Date): {
  day: string;
  monthIndex: number;
  year: string;
  hour: string;
  minute: string;
} {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: CAMPUS_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value || "00";
  const monthRaw = Number.parseInt(pick("month"), 10);
  const hourRaw = pick("hour");
  return {
    day: pick("day"),
    monthIndex: Number.isFinite(monthRaw) ? Math.min(11, Math.max(0, monthRaw - 1)) : 0,
    year: pick("year"),
    hour: hourRaw === "24" ? "00" : hourRaw,
    minute: pick("minute"),
  };
}

/**
 * Formats an ISO timestamp as `24 Dec 2026, 3:30 PM IST` in Asia/Kolkata timezone.
 */
export function formatDateTime(value?: string): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const p = getIstParts(date);
  const hour24 = Number.parseInt(p.hour, 10);
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const dayNum = Number.parseInt(p.day, 10);
  return `${dayNum} ${SHORT_MONTHS[p.monthIndex]} ${p.year}, ${hour12}:${p.minute} ${suffix} IST`;
}

/**
 * Formats an ISO timestamp as `DD MMM YYYY` in Asia/Kolkata timezone.
 */
export function formatShortDate(value?: string): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const p = getIstParts(date);
  return `${p.day} ${SHORT_MONTHS[p.monthIndex]} ${p.year}`;
}

/**
 * Formats a Date (or ISO string) into an Asia/Kolkata (IST) calendar day key (YYYY-MM-DD).
 */
export function toIstDateKey(value: Date | string): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const p = getIstParts(d);
  return `${p.year}-${String(p.monthIndex + 1).padStart(2, "0")}-${p.day}`;
}

/**
 * Formats a Date (or ISO string) into a local calendar day key (YYYY-MM-DD),
 * avoiding UTC-vs-local timezone shifts.
 */
export function toLocalDateKey(value: Date | string): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function computeMedian(values: number[]): number | null {
  const finite = values.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (finite.length === 0) return null;
  const mid = Math.floor(finite.length / 2);
  return finite.length % 2 === 1 ? finite[mid] : (finite[mid - 1] + finite[mid]) / 2;
}

export function formatDurationMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) {
    return "Not enough data";
  }
  if (minutes < 1) return "< 1 min";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (hours < 24) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

/**
 * Converts raw errors (including JSON-serialized Firestore diagnostic errors) into plain, friendly text.
 */
export function formatUserFriendlyError(
  err: unknown,
  fallback = "Something went wrong. Please try again."
): string {
  if (!err) return fallback;
  const raw = err instanceof Error ? err.message : String(err);
  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: string };
      const inner = (parsed.error || "").toLowerCase();
      if (inner.includes("permission") || inner.includes("insufficient")) {
        return "You do not have permission to view or update this record.";
      }
      if (inner.includes("offline") || inner.includes("unavailable") || inner.includes("network")) {
        return "Unable to reach the service right now. Check your internet connection and try again.";
      }
      if (inner.includes("quota")) {
        return "Daily database limit reached. Please try again tomorrow.";
      }
      return fallback;
    } catch {
      return fallback;
    }
  }

  const lower = trimmed.toLowerCase();
  if (lower.includes("missing or insufficient permissions") || lower.includes("permission-denied")) {
    return "You do not have permission to perform this action.";
  }
  if (lower.includes("quota exceeded")) {
    return "Daily database limit reached. Please try again tomorrow.";
  }
  if (lower.includes("offline") || lower.includes("failed to fetch") || lower.includes("network")) {
    return "Connection issue. Please check your internet and try again.";
  }
  return trimmed.length > 220 ? fallback : trimmed;
}

export function formatLabel(value?: string): string {
  if (!value) return "Unknown";
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Semantic warm chart palette — strictly zero blue/cyan/navy/purple */
export const CHART_PALETTE = {
  burntOrange: "#C65D35",
  mutedOlive: "#85876A",
  sageGreen: "#4F7A5D",
  amber: "#B87A1E",
  deepRed: "#A6322B",
  warmTaupe: "#9E8B76",
  terracottaSoft: "#D98A68",
  warmBeige: "#D6CBB8",
} as const;

export const CHART_SERIES_COLORS = [
  CHART_PALETTE.burntOrange,
  CHART_PALETTE.mutedOlive,
  CHART_PALETTE.amber,
  CHART_PALETTE.sageGreen,
  CHART_PALETTE.deepRed,
  CHART_PALETTE.warmTaupe,
];

export function severityColorHex(severity?: string): string {
  switch ((severity || "").toLowerCase()) {
    case "critical":
    case "urgent":
      return CHART_PALETTE.deepRed;
    case "high":
      return CHART_PALETTE.burntOrange;
    case "medium":
      return CHART_PALETTE.amber;
    case "low":
      return CHART_PALETTE.mutedOlive;
    default:
      return CHART_PALETTE.warmTaupe;
  }
}

export function severityBadgeClass(severity?: string): string {
  switch ((severity || "").toLowerCase()) {
    case "critical":
    case "urgent":
      return "bg-[#A6322B]/10 text-[#8F2822] dark:bg-[#D15A52]/18 dark:text-[#F09A94] border-[#A6322B]/25 dark:border-[#D15A52]/35";
    case "high":
      return "bg-[#C65D35]/12 text-[#9E4320] dark:bg-[#D97349]/18 dark:text-[#F2AE8F] border-[#C65D35]/28 dark:border-[#D97349]/35";
    case "medium":
      return "bg-[#B87A1E]/12 text-[#8C5B12] dark:bg-[#D99B3B]/18 dark:text-[#F2C882] border-[#B87A1E]/28 dark:border-[#D99B3B]/35";
    case "low":
      return "bg-[#85876A]/14 text-[#5A5C45] dark:bg-[#9E9F82]/20 dark:text-[#D5D6C3] border-[#85876A]/30 dark:border-[#9E9F82]/35";
    default:
      return "bg-muted text-muted-foreground border-border";
  }
}

export function statusBadgeClass(status?: string): string {
  switch ((status || "").toLowerCase()) {
    case "resolved":
    case "completed":
    case "compliant":
    case "active":
    case "enabled":
    case "success":
      return "bg-[#4F7A5D]/12 text-[#3A5D46] dark:bg-[#6E9C7D]/20 dark:text-[#B4D8BF] border-[#4F7A5D]/28 dark:border-[#6E9C7D]/35";
    case "unresolved":
    case "pending":
    case "awaiting_info":
    case "pending_review":
      return "bg-[#B87A1E]/12 text-[#8C5B12] dark:bg-[#D99B3B]/18 dark:text-[#F2C882] border-[#B87A1E]/28 dark:border-[#D99B3B]/35";
    case "in_progress":
    case "in_review":
      return "bg-[#C65D35]/12 text-[#9E4320] dark:bg-[#D97349]/18 dark:text-[#F2AE8F] border-[#C65D35]/28 dark:border-[#D97349]/35";
    case "escalated":
    case "spam":
    case "error":
      return "bg-[#A6322B]/10 text-[#8F2822] dark:bg-[#D15A52]/18 dark:text-[#F09A94] border-[#A6322B]/25 dark:border-[#D15A52]/35";
    default:
      return "bg-muted text-muted-foreground border-border";
  }
}
