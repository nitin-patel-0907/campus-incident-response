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

  it("enforces unresolved-only incident creation with no resolution or spam fields", () => {
    expect(rules).toContain("incoming().status == 'unresolved'");
    expect(rules).not.toContain("incoming().status in ['unresolved', 'resolved']");
    expect(rules).toContain("!('resolvedBy' in incoming())");
    expect(rules).toContain("!('resolvedAt' in incoming())");
    expect(rules).toContain("!('resolutionFeedback' in incoming())");
    expect(rules).toContain("!('spamReason' in incoming())");
    expect(rules).toContain("!('isGibberish' in incoming())");
    expect(rules).toContain("!('isSampleData' in incoming()) || isAdmin()");
  });

  it("requires high, critical, and harassment incidents to create a matching reviewQueue item in the same batch", () => {
    expect(rules).toContain(
      "(!(incoming().severity in ['high', 'critical']) && incoming().incidentType != 'harassment')"
    );
    expect(rules).toContain(
      "existsAfter(/databases/$(database)/documents/reviewQueue/$(incidentId))"
    );
  });

  it("validates every element in bounded string and media lists (not just index 0)", () => {
    expect(rules).toContain("function isBoundedStringList5");
    expect(rules).toContain("isValidListStringAt(arr, 4, itemMaxLen)");
    expect(rules).toContain("function isBoundedStringList6");
    expect(rules).toContain("isValidListStringAt(arr, 5, itemMaxLen)");
    expect(rules).toContain("function isValidMediaAttachment");
    expect(rules).toContain("isValidMediaListAt(arr, 4)");
  });

  it("rejects spoofed reviewQueue and auditLogs creation via getAfter ownership checks", () => {
    // reviewQueue create must verify linked incident belongs to caller
    expect(rules).toMatch(
      /match \/reviewQueue\/\{incidentId\}[\s\S]*allow create:[\s\S]*getAfter\(\/databases\/\$\(database\)\/documents\/incidents\/\$\(incidentId\)\)\.data\.ownerId == request\.auth\.uid/
    );
    // Non-admin auditLogs create restricted strictly to 'Incident Processed' for own incident
    expect(rules).toContain("incoming().action == 'Incident Processed'");
    expect(rules).toContain(
      "getAfter(/databases/$(database)/documents/incidents/$(incoming().incidentId)).data.ownerId == request.auth.uid"
    );
  });

  it("supports awaiting_info and completable escalated review transitions", () => {
    expect(rules).toContain("'awaiting_info'");
    expect(rules).toContain(
      "existing().status in ['pending', 'in_review', 'awaiting_info', 'escalated']"
    );
    expect(rules).toContain("incoming().status in ['completed', 'escalated', 'awaiting_info']");
  });

  it("locks incidentTracking closed while cross-device tracking is disabled", () => {
    expect(rules).toMatch(/match \/incidentTracking\/\{incidentId\}[\s\S]*allow read, write:\s*if false;/);
  });

  it("allows silent anonymous Firebase auth only on validated create-only reporting paths", () => {
    expect(rules).toContain("function isAnonymousUser()");
    expect(rules).toContain("request.auth.token.firebase.sign_in_provider == 'anonymous'");
    expect(rules).toContain("(!('source' in data) || data.source in ['gemini', 'heuristic_fallback'])");

    // Incidents, private reporter, reviewQueue, and auditLogs permit anonymous create
    expect(rules.match(/\(isVerifiedUser\(\) \|\| isAnonymousUser\(\)\)/g)?.length).toBe(4);

    // Guests cannot update or delete incidents, reviewQueue, or auditLogs
    expect(rules).toMatch(/match \/incidents\/\{incidentId\}[\s\S]*allow update: if isVerifiedUser\(\)/);
    expect(rules).toMatch(/match \/incidents\/\{incidentId\}[\s\S]*allow delete: if isVerifiedUser\(\) && isValidId\(incidentId\) && isAdmin\(\)/);
    expect(rules).toMatch(/match \/reviewQueue\/\{incidentId\}[\s\S]*allow update: if isVerifiedUser\(\)/);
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

  it("allows admins to reopen resolved or spam incidents with restricted affectedKeys", () => {
    expect(rules).toContain("existing().status in ['resolved', 'spam']");
    expect(rules).toContain("incoming().status == 'unresolved'");
  });

  it("prevents client bundle source from hardcoding personal admin email literal", () => {
    const firebaseTs = fs.readFileSync(path.resolve(process.cwd(), "src/lib/firebase.ts"), "utf-8");
    expect(firebaseTs).not.toContain("nkp.main8946@gmail.com");
    expect(firebaseTs).not.toContain("nitinpatel7337@gmail.com");
  });
});
