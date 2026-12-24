import { describe, expect, it } from "vitest";
import { buildIncidentsCsv, type IncidentCsvRow } from "@/lib/utils/csvExport";

const EXPECTED_HEADER =
  "Complaint ID,Category,Severity,Priority,Campus Location,Submission Date (IST),Reporter Type,AI Classification Source,Status,Description";

describe("buildIncidentsCsv", () => {
  it("returns only the institutional header row when given an empty array", () => {
    const csv = buildIncidentsCsv([]);
    expect(csv).toBe(EXPECTED_HEADER);
  });

  it("formats rows with institutional columns, IST date formatting, reporter type, and source labels", () => {
    const rows: IncidentCsvRow[] = [
      {
        id: "INC-001",
        incidentType: "theft",
        severity: "medium",
        priority: "high",
        location: "Central Library",
        status: "unresolved",
        anonymous: false,
        createdAt: "2026-12-22T10:00:00.000Z", // 15:30 IST
        source: "gemini",
        description: "Laptop missing from desk",
      },
      {
        id: "INC-002",
        incidentType: "safety",
        severity: "low",
        priority: "low",
        location: "Parking Area",
        status: "resolved",
        anonymous: true,
        createdAt: "2026-12-22T11:00:00.000Z", // 16:30 IST
        source: "heuristic_fallback",
        description: "Flickering light fixture",
      },
      {
        id: "INC-003",
        incidentType: "medical",
        severity: "high",
        priority: "high",
        location: "Academic Block A",
        status: "unresolved",
        anonymous: false,
        createdAt: "2026-12-22T12:00:00.000Z", // 17:30 IST
        source: undefined,
        description: "Minor fall on stairs",
      },
    ];

    const lines = buildIncidentsCsv(rows).split("\n");
    expect(lines).toHaveLength(4);
    expect(lines[1]).toBe(
      'INC-001,theft,medium,high,Central Library,"22 Dec 2026, 3:30 PM IST",Identified,Gemini AI,unresolved,Laptop missing from desk'
    );
    expect(lines[2]).toBe(
      'INC-002,safety,low,low,Parking Area,"22 Dec 2026, 4:30 PM IST",Anonymous,Heuristic Fallback,resolved,Flickering light fixture'
    );
    expect(lines[3]).toBe(
      'INC-003,medical,high,high,Academic Block A,"22 Dec 2026, 5:30 PM IST",Identified,Unknown,unresolved,Minor fall on stairs'
    );
  });

  it("properly escapes commas, double quotes, and newlines", () => {
    const rows: IncidentCsvRow[] = [
      {
        id: "INC-004",
        incidentType: "harassment",
        severity: "high",
        priority: "high",
        location: "Boys Hostel, Floor 2",
        status: "unresolved",
        anonymous: true,
        createdAt: "2026-12-22T13:00:00.000Z",
        source: "gemini",
        description: 'Reported "loud shouting"\nnear the east entrance, witnesses present.',
      },
    ];

    const csv = buildIncidentsCsv(rows);
    expect(csv).toBe(
      [
        EXPECTED_HEADER,
        'INC-004,harassment,high,high,"Boys Hostel, Floor 2","22 Dec 2026, 6:30 PM IST",Anonymous,Gemini AI,unresolved,"Reported ""loud shouting""\nnear the east entrance, witnesses present."',
      ].join("\n")
    );
  });

  it("neutralizes spreadsheet formula-injection prefixes (=, +, -, @, tab, CR)", () => {
    const rows: IncidentCsvRow[] = [
      {
        id: "INC-005",
        incidentType: "safety",
        severity: "low",
        priority: "low",
        location: '=HYPERLINK("http://evil.example","click")',
        status: "unresolved",
        anonymous: true,
        createdAt: "2026-12-22T14:00:00.000Z",
        source: "gemini",
        description: "+1+1",
      },
      {
        id: "INC-006",
        incidentType: "other",
        severity: "medium",
        priority: "medium",
        location: "@SUM(A1:A5)",
        status: "unresolved",
        anonymous: false,
        createdAt: "2026-12-22T15:00:00.000Z",
        source: "heuristic_fallback",
        description: "-2+3",
      },
      {
        id: "INC-007",
        incidentType: "other",
        severity: "medium",
        priority: "medium",
        location: "\tcmd|' /C calc'!A0",
        status: "unresolved",
        anonymous: false,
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
