import {
  analyzeImageHeuristic,
  analyzeIncidentHeuristic,
  clampStr,
  detectSpam,
  pickHigherSeverity,
  sanitizeId,
} from "@/lib/validation/incidentEngine";
import { normalizeIndianPhone, reportSchema } from "@/features/incidents/reportSchema";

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

    it("classifies ragging, sexual harassment, discrimination, cyber, fire_electrical, and hostel_mess_water in English and Hinglish", () => {
      const ragging = analyzeIncidentHeuristic({
        report: "Seniors ne hostel me freshers ki ragging li aur force kiya.",
        incidentType: "auto_detect",
        severity: "auto_detect",
        location: "",
        anonymous: true,
      });
      expect(ragging.incidentType).toBe("ragging");
      expect(ragging.humanReviewRequired).toBe(true);
      expect(["high", "critical"]).toContain(ragging.severity);

      const sexual = analyzeIncidentHeuristic({
        report: "Someone did chhedchhad and inappropriate touch near the canteen.",
        incidentType: "auto_detect",
        severity: "auto_detect",
        location: "",
        anonymous: true,
      });
      expect(sexual.incidentType).toBe("sexual_harassment");
      expect(sexual.humanReviewRequired).toBe(true);
      expect(["high", "critical"]).toContain(sexual.severity);

      const caste = analyzeIncidentHeuristic({
        report: "Student faced casteist slur and discrimination in class.",
        incidentType: "auto_detect",
        severity: "auto_detect",
        location: "",
        anonymous: false,
      });
      expect(caste.incidentType).toBe("discrimination");
      expect(caste.humanReviewRequired).toBe(true);

      const cyber = analyzeIncidentHeuristic({
        report: "Fake Instagram profile impersonating me and UPI fraud messages.",
        incidentType: "auto_detect",
        severity: "auto_detect",
        location: "",
        anonymous: true,
      });
      expect(cyber.incidentType).toBe("cyber");

      const hostel = analyzeIncidentHeuristic({
        report: "Hostel mess me baasi khana mila aur paani nahi aa raha.",
        incidentType: "auto_detect",
        severity: "auto_detect",
        location: "",
        anonymous: false,
      });
      expect(hostel.incidentType).toBe("hostel_mess_water");

      const electrical = analyzeIncidentHeuristic({
        report: "Live wire sparking near the academic block corridor.",
        incidentType: "auto_detect",
        severity: "auto_detect",
        location: "",
        anonymous: false,
      });
      expect(electrical.incidentType).toBe("fire_electrical");
    });

    it("always forces humanReviewRequired for ragging and sexual_harassment even when user picks category directly", () => {
      for (const cat of ["ragging", "sexual_harassment"] as const) {
        const res = analyzeIncidentHeuristic({
          report: "Please review this confidential campus complaint.",
          incidentType: cat,
          severity: "low",
          location: "Academic Block A",
          anonymous: true,
        });
        expect(res.incidentType).toBe(cat);
        expect(res.humanReviewRequired).toBe(true);
      }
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

  describe("reportSchema identified vs anonymous & 10-digit Indian phone validation", () => {
    it("normalizes and validates 10-digit Indian mobile numbers", () => {
      expect(normalizeIndianPhone("")).toBe("");
      expect(normalizeIndianPhone("9876543210")).toBe("9876543210");
      expect(normalizeIndianPhone("+91 98765-43210")).toBe("9876543210");
      expect(normalizeIndianPhone("09876543210")).toBe("9876543210");
      expect(normalizeIndianPhone("1234567890")).toBeNull();
      expect(normalizeIndianPhone("98765")).toBeNull();
      expect(normalizeIndianPhone("abc@example.com")).toBeNull();
    });

    it("requires reporterName and universityId for identified reports and rejects invalid phone numbers", () => {
      const missingIdentity = reportSchema.safeParse({
        report: "Water leak near the east stairwell on floor two.",
        incidentType: "hostel_mess_water",
        immediateDanger: false,
        location: "Central Library",
        anonymous: false,
        reporterName: "",
        universityId: "",
        reporterRole: "student",
        contact: "",
        dpdpConsent: true,
      });
      expect(missingIdentity.success).toBe(false);
      if (!missingIdentity.success) {
        const fields = missingIdentity.error.issues.map((i) => i.path[0]);
        expect(fields).toContain("reporterName");
        expect(fields).toContain("universityId");
      }

      const invalidPhone = reportSchema.safeParse({
        report: "Water leak near the east stairwell on floor two.",
        incidentType: "hostel_mess_water",
        immediateDanger: false,
        location: "Central Library",
        anonymous: false,
        reporterName: "Asha Rao",
        universityId: "2024CS0142",
        reporterRole: "student",
        contact: "12345",
        dpdpConsent: true,
      });
      expect(invalidPhone.success).toBe(false);

      const validIdentified = reportSchema.safeParse({
        report: "Water leak near the east stairwell on floor two.",
        incidentType: "hostel_mess_water",
        immediateDanger: false,
        location: "Central Library",
        anonymous: false,
        reporterName: "Asha Rao",
        universityId: "2024CS0142",
        reporterRole: "student",
        contact: "+91 98765 43210",
        dpdpConsent: true,
      });
      expect(validIdentified.success).toBe(true);
    });

    it("allows empty identity fields in anonymous mode and requires DPDP consent", () => {
      const missingConsent = reportSchema.safeParse({
        report: "Broken lock on the north bike rack entrance.",
        incidentType: "damage",
        immediateDanger: true,
        location: "Parking Area",
        anonymous: true,
        reporterName: "",
        universityId: "",
        reporterRole: "student",
        contact: "",
        dpdpConsent: false,
      });
      expect(missingConsent.success).toBe(false);

      const validAnon = reportSchema.safeParse({
        report: "Broken lock on the north bike rack entrance.",
        incidentType: "damage",
        immediateDanger: true,
        location: "Parking Area",
        anonymous: true,
        reporterName: "",
        universityId: "",
        reporterRole: "student",
        contact: "",
        dpdpConsent: true,
      });
      expect(validAnon.success).toBe(true);
    });
  });
});
