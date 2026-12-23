import { describe, expect, it } from "vitest";
import { buildIncidentsCsv, type IncidentCsvRow } from "@/lib/csvExport";

describe("buildIncidentsCsv", () => {
  it("returns only the header row when given an empty array", () => {
    const csv = buildIncidentsCsv([]);
    expect(csv).toBe("ID,Type,Severity,Location,Status,Reported At,Source,Description");
  });

  it("formats rows with expected columns and source labels", () => {
    const rows: IncidentCsvRow[] = [
      {
        id: "INC-001",
        incidentType: "theft",
        severity: "medium",
        location: "Main Library",
        status: "unresolved",
        createdAt: "2026-12-22T10:00:00.000Z",
        source: "gemini",
        description: "Laptop missing from desk",
      },
      {
        id: "INC-002",
        incidentType: "safety",
        severity: "low",
        location: "North Deck",
        status: "resolved",
        createdAt: "2026-12-22T11:00:00.000Z",
        source: "heuristic_fallback",
        description: "Flickering light fixture",
      },
      {
        id: "INC-003",
        incidentType: "medical",
        severity: "high",
        location: "Science Hall",
        status: "unresolved",
        createdAt: "2026-12-22T12:00:00.000Z",
        source: undefined,
        description: "Minor fall on stairs",
      },
    ];

    const lines = buildIncidentsCsv(rows).split("\n");
    expect(lines).toHaveLength(4);
    expect(lines[1]).toBe(
      "INC-001,theft,medium,Main Library,unresolved,2026-12-22T10:00:00.000Z,Gemini AI,Laptop missing from desk"
    );
    expect(lines[2]).toBe(
      "INC-002,safety,low,North Deck,resolved,2026-12-22T11:00:00.000Z,Heuristic Fallback,Flickering light fixture"
    );
    expect(lines[3]).toBe(
      "INC-003,medical,high,Science Hall,unresolved,2026-12-22T12:00:00.000Z,,Minor fall on stairs"
    );
  });

  it("properly escapes commas, double quotes, and newlines", () => {
    const rows: IncidentCsvRow[] = [
      {
        id: "INC-004",
        incidentType: "harassment",
        severity: "high",
        location: "Hall A, Floor 2",
        status: "unresolved",
        createdAt: "2026-12-22T13:00:00.000Z",
        source: "gemini",
        description: 'Reported "loud shouting"\nnear the east entrance, witnesses present.',
      },
    ];

    const csv = buildIncidentsCsv(rows);
    expect(csv).toBe(
      [
        "ID,Type,Severity,Location,Status,Reported At,Source,Description",
        'INC-004,harassment,high,"Hall A, Floor 2",unresolved,2026-12-22T13:00:00.000Z,Gemini AI,"Reported ""loud shouting""\nnear the east entrance, witnesses present."',
      ].join("\n")
    );
  });
});
