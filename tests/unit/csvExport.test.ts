import { describe, expect, it } from "vitest";
import { buildIncidentsCsv, type IncidentCsvRow } from "@/lib/utils/csvExport";

describe("buildIncidentsCsv", () => {
  it("returns only the header row when given an empty array", () => {
    const csv = buildIncidentsCsv([]);
    expect(csv).toBe("ID,Type,Severity,Location,Status,Reported At,Source,Description");
  });

  it("formats rows with expected columns and plain source labels", () => {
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
      "INC-001,theft,medium,Main Library,unresolved,2026-12-22T10:00:00.000Z,Automated Review,Laptop missing from desk"
    );
    expect(lines[2]).toBe(
      "INC-002,safety,low,North Deck,resolved,2026-12-22T11:00:00.000Z,Basic Safety Check,Flickering light fixture"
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
        'INC-004,harassment,high,"Hall A, Floor 2",unresolved,2026-12-22T13:00:00.000Z,Automated Review,"Reported ""loud shouting""\nnear the east entrance, witnesses present."',
      ].join("\n")
    );
  });

  it("neutralizes spreadsheet formula-injection prefixes (=, +, -, @, tab, CR)", () => {
    const rows: IncidentCsvRow[] = [
      {
        id: "INC-005",
        incidentType: "safety",
        severity: "low",
        location: '=HYPERLINK("http://evil.example","click")',
        status: "unresolved",
        createdAt: "2026-12-22T14:00:00.000Z",
        source: "gemini",
        description: "+1+1",
      },
      {
        id: "INC-006",
        incidentType: "other",
        severity: "medium",
        location: "@SUM(A1:A5)",
        status: "unresolved",
        createdAt: "2026-12-22T15:00:00.000Z",
        source: "heuristic_fallback",
        description: "-2+3",
      },
      {
        id: "INC-007",
        incidentType: "other",
        severity: "medium",
        location: "\tcmd|' /C calc'!A0",
        status: "unresolved",
        createdAt: "2026-12-22T16:00:00.000Z",
        source: undefined,
        description: "\r=1+1",
      },
    ];

    const csv = buildIncidentsCsv(rows);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain(",'+1+1");
    expect(csv).toContain(",'@SUM(A1:A5)");
    expect(csv).toContain(",'-2+3");
    expect(csv).toContain("'\tcmd");
    expect(csv).toContain('"\'\r=1+1"');
  });
});
