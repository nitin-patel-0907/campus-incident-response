import {
  analyzeIncidentHeuristic,
  clampStr,
  detectSpam,
  sanitizeId,
} from "@/lib/incidentEngine";

describe("incidentEngine", () => {
  describe("clampStr & sanitizeId", () => {
    it("trims whitespace and clamps strings to the specified max length", () => {
      expect(clampStr("   hello world   ", 5)).toBe("hello");
      expect(clampStr(null, 10)).toBe("");
      expect(clampStr(undefined, 10)).toBe("");
    });

    it("sanitizes unsafe ID characters and falls back when empty", () => {
      expect(sanitizeId("inc/2026:01! @test")).toBe("inc-2026-01---test");
      expect(sanitizeId("")).toMatch(/^ID-\d+$/);
    });
  });

  describe("detectSpam", () => {
    it("flags overly short text as gibberish", () => {
      const result = detectSpam("hi");
      expect(result.isSpam).toBe(true);
      expect(result.category).toBe("gibberish");
    });

    it("flags keyboard-mash and repetitive sequences as gibberish", () => {
      expect(detectSpam("asdfgh jkl random").isSpam).toBe(true);
      expect(detectSpam("aaaaaaaa help").isSpam).toBe(true);
    });

    it("flags commercial spam phrases", () => {
      const result = detectSpam("Claim your free gift card right now");
      expect(result.isSpam).toBe(true);
      expect(result.category).toBe("commercial_spam");
    });

    it("accepts a legitimate campus incident report", () => {
      const result = detectSpam(
        "My laptop backpack was stolen from the 3rd floor quiet study room at the library."
      );
      expect(result.isSpam).toBe(false);
    });
  });

  describe("analyzeIncidentHeuristic", () => {
    it("classifies a normal theft report with expected type, location, severity, and source", () => {
      const result = analyzeIncidentHeuristic({
        report: "My laptop was stolen from the Main Campus library desk.",
        executionMode: "simulate",
        incidentType: "auto",
        severity: "auto",
        location: "",
        anonymous: false,
      });

      expect(result.incidentType).toBe("theft");
      expect(result.severity).toBe("medium");
      expect(result.location).toBe("Main Campus Library");
      expect(result.humanReviewRequired).toBe(false);
      expect(result.status).toBe("resolved");
      expect(result.source).toBe("heuristic_fallback");
    });

    it("escalates critical medical emergencies to human review", () => {
      const result = analyzeIncidentHeuristic({
        report: "Emergency: a student is unconscious near the science lab stairwell.",
        executionMode: "execute",
        incidentType: "auto",
        severity: "auto",
        location: "",
        anonymous: true,
      });

      expect(result.incidentType).toBe("medical");
      expect(result.severity).toBe("critical");
      expect(result.priority).toBe("urgent");
      expect(result.humanReviewRequired).toBe(true);
      expect(result.status).toBe("unresolved");
      expect(result.source).toBe("heuristic_fallback");
    });
  });
});
