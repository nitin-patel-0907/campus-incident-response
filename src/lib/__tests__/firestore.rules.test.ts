import fs from "fs";
import path from "path";

const RULES_PATH = path.resolve(process.cwd(), "firestore.rules");
const BLUEPRINT_PATH = path.resolve(process.cwd(), "firebase-blueprint.json");

describe("Firestore Security Rules Static Verification", () => {
  const rules = fs.readFileSync(RULES_PATH, "utf-8");
  const blueprint = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, "utf-8"));

  it("uses rules_version 2 and default-deny safety net", () => {
    expect(rules).toContain("rules_version = '2';");
    expect(rules).toContain("match /{document=**}");
    expect(rules).toContain("allow read, write: if false;");
  });

  it("never uses open if true reads or writes", () => {
    expect(rules).not.toMatch(/allow\s+(read|write|get|list|create|update|delete)\s*:\s*if\s+true\s*;/);
  });

  it("enforces verified email on writes, admin checks, and optional incident source enum", () => {
    expect(rules).toContain("request.auth.token.email_verified == true");
    expect(rules).toContain("exists(/databases/$(database)/documents/admins/$(request.auth.uid))");
    expect(rules).toContain("(!('source' in data) || data.source in ['gemini', 'heuristic_fallback'])");
  });

  it("covers all blueprint collections with match blocks", () => {
    const paths = Object.keys(blueprint.firestore);
    for (const collectionPath of paths) {
      const segment = collectionPath.split("/").filter(Boolean)[0];
      expect(rules).toContain(`match /${segment}/`);
    }
  });

  it("enforces validation helpers, server timestamps, and append-only audit logs", () => {
    expect(rules).toContain("isValidIncident(incoming())");
    expect(rules).toContain("isValidReviewItem(incoming())");
    expect(rules).toContain("isValidAuditLog(incoming())");
    expect(rules).toContain("incoming().createdAt == request.time");
    expect(rules).toContain("incoming().updatedAt == request.time");
    expect(rules).toMatch(/match \/auditLogs\/\{logId\}[\s\S]*allow update, delete:\s*if false;/);
  });

  it("enforces split PII isolation with master gate checks", () => {
    expect(rules).toContain("match /private/{docId}");
    expect(rules).toContain("getAfter(/databases/$(database)/documents/incidents/$(incidentId)).data.ownerId == request.auth.uid");
    expect(rules).toContain("get(/databases/$(database)/documents/incidents/$(incidentId)).data.ownerId == request.auth.uid");
  });

  it("allows admins to reopen resolved incidents with restricted affectedKeys", () => {
    expect(rules).toMatch(
      /existing\(\)\.status == 'resolved'\s*&&\s*incoming\(\)\.status == 'unresolved'\s*&&\s*incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasOnly\(\[\s*'status',\s*'resolvedBy',\s*'resolvedAt',\s*'resolutionFeedback',\s*'resolutionReason',\s*'updatedAt'\s*\]\)/
    );
  });
});
