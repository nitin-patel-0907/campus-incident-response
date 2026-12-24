import { describe, expect, it } from "vitest";
import {
  computeMedian,
  formatDateTime,
  formatDurationMinutes,
  formatShortDate,
  formatUserFriendlyError,
  toIstDateKey,
  toLocalDateKey,
} from "@/lib/utils/cn";
import {
  buildDashboardAnalyticsFromIncidents,
  buildInsightsFromIncidents,
} from "@/lib/firebase/analyticsRepository";
import { applyClientIncidentFilters } from "@/lib/firebase/incidentRepository";
import type { FirestoreIncidentRecord } from "@/lib/firebase/types";

function makeIncident(overrides: Partial<FirestoreIncidentRecord>): FirestoreIncidentRecord {
  const iso = new Date().toISOString();
  return {
    id: "INC-TEST-1",
    incident_id: "INC-TEST-1",
    incidentId: "INC-TEST-1",
    ownerId: "user-1",
    incident_type: "safety",
    incidentType: "safety",
    severity: "medium",
    priority: "medium",
    location: "Central Library",
    description: "Test complaint",
    status: "unresolved",
    anonymous: true,
    confidence_score: null,
    confidenceScore: null,
    humanReviewRequired: false,
    reviewReasons: [],
    reviewExplanation: "",
    immediateActions: [],
    resolutionReason: "",
    source: "heuristic_fallback",
    mediaAttachments: [],
    created_at: iso,
    createdAt: iso,
    updatedAt: iso,
    ...overrides,
  };
}

