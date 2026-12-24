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

  it("enforces single verified admin UID plus password sign-in provider with no personal emails", () => {
    expect(rules).toContain("request.auth.token.email_verified == true");
    expect(rules).toContain("request.auth.uid == 'p4Qhix5KslPVo2Z49hLJHyiAJF12'");
    expect(rules).toContain("request.auth.token.firebase.sign_in_provider == 'password'");
    expect(rules).not.toContain("request.auth.token.email ==");
    expect(rules).not.toContain("request.auth.token.admin");
    expect(rules).not.toMatch(/@gmail\.com/i);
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

  it("requires high, critical, ragging, sexual_harassment, and harassment incidents to create a matching reviewQueue item in the same batch", () => {
    expect(rules).toContain(
      "(!(incoming().severity in ['high', 'critical']) && !(incoming().incidentType in ['ragging', 'sexual_harassment', 'harassment']))"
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
    expect(rules).toMatch(
      /match \/reviewQueue\/\{incidentId\}[\s\S]*allow create:[\s\S]*getAfter\(\/databases\/\$\(database\)\/documents\/incidents\/\$\(incidentId\)\)\.data\.ownerId == request\.auth\.uid/
    );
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

    expect(rules.match(/\(isVerifiedUser\(\) \|\| isAnonymousUser\(\)\)/g)?.length).toBe(7);

    expect(rules).toMatch(/match \/incidents\/\{incidentId\}[\s\S]*allow update: if isVerifiedUser\(\)/);
    expect(rules).toMatch(
      /match \/incidents\/\{incidentId\}[\s\S]*allow delete: if isVerifiedUser\(\) && isValidId\(incidentId\) && isAdmin\(\)/
    );
    expect(rules).toMatch(/match \/reviewQueue\/\{incidentId\}[\s\S]*allow update: if isVerifiedUser\(\)/);
  });

  it("enforces sequential CIR-YYYY-000001 complaint IDs through counters/{year} transactions", () => {
    expect(rules).toContain("function isValidCounterYear(year)");
    expect(rules).toContain("function isValidComplaintId(id)");
    expect(rules).toContain("function expectedComplaintId(year, seq)");
    expect(rules).toContain("match /counters/{year}");
    expect(rules).toMatch(/match \/counters\/\{year\}[\s\S]*allow list, delete:\s*if false;/);
    expect(rules).toContain("incoming().last == 1");
    expect(rules).toContain("incoming().last == existing().last + 1");
    expect(rules).toContain("incoming().last <= 999999");
    expect(rules).toContain("incoming().lastIncidentId == expectedComplaintId(year, incoming().last)");
    expect(rules).toContain(
      "getAfter(/databases/$(database)/documents/counters/$(incidentId[4:8])).data.lastIncidentId == incidentId"
    );
    expect(rules).toContain(
      "!exists(/databases/$(database)/documents/incidents/$(incoming().lastIncidentId))"
    );
  });

  it("enforces privacy-safe publicStatus tracking read-by-hash with list disabled", () => {
    expect(rules).toContain("function isValidStatusKey(key)");
    expect(rules).toContain("function isValidPublicStatus(data)");
    expect(rules).toContain("match /publicStatus/{statusKey}");
    expect(rules).toMatch(/match \/publicStatus\/\{statusKey\}[\s\S]*allow list:\s*if false;/);
    expect(rules).toMatch(/match \/publicStatus\/\{statusKey\}[\s\S]*allow get:\s*if isValidStatusKey\(statusKey\);/);
    expect(rules).toMatch(/match \/publicStatus\/\{statusKey\}[\s\S]*allow update:\s*if isAdmin\(\)/);
    expect(rules).toMatch(/match \/publicStatus\/\{statusKey\}[\s\S]*allow delete:\s*if isAdmin\(\)/);
  });

  it("covers all blueprint collections with match blocks", () => {
    const paths = Object.keys(blueprint.firestore);
    for (const collectionPath of paths) {
      const segment = collectionPath.split("/").filter(Boolean)[0];
      expect(rules).toContain(`match /${segment}/`);
    }
  });

  it("enforces required reporterName and universityId on identified-only /private/reporter docs", () => {
    expect(rules).toContain("data.keys().hasAll(['incidentId', 'ownerId', 'reporterName', 'universityId', 'reporterRole', 'updatedAt'])");
    expect(rules).toContain("isValidShortString(data.reporterName, 2, 120)");
    expect(rules).toContain("isValidShortString(data.universityId, 2, 64)");
    expect(rules).toContain("docId == 'reporter'");
    expect(rules).toContain(
      "getAfter(/databases/$(database)/documents/incidents/$(incidentId)).data.anonymous == false"
    );
  });

  it("enforces validation helpers, server timestamps, and append-only audit logs", () => {
    expect(rules).toContain("isValidIncident(incoming())");
    expect(rules).toContain("isValidReviewItem(incoming())");
    expect(rules).toContain("isValidAuditLog(incoming())");
    expect(rules).toContain("incoming().createdAt == request.time");
    expect(rules).toContain("incoming().updatedAt == request.time");
    expect(rules).toMatch(/match \/auditLogs\/\{logId\}[\s\S]*allow update, delete:\s*if false;/);
  });

  it("allows past createdAt ONLY for verified admin creating isSampleData records", () => {
    expect(rules).toContain("function isValidSampleBackdate(ts)");
    expect(rules).toContain("ts <= request.time");
    expect(rules).toContain("ts >= request.time - duration.value(46, 'd')");
    expect(rules).toMatch(
      /match \/incidents\/\{incidentId\}[\s\S]*incoming\(\)\.createdAt == request\.time \|\|[\s\S]*isAdmin\(\) &&[\s\S]*'isSampleData' in incoming\(\) &&[\s\S]*incoming\(\)\.isSampleData == true &&[\s\S]*isValidSampleBackdate\(incoming\(\)\.createdAt\)/
    );
    expect(rules).toMatch(
      /match \/publicStatus\/\{statusKey\}[\s\S]*getAfter\(\/databases\/\$\(database\)\/documents\/incidents\/\$\(incoming\(\)\.incidentId\)\)\.data\.get\('isSampleData', false\) == true &&[\s\S]*isValidSampleBackdate\(incoming\(\)\.createdAt\)/
    );
    expect(rules).toMatch(
      /match \/reviewQueue\/\{incidentId\}[\s\S]*getAfter\(\/databases\/\$\(database\)\/documents\/incidents\/\$\(incidentId\)\)\.data\.get\('isSampleData', false\) == true &&[\s\S]*isValidSampleBackdate\(incoming\(\)\.createdAt\)/
    );
    expect(rules).toMatch(
      /match \/private\/\{docId\}[\s\S]*allow delete: if isAdmin\(\) && isValidId\(incidentId\) && docId == 'reporter';/
    );
  });

  it("prevents client bundle source from hardcoding personal admin email or leaking PII in error logs", () => {
    const clientTs = fs.readFileSync(
      path.resolve(process.cwd(), "src/lib/firebase/client.ts"),
      "utf-8"
    );
    expect(clientTs).not.toMatch(/@gmail\.com/i);
    expect(clientTs).not.toContain("AUTHORIZED_ADMIN_EMAIL");
    expect(clientTs).toContain("AUTHORIZED_ADMIN_UID");
    expect(clientTs).not.toContain("providerInfo");
    expect(clientTs).not.toContain("tenantId");
    expect(clientTs).toContain("browserSessionPersistence");
  });
});
