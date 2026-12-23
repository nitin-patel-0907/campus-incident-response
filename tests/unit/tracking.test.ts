import {
  createTrackingCredential,
  generateTrackingCode,
  generateTrackingSalt,
  hashTrackingCode,
  normalizeTrackingCode,
} from "@/lib/utils/tracking";

describe("Private Report Tracking Credentials", () => {
  it("generates high-entropy tracking codes formatted in groups", () => {
    const code1 = generateTrackingCode();
    const code2 = generateTrackingCode();
    expect(code1).toMatch(/^TRK-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(code1).not.toBe(code2);
  });

  it("generates unique 32-hex-char random salts", () => {
    const salt1 = generateTrackingSalt();
    const salt2 = generateTrackingSalt();
    expect(salt1).toMatch(/^[a-f0-9]{32}$/);
    expect(salt2).toMatch(/^[a-f0-9]{32}$/);
    expect(salt1).not.toBe(salt2);
  });

  it("normalizes prefix, whitespace, hyphens, and case consistently", () => {
    expect(normalizeTrackingCode(" trk-ab23 cd45-ef67 gh89 ")).toBe("AB23CD45EF67GH89");
    expect(normalizeTrackingCode("AB23CD45EF67GH89")).toBe("AB23CD45EF67GH89");
  });

  it("produces deterministic salted SHA-256 hex hashes and resists mismatch", async () => {
    const cred = await createTrackingCredential();
    expect(cred.trackingCodeHash).toMatch(/^[a-f0-9]{64}$/);
    expect(cred.trackingCodeSalt).toMatch(/^[a-f0-9]{32}$/);

    const recomputed = await hashTrackingCode(
      cred.trackingCode.toLowerCase().replace(/-/g, " "),
      cred.trackingCodeSalt
    );
    expect(recomputed).toBe(cred.trackingCodeHash);

    const wrongCodeHash = await hashTrackingCode("TRK-AAAA-BBBB-CCCC-DDDD", cred.trackingCodeSalt);
    expect(wrongCodeHash).not.toBe(cred.trackingCodeHash);
  });
});
