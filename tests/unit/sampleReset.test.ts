import { describe, expect, it } from "vitest";
import { SAMPLE_INDIAN_COMPLAINTS } from "@/lib/firebase/sampleReset";

describe("SAMPLE_INDIAN_COMPLAINTS", () => {
  it("contains exactly 10 realistic Indian campus complaints with mixed statuses", () => {
    expect(SAMPLE_INDIAN_COMPLAINTS).toHaveLength(10);

    const byStatus = SAMPLE_INDIAN_COMPLAINTS.reduce<Record<string, number>>((acc, item) => {
      acc[item.targetStatus] = (acc[item.targetStatus] || 0) + 1;
      return acc;
    }, {});

    expect(byStatus.unresolved).toBe(2);
    expect(byStatus.in_progress).toBe(3);
    expect(byStatus.resolved).toBe(3);
    expect(byStatus.spam).toBe(2);
  });

  it("covers diverse categories and contains no personal emails", () => {
    const categories = new Set(SAMPLE_INDIAN_COMPLAINTS.map((s) => s.incidentType));
    expect(categories.size).toBeGreaterThanOrEqual(8);

    const serialized = JSON.stringify(SAMPLE_INDIAN_COMPLAINTS);
    expect(serialized).not.toMatch(/@gmail\.com/i);
  });
});
