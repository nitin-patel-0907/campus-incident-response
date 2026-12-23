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

  it("enforces single verified admin email plus server-issued admin custom claim", () => {
    expect(rules).toContain("request.auth.token.email_verified == true");
    expect(rules).toContain("request.auth.token.email == 'nkp.main8946@gmail.com'");
    expect(rules).toContain("request.auth.token.admin == true");
    expect(rules).not.toContain("nitinpatel7337@gmail.com");
    expect(rules).not.toContain("exists(/databases/$(database)/documents/admins/");
    expect(rules).toMatch(/match \/admins\/\{userId\}[\s\S]*allow read, write:\s*if false;/);
  });

  it("allows silent anonymous Firebase auth only on validated create-only reporting paths", () => {
    expect(rules).toContain("function isAnonymousUser()");
    expect(rules).toContain("request.auth.token.firebase.sign_in_provider == 'anonymous'");
    expect(rules).toContain("(!('source' in data) || data.source in ['gemini', 'heuristic_fallback'])");

    // Incidents, private reporter, incidentTracking, reviewQueue, and auditLogs permit anonymous create
    expect(rules.match(/allow create: if \(isVerifiedUser\(\) \|\| isAnonymousUser\(\)\)/g)?.length).toBe(5);

    // Guests cannot update or delete incidents, reviewQueue, or auditLogs
    expect(rules).toMatch(/match \/incidents\/\{incidentId\}[\s\S]*allow update: if isVerifiedUser\(\)/);
    expect(rules).toMatch(/match \/incidents\/\{incidentId\}[\s\S]*allow delete: if isVerifiedUser\(\) && isValidId\(incidentId\) && isAdmin\(\)/);
    expect(rules).toMatch(/match \/reviewQueue\/\{incidentId\}[\s\S]*allow update: if isVerifiedUser\(\)/);
  });

  it("keeps incidentTracking write-once hash records unreadable from clients", () => {
    expect(rules).toContain("function isValidIncidentTracking(data)");
    expect(rules).toContain("data.trackingCodeHash.matches('^[a-f0-9]{64}$')");
    expect(rules).toContain("data.trackingCodeSalt.matches('^[a-f0-9]{32}$')");
    expect(rules).toMatch(
      /match \/incidentTracking\/\{incidentId\}[\s\S]*allow read, update, delete:\s*if false;/
    );
  });

  it("covers all blueprint collections with match blocks", () => {
    const paths = Object.keys(blueprint.firestore);
    for (const collectionPath of paths) {
      const segment = collectionPath.split("/").filter(Boolean)[0];
      expect(rules).toContain(`match /${segment}/`);
    }
  });

  it("supports 'other' reporter role alongside student, faculty, staff, and visitor", () => {
    expect(rules).toContain("data.reporterRole in ['student', 'faculty', 'staff', 'other', 'visitor']");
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
