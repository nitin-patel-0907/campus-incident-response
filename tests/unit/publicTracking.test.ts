import { describe, expect, it } from "vitest";
import {
  buildWhatsAppShareUrl,
  computePublicStatusKey,
  generateTrackingCode,
  getContextualHelplines,
  normalizeComplaintId,
  normalizeTrackingCode,
} from "@/lib/utils/publicTracking";
import { formatDateTime } from "@/lib/utils/cn";

describe("publicTracking utilities", () => {
  it("generates 12-character tracking codes formatted as XXXX-XXXX-XXXX without confusing characters", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const code = generateTrackingCode();
      expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
      expect(code).not.toMatch(/[01IO]/);
      seen.add(code);
    }
    expect(seen.size).toBe(20);
  });

  it("normalizes complaint IDs and tracking codes consistently", () => {
    expect(normalizeComplaintId("  cir-2026-000001 ")).toBe("CIR-2026-000001");
    expect(normalizeTrackingCode("ab cd-efgh ijkl")).toBe("ABCDEFGHIJKL");
  });

  it("computes deterministic 64-char SHA-256 hex publicStatus keys", async () => {
    const k1 = await computePublicStatusKey("CIR-2026-000001", "ABCD-EFGH-JKLM");
    const k2 = await computePublicStatusKey("cir-2026-000001", "abcdefghjklm");
    const k3 = await computePublicStatusKey("CIR-2026-000002", "ABCD-EFGH-JKLM");

    expect(k1).toMatch(/^[a-f0-9]{64}$/);
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
  });

  it("returns contextual Indian helplines per complaint category", () => {
    const raggingLines = getContextualHelplines("ragging").map((h) => h.number);
    expect(raggingLines).toContain("112");
    expect(raggingLines).toContain("1800-180-5522");

    const iccLines = getContextualHelplines("sexual_harassment").map((h) => h.number);
    expect(iccLines).toContain("181");
    expect(iccLines).toContain("14416");

    const cyberLines = getContextualHelplines("cyber").map((h) => h.number);
    expect(cyberLines).toContain("1930");
  });

  it("builds WhatsApp share links containing only ID, code, and track URL (no description or PII)", () => {
    const url = buildWhatsAppShareUrl({
      incidentId: "CIR-2026-000042",
      trackingCode: "ABCD-EFGH-JKLM",
      trackUrl: "https://example.com/track",
    });
    expect(url).toContain("https://wa.me/?text=");
    const decoded = decodeURIComponent(url.split("text=")[1]);
    expect(decoded).toContain("CIR-2026-000042");
    expect(decoded).toContain("ABCD-EFGH-JKLM");
    expect(decoded).toContain("https://example.com/track");
  });

  it("formats IST timestamps in clear 12-hour AM/PM format", () => {
    expect(formatDateTime("2026-12-24T10:00:00.000Z")).toBe("24 Dec 2026, 3:30 PM IST");
  });
});
