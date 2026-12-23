import type { FirestoreIncidentRecord } from "@/lib/firebase/types";
import { formatDateTime } from "@/lib/utils/cn";

const CSV_HEADERS = [
  "Complaint ID",
  "Category",
  "Severity",
  "Priority",
  "Campus Location",
  "Submission Date (IST)",
  "Reporter Type",
  "AI Classification Source",
  "Status",
  "Description",
] as const;

export type IncidentCsvRow = Pick<
  FirestoreIncidentRecord,
  | "id"
  | "incidentType"
  | "severity"
  | "priority"
  | "location"
  | "status"
  | "anonymous"
  | "createdAt"
  | "source"
  | "description"
>;

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function neutralizeFormulaCell(str: string): string {
  if (FORMULA_PREFIX_RE.test(str)) {
    return `'${str}`;
  }
  return str;
}

function escapeCsvCell(value: unknown): string {
  const raw = value == null ? "" : String(value);
  const str = neutralizeFormulaCell(raw);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatSourceLabel(source?: IncidentCsvRow["source"]): string {
  if (source === "gemini") return "Gemini AI";
  if (source === "heuristic_fallback") return "Heuristic Fallback";
  return "Unknown";
}

function formatReporterType(anonymous?: boolean): string {
  return anonymous ? "Anonymous" : "Identified";
}

export function buildIncidentsCsv(rows: IncidentCsvRow[]): string {
  const headerLine = CSV_HEADERS.map(escapeCsvCell).join(",");
  const dataLines = rows.map((row) =>
    [
      row.id,
      row.incidentType,
      row.severity,
      row.priority || row.severity,
      row.location,
      row.createdAt ? formatDateTime(row.createdAt) : "",
      formatReporterType(row.anonymous),
      formatSourceLabel(row.source),
      row.status,
      row.description,
    ]
      .map(escapeCsvCell)
      .join(",")
  );
  return [headerLine, ...dataLines].join("\n");
}
