import { describe, expect, it } from "vitest";
import { computeKpiCountsFromTotalsAndSamples } from "@/lib/firebase/incidentRepository";
import {
  computeReviewAgeing,
  sortReviewQueuePriorityFirst,
} from "@/lib/firebase/reviewRepository";
import type { FirestoreReviewItem } from "@/lib/firebase/types";

function makeReviewItem(overrides: Partial<FirestoreReviewItem>): FirestoreReviewItem {
  const iso = "2026-12-20T08:00:00.000Z";
  return {
    incident_id: "INC-REV-1",
    incidentId: "INC-REV-1",
    ownerId: "user-1",
    status: "pending",
    priority: "medium",
    incidentType: "safety",
    location: "Academic Block A",
    descriptionSummary: "Sample summary",
    explanation: "Manual review required",
    reasons: ["low_confidence"],
    created_at: iso,
    updatedAt: iso,
    ...overrides,
  };
}

describe("review queue sorting and ageing", () => {
  it("sorts Urgent -> High -> Medium -> Low, oldest waiting first within each priority", () => {
    const items = [
      makeReviewItem({ incident_id: "low-new", priority: "low", created_at: "2026-12-22T10:00:00.000Z" }),
      makeReviewItem({ incident_id: "high-new", priority: "high", created_at: "2026-12-22T09:00:00.000Z" }),
      makeReviewItem({ incident_id: "urgent-new", priority: "urgent", created_at: "2026-12-22T08:00:00.000Z" }),
      makeReviewItem({ incident_id: "urgent-old", priority: "urgent", created_at: "2026-12-21T08:00:00.000Z" }),
      makeReviewItem({ incident_id: "med-old", priority: "medium", created_at: "2026-12-20T08:00:00.000Z" }),
      makeReviewItem({ incident_id: "high-old", priority: "high", created_at: "2026-12-20T07:00:00.000Z" }),
      makeReviewItem({ incident_id: "low-old", priority: "low", created_at: "2026-12-19T08:00:00.000Z" }),
    ];

    const sorted = sortReviewQueuePriorityFirst(items);
    expect(sorted.map((item) => item.incident_id)).toEqual([
      "urgent-old",
      "urgent-new",
      "high-old",
      "high-new",
      "med-old",
      "low-old",
      "low-new",
    ]);
  });

  it("computes ageing duration and overdue status accurately for open vs completed reviews", () => {
    const now = new Date("2026-12-23T10:00:00.000Z").getTime();

    // 14h waiting (> 6h default urgent target)
    const ageingUrgent = computeReviewAgeing(
      "2026-12-22T20:00:00.000Z",
      "pending",
      "urgent",
      now
    );
    expect(ageingUrgent.isOverdue).toBe(true);
    expect(ageingUrgent.label).toBe("14h");
    expect(ageingUrgent.targetHours).toBe(6);

    // 4h waiting (< 24h medium target)
    const ageingFresh = computeReviewAgeing(
      "2026-12-23T06:00:00.000Z",
      "in_review",
      "medium",
      now
    );
    expect(ageingFresh.isOverdue).toBe(false);
    expect(ageingFresh.label).toBe("4h");

    // 4h waiting with configurable overrideTargetHours=2 -> overdue
    const ageingCustomTarget = computeReviewAgeing(
      "2026-12-23T06:00:00.000Z",
      "in_review",
      "medium",
      now,
      2
    );
    expect(ageingCustomTarget.isOverdue).toBe(true);
    expect(ageingCustomTarget.targetHours).toBe(2);

    // Days old, but completed -> never overdue
    const ageingCompleted = computeReviewAgeing(
      "2026-12-10T06:00:00.000Z",
      "completed",
      "urgent",
      now
    );
    expect(ageingCompleted.isOverdue).toBe(false);
  });
});

describe("admin KPI sample exclusion math", () => {
  it("excludes sample complaints by default via exact subtraction and preserves sample count", () => {
    const excluded = computeKpiCountsFromTotalsAndSamples({
      rawTotals: {
        total: 100,
        pending: 40,
        highCritical: 25,
        underHumanReview: 12,
        resolved: 60,
        spam: 8,
      },
      sampleBreakdown: {
        total: 14,
        pending: 6,
        highCritical: 5,
        openReview: 2,
        resolved: 8,
        spam: 1,
      },
      includeSampleData: false,
    });

    expect(excluded).toEqual({
      totalComplaints: 86,
      pendingComplaints: 34,
      highCriticalComplaints: 20,
      underHumanReview: 10,
      resolvedComplaints: 52,
      spamComplaints: 7,
      sampleComplaintsCount: 14,
      includeSampleData: false,
    });
  });

  it("includes sample complaints when requested and clamps negative drift to zero", () => {
    const included = computeKpiCountsFromTotalsAndSamples({
      rawTotals: {
        total: 10,
        pending: 4,
        highCritical: 3,
        underHumanReview: 2,
        resolved: 6,
        spam: 1,
      },
      sampleBreakdown: {
        total: 4,
        pending: 2,
        highCritical: 1,
        openReview: 1,
        resolved: 2,
        spam: 0,
      },
      includeSampleData: true,
    });

    expect(included.totalComplaints).toBe(10);
    expect(included.pendingComplaints).toBe(4);
    expect(included.sampleComplaintsCount).toBe(4);
    expect(included.includeSampleData).toBe(true);

    const clamped = computeKpiCountsFromTotalsAndSamples({
      rawTotals: {
        total: 2,
        pending: 0,
        highCritical: 1,
        underHumanReview: 0,
        resolved: 1,
        spam: 0,
      },
      sampleBreakdown: {
        total: 5,
        pending: 2,
        highCritical: 3,
        openReview: 1,
        resolved: 3,
        spam: 2,
      },
      includeSampleData: false,
    });

    expect(clamped.totalComplaints).toBe(0);
    expect(clamped.pendingComplaints).toBe(0);
    expect(clamped.highCriticalComplaints).toBe(0);
    expect(clamped.underHumanReview).toBe(0);
    expect(clamped.resolvedComplaints).toBe(0);
    expect(clamped.spamComplaints).toBe(0);
  });
});
