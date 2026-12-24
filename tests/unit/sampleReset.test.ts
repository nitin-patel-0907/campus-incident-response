import { describe, expect, it } from "vitest";
import { DEFAULT_CAMPUS_LOCATIONS } from "@/lib/config/campusConfig";
import { SAMPLE_INDIAN_COMPLAINTS } from "@/lib/firebase/sampleReset";

describe("SAMPLE_INDIAN_COMPLAINTS", () => {
  it("contains exactly 20 realistic Indian campus complaints with mixed statuses", () => {
    expect(SAMPLE_INDIAN_COMPLAINTS).toHaveLength(20);

    const byStatus = SAMPLE_INDIAN_COMPLAINTS.reduce<Record<string, number>>((acc, item) => {
      acc[item.targetStatus] = (acc[item.targetStatus] || 0) + 1;
      return acc;
    }, {});

    expect(byStatus.unresolved).toBe(5);
    expect(byStatus.in_progress).toBe(5);
    expect(byStatus.resolved).toBe(7);
    expect(byStatus.spam).toBe(3);
  });

  it("uses exact DEFAULT_CAMPUS_LOCATIONS values and covers all active categories and severities", () => {
    const allowedLocations = new Set<string>(DEFAULT_CAMPUS_LOCATIONS);
    const categories = new Set<string>();
    const severities = new Set<string>();
    let anonymousCount = 0;
    let identifiedCount = 0;

    for (const item of SAMPLE_INDIAN_COMPLAINTS) {
      expect(allowedLocations.has(item.location)).toBe(true);
      categories.add(item.incidentType);
      severities.add(item.severity);
      if (item.anonymous) {
        anonymousCount += 1;
      } else {
        identifiedCount += 1;
        expect(item.reporterName).toBeTruthy();
        expect(item.universityId).toBeTruthy();
      }
      if (item.targetStatus === "spam") {
        expect(item.incidentType).toBe("other");
      }
    }

    expect(categories.size).toBe(11);
    expect(severities).toEqual(new Set(["critical", "high", "medium", "low"]));
    expect(anonymousCount).toBeGreaterThanOrEqual(5);
    expect(identifiedCount).toBeGreaterThanOrEqual(5);
  });

  it("spreads createdAt over last 45 days weighted toward recent weeks with valid resolvedAt delays", () => {
    let recentCount = 0;

    for (const item of SAMPLE_INDIAN_COMPLAINTS) {
      expect(item.daysAgo).toBeGreaterThanOrEqual(0);
      expect(item.daysAgo).toBeLessThanOrEqual(45);
      expect(item.hoursAgoOffset).toBeGreaterThanOrEqual(1);
      if (item.daysAgo <= 10) recentCount += 1;

      if (item.targetStatus === "resolved") {
        expect(typeof item.resolutionDelayHours).toBe("number");
        expect(item.resolutionDelayHours!).toBeGreaterThanOrEqual(2);
        expect(item.resolutionDelayHours!).toBeLessThanOrEqual(144);
        // Never resolved in the future
        expect(item.daysAgo * 24 + item.hoursAgoOffset).toBeGreaterThan(item.resolutionDelayHours!);
      }
    }

    expect(recentCount).toBeGreaterThanOrEqual(10);
  });

  it("omits contact field and contains no emails or Indian phone numbers", () => {
    for (const item of SAMPLE_INDIAN_COMPLAINTS) {
      expect("contact" in item).toBe(false);
    }

    const serialized = JSON.stringify(SAMPLE_INDIAN_COMPLAINTS);
    expect(serialized).not.toMatch(/@[a-z0-9.-]+\.[a-z]{2,}/i);
    expect(serialized).not.toMatch(/\b[6-9]\d{9}\b/);
  });
});
