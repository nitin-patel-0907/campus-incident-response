import {
  analyzeImageHeuristic,
  analyzeIncidentHeuristic,
  clampStr,
  detectSpam,
  pickHigherSeverity,
  sanitizeId,
} from "@/lib/validation/incidentEngine";
import { reportSchema } from "@/features/incidents/reportSchema";

describe("incidentEngine (safety-critical Phase 1) & reportSchema", () => {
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

  describe("whole-word matching & emergency coverage", () => {
    it("does NOT false-match substrings like 'rob' in 'problem', 'hall' in 'shall', or 'lot' in 'a lot'", () => {
      const result = analyzeIncidentHeuristic({
        report: "We shall fix a lot of minor problems with the printer later.",
        incidentType: "auto",
        severity: "auto",
        location: "",
        anonymous: false,
      });

      expect(result.incidentType).not.toBe("theft");
      expect(result.location).toBe("Campus Grounds");
      expect(result.status).toBe("unresolved");
    });

    it.each([
      "There is a fire and thick smoke in the lab",
      "Strong gas leak near the cafeteria kitchen",
      "Someone has a gun near the north gate",
      "He pulled a knife during an argument",
      "Active shooting reported near the auditorium",
      "Suspicious bomb threat message received",
      "A student is not breathing and collapsed on the stairs",
      "He is bleeding heavily from his arm",
      "Possible overdose in the residence hall",
      "Student mentioned suicide and self-harm",
      "Hostel mein aag lagi hai aur dhua nikal raha hai",
      "Kisi ke paas bandook aur chaku hai bachao",
      "Ladka behosh ho gaya hai saans nahi aa rahi",
    ])("routes emergency report to high/critical and human review: %s", (report) => {
      const result = analyzeIncidentHeuristic({
        report,
        incidentType: "auto",
        severity: "auto",
        location: "",
        anonymous: true,
      });

      expect(["high", "critical"]).toContain(result.severity);
      expect(result.humanReviewRequired).toBe(true);
      expect(result.status).toBe("unresolved");
    });

    it("unsure fallback classifies at least medium and requires human review", () => {
      const result = analyzeIncidentHeuristic({
        report: "Something strange happened near the fountain earlier today.",
        incidentType: "auto",
        severity: "auto",
        location: "",
        anonymous: false,
      });

      expect(["medium", "high", "critical"]).toContain(result.severity);
      expect(result.humanReviewRequired).toBe(true);
      expect(result.status).toBe("unresolved");
      expect(result.confidenceScore).toBeNull();
    });
  });

  describe("detectSpam", () => {
    it("flags overly short text as gibberish without auto-resolving", () => {
      const result = detectSpam("hi");
      expect(result.isSpam).toBe(true);
      expect(result.category).toBe("gibberish");
    });

    it("NEVER flags repeated characters if an emergency word is present", () => {
      const result = detectSpam("Nooooooooo help he has a knife!!");
      expect(result.isSpam).toBe(false);
    });

    it("flags commercial spam phrases for review", () => {
      const result = detectSpam("Claim your free gift card right now");
      expect(result.isSpam).toBe(true);
      expect(result.category).toBe("commercial_spam");
    });
  });

  describe("status, severity reconciliation, and image fallback", () => {
    it("ALWAYS saves new reports as unresolved (never auto-resolved)", () => {
      const result = analyzeIncidentHeuristic({
        report: "A corridor light is flickering on the second floor.",
        incidentType: "auto",
        severity: "low",
        location: "Main Campus Library",
        anonymous: false,
      });

      expect(result.status).toBe("unresolved");
      expect(result.resolutionReason).not.toContain("Automated response and mitigation completed");
    });

    it("keeps the higher of user-selected vs AI-suggested severity and records both", () => {
      expect(pickHigherSeverity("low", "critical")).toEqual({
        effective: "critical",
        userSelected: "low",
        aiSuggested: "critical",
      });
      expect(pickHigherSeverity("high", "low")).toEqual({
        effective: "high",
        userSelected: "high",
        aiSuggested: "low",
      });
    });

    it("saves suspected spam as unresolved with humanReviewRequired=true", () => {
      const result = analyzeIncidentHeuristic({
        report: "asdfgh zxcvbnm blahblahblah",
        incidentType: "auto",
        severity: "auto",
        location: "",
        anonymous: true,
      });

      expect(result.isSpam).toBe(true);
      expect(result.status).toBe("unresolved");
      expect(result.humanReviewRequired).toBe(true);
    });

    it("returns honest unanalyzed metadata for filename image fallback (no Verified, no score)", () => {
      const fallback = analyzeImageHeuristic("photo.jpg");
      expect(fallback.analyzed).toBe(false);
      expect(fallback.authenticity_score).toBeNull();
      expect(fallback.requires_human_review).toBe(true);
      expect(fallback.scene_description.toLowerCase()).toContain("not analyzed");
      expect(fallback.scene_description.toLowerCase()).not.toContain("verified");
    });
  });

  describe("reportSchema identified vs anonymous validation", () => {
    it("requires reporterName and universityId for identified reports", () => {
      const missingIdentity = reportSchema.safeParse({
        report: "Water leak near the east stairwell on floor two.",
        incidentType: "maintenance",
        severity: "medium",
        location: "Main Campus Library",
        anonymous: false,
        reporterName: "",
        universityId: "",
        reporterRole: "student",
        contact: "",
      });
      expect(missingIdentity.success).toBe(false);
      if (!missingIdentity.success) {
        const fields = missingIdentity.error.issues.map((i) => i.path[0]);
        expect(fields).toContain("reporterName");
        expect(fields).toContain("universityId");
      }

      const validIdentified = reportSchema.safeParse({
        report: "Water leak near the east stairwell on floor two.",
        incidentType: "maintenance",
        severity: "medium",
        location: "Main Campus Library",
        anonymous: false,
        reporterName: "Asha Rao",
        universityId: "2024CS0142",
        reporterRole: "student",
        contact: "",
      });
      expect(validIdentified.success).toBe(true);
    });

    it("allows empty identity fields in anonymous mode", () => {
      const validAnon = reportSchema.safeParse({
        report: "Broken lock on the north bike rack entrance.",
        incidentType: "safety",
        severity: "medium",
        location: "North Parking Deck",
        anonymous: true,
        reporterName: "",
        universityId: "",
        reporterRole: "student",
        contact: "",
      });
      expect(validAnon.success).toBe(true);
    });
  });
});
