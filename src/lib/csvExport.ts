import type { FirestoreIncidentRecord } from "@/lib/firestoreStore";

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

function escapeCsvCell(value: unknown): string {
  const str = value == null ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatSourceLabel(source?: IncidentCsvRow["source"]): string {
  if (source === "gemini") return "Gemini AI";
  if (source === "heuristic_fallback") return "Heuristic Fallback";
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
