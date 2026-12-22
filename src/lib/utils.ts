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

export function formatLabel(value?: string): string {
  if (!value) return "Unknown";
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function severityBadgeClass(severity?: string): string {
  switch ((severity || "").toLowerCase()) {
    case "critical":
    case "urgent":
      return "bg-destructive/15 text-destructive border-destructive/30";
    case "high":
      return "bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/30";
    case "medium":
      return "bg-warning/15 text-amber-700 dark:text-amber-300 border-warning/30";
    case "low":
      return "bg-success/15 text-emerald-700 dark:text-emerald-400 border-success/30";
    default:
      return "bg-muted text-muted-foreground border-border";
  }
}

export function statusBadgeClass(status?: string): string {
  switch ((status || "").toLowerCase()) {
    case "resolved":
    case "completed":
    case "compliant":
    case "success":
      return "bg-success/15 text-emerald-700 dark:text-emerald-400 border-success/30";
    case "unresolved":
    case "pending":
    case "pending_review":
      return "bg-warning/15 text-amber-700 dark:text-amber-300 border-warning/30";
    case "in_progress":
    case "in_review":
      return "bg-primary/15 text-primary border-primary/30";
    case "escalated":
    case "spam":
    case "error":
      return "bg-destructive/15 text-destructive border-destructive/30";
    default:
      return "bg-muted text-muted-foreground border-border";
  }
}
