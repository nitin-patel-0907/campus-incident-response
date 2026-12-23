import { describe, expect, it } from "vitest";
import {
  formatDurationMinutes,
  formatUserFriendlyError,
  toLocalDateKey,
} from "@/lib/utils/cn";
import { buildDashboardAnalyticsFromIncidents } from "@/lib/firebase/analyticsRepository";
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
    location: "Main Library",
    description: "Test report",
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

  it("returns 'Not enough data' when duration is null", () => {
    expect(formatDurationMinutes(null)).toBe("Not enough data");
    expect(formatDurationMinutes(undefined)).toBe("Not enough data");
    expect(formatDurationMinutes(42)).toBe("42 min");
    expect(formatDurationMinutes(125)).toBe("2h 5m");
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
});
