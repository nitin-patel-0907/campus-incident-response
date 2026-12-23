import type { FirestoreIncidentRecord } from "@/lib/firebase/types";

const CSV_HEADERS = [
  "ID",
  "Type",
  "Severity",
  "Location",
  "Status",
  "Reported At",
  "Source",
  "Description",
] as const;

export type IncidentCsvRow = Pick<
  FirestoreIncidentRecord,
  "id" | "incidentType" | "severity" | "location" | "status" | "createdAt" | "source" | "description"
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
  if (source === "gemini") return "Automated Review";
  if (source === "heuristic_fallback") return "Basic Safety Check";
  return "";
}

export function buildIncidentsCsv(rows: IncidentCsvRow[]): string {
  const headerLine = CSV_HEADERS.map(escapeCsvCell).join(",");
  const dataLines = rows.map((row) =>
    [
      row.id,
      row.incidentType,
      row.severity,
      row.location,
      row.status,
      row.createdAt,
      formatSourceLabel(row.source),
      row.description,
    ]
      .map(escapeCsvCell)
      .join(",")
  );
  return [headerLine, ...dataLines].join("\n");
}