describe("honest analytics and helper utilities", () => {
  it("formats local calendar date keys without UTC offset drift", () => {
    const localDate = new Date(2026, 0, 15, 0, 30, 0);
    expect(toLocalDateKey(localDate)).toBe("2026-01-15");
  });

  it("formats dates in DD MMM YYYY and Asia/Kolkata (IST)", () => {
    expect(formatShortDate("2026-12-22T20:00:00.000Z")).toBe("23 Dec 2026");
    expect(formatDateTime("2026-12-22T20:00:00.000Z")).toBe("23 Dec 2026, 1:30 AM IST");
    expect(toIstDateKey("2026-12-22T20:00:00.000Z")).toBe("2026-12-23");
  });

  it("computes median accurately and handles empty arrays", () => {
    expect(computeMedian([])).toBeNull();
    expect(computeMedian([30, 10, 20])).toBe(20);
    expect(computeMedian([10, 20, 30, 100])).toBe(25);
  });

  it("returns 'Not enough data' when duration is null", () => {
    expect(formatDurationMinutes(null)).toBe("Not enough data");
    expect(formatDurationMinutes(undefined)).toBe("Not enough data");
    expect(formatDurationMinutes(42)).toBe("42 min");
    expect(formatDurationMinutes(125)).toBe("2h 5m");
    expect(formatDurationMinutes(1500)).toBe("1d 1h");
  });

  it("strips raw JSON Firestore errors into friendly messages", () => {
    const raw = JSON.stringify({ error: "Missing or insufficient permissions.", path: "incidents" });
    expect(formatUserFriendlyError(new Error(raw))).toBe(
      "You do not have permission to view or update this record."
    );
  });

  it("never fabricates confidence or resolution time when uncomputable", () => {
    const fallbackInc = makeIncident({ id: "INC-1", source: "heuristic_fallback", confidenceScore: null });
    const result = buildDashboardAnalyticsFromIncidents([fallbackInc], 1, []);
    expect(result.stats.avg_confidence_score).toBeNull();
    expect(result.stats.avg_resolution_time_minutes).toBeNull();
    expect(result.stats.median_resolution_time_minutes).toBeNull();
    expect(result.trends.confidence_change).toBe("Not enough data");
  });

  it("computes real average confidence (Gemini only) and resolution time", () => {
    const created = new Date(Date.now() - 30 * 60000).toISOString();
    const resolved = new Date().toISOString();
    const result = buildDashboardAnalyticsFromIncidents(
      [
        makeIncident({
          id: "INC-AI",
          source: "gemini",
          confidenceScore: 80,
          status: "resolved",
          createdAt: created,
          created_at: created,
          resolvedAt: resolved,
        }),
        makeIncident({
          id: "INC-HEUR",
          source: "heuristic_fallback",
          confidenceScore: 99,
          status: "unresolved",
        }),
      ],
      2,
      []
    );
    expect(result.stats.gemini_scored_count).toBe(1);
    expect(result.stats.avg_confidence_score).toBe(80);
    expect(result.stats.avg_resolution_time_minutes).toBeGreaterThanOrEqual(29);
    expect(result.stats.avg_resolution_time_minutes).toBeLessThanOrEqual(31);
  });

  it("excludes spam records from active incident counts", () => {
    const result = buildDashboardAnalyticsFromIncidents(
      [
        makeIncident({ id: "INC-OPEN", status: "unresolved" }),
        makeIncident({ id: "INC-SPAM", status: "spam" }),
      ],
      2,
      []
    );
    expect(result.stats.total_incidents).toBe(1);
    expect(result.stats.total_stored_count).toBe(2);
  });

  it("excludes sample records by default in applyClientIncidentFilters", () => {
    const rows = [
      makeIncident({ id: "REAL-1", isSampleData: false }),
      makeIncident({ id: "SEED-1", isSampleData: true }),
    ];
    const excluded = applyClientIncidentFilters(rows, { includeSampleData: false });
    expect(excluded.filtered.map((r) => r.id)).toEqual(["REAL-1"]);
    expect(excluded.sampleExcludedCount).toBe(1);

    const included = applyClientIncidentFilters(rows, { includeSampleData: true });
    expect(included.filtered).toHaveLength(2);
    expect(included.sampleExcludedCount).toBe(0);
  });

  it("builds all 8 Insights datasets including ageing buckets and median resolution time", () => {
    const nowMs = new Date("2026-12-23T10:00:00.000Z").getTime();
    const rows: FirestoreIncidentRecord[] = [
      makeIncident({
        id: "R1",
        status: "resolved",
        source: "gemini",
        confidenceScore: 90,
        incidentType: "theft",
        location: "Central Library",
        createdAt: "2026-12-22T08:00:00.000Z",
        resolvedAt: "2026-12-22T08:30:00.000Z", // 30m
      }),
      makeIncident({
        id: "R2",
        status: "resolved",
        source: "heuristic_fallback",
        incidentType: "maintenance",
        location: "Hostel Mess",
        createdAt: "2026-12-20T08:00:00.000Z",
        resolvedAt: "2026-12-20T12:00:00.000Z", // 240m
      }),
      makeIncident({
        id: "O1",
        status: "unresolved",
        source: "gemini",
        confidenceScore: 70,
        incidentType: "medical",
        location: "Academic Block A",
        createdAt: "2026-12-22T00:00:00.000Z", // 34h old -> 1-3 days
      }),
      makeIncident({
        id: "S1",
        status: "spam",
        source: "heuristic_fallback",
        createdAt: "2026-12-21T00:00:00.000Z",
      }),
    ];

    const insights = buildInsightsFromIncidents({
      rows,
      totalDatabaseCount: 5,
      sampleExcludedCount: 1,
      truncated: false,
      indexFallbackUsed: false,
      includeSampleData: false,
      nowMs,
    });

    expect(insights.counts.total_stored).toBe(5);
    expect(insights.counts.sample_excluded_count).toBe(1);
    expect(insights.counts.analyzed_sample).toBe(3);
    expect(insights.counts.spam_moderated).toBe(1);
    expect(insights.metrics.median_resolution_time_minutes).toBe(135);
    expect(insights.metrics.avg_resolution_time_minutes).toBe(135);
    expect(insights.metrics.avg_gemini_confidence_pct).toBe(80);
    expect(insights.trends.daily.length).toBe(2);
    expect(insights.trends.daily.map((d) => d.key)).toEqual(["2026-12-20", "2026-12-22"]);
    expect(insights.trends.weekly.length).toBeGreaterThanOrEqual(1);
    expect(insights.trends.monthly.length).toBe(1);
    expect(insights.trends.ageing[1].count).toBe(1); // 1-3 days bucket
    expect(insights.trends.resolution_buckets[0].count).toBe(1); // < 1 hr
    expect(insights.trends.resolution_buckets[1].count).toBe(1); // 1-6 hrs
    expect(insights.trends.classification_sources.find((s) => s.name === "Gemini AI")?.count).toBe(2);
    expect(insights.trends.classification_sources.find((s) => s.name === "Heuristic Fallback")?.count).toBe(1);
  });
});
