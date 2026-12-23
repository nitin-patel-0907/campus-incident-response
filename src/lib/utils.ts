import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDateTime(value?: string): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatShortDate(value?: string): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

/**
 * Formats a Date (or ISO string) into a local calendar day key (YYYY-MM-DD),
 * avoiding UTC-vs-local timezone shifts (e.g., IST early-morning reports falling into the prior day).
 */
export function toLocalDateKey(value: Date | string): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatDurationMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) {
    return "Not enough data";
  }
  if (minutes < 1) return "< 1 min";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

/**
 * Converts raw errors (including JSON-serialized Firestore diagnostic errors) into plain, friendly text.
 */
export function formatUserFriendlyError(err: unknown, fallback = "Something went wrong. Please try again."): string {
  if (!err) return fallback;
  const raw = err instanceof Error ? err.message : String(err);
  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  // Never show raw JSON error blobs to users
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
