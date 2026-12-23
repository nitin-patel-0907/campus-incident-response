import fs from "fs";
import path from "path";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

const RULES = fs.readFileSync(path.resolve(process.cwd(), "firestore.rules"), "utf-8");
const PROJECT_ID = "campus-safety-rules-test";
const ADMIN_EMAIL = "nkp.main8946@gmail.com";

function baseIncident(incidentId: string, ownerId: string, overrides: Record<string, unknown> = {}) {
  return {
    incidentId,
    ownerId,
    incidentType: "maintenance",
    severity: "low",
    priority: "low",
    location: "Main Campus Library",
    description: "Hallway light flickering on the second floor near study desks.",
    status: "unresolved",
    anonymous: true,
    humanReviewRequired: false,
    reviewReasons: [],
    reviewExplanation: "",
    immediateActions: ["Stay clear of dark stairwells"],
    resolutionReason: "Submitted — awaiting administrator review",
    aiSuggestedSeverity: "low",
    source: "heuristic_fallback",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function baseReview(incidentId: string, ownerId: string) {
  return {
    incidentId,
    ownerId,
    status: "pending",
    priority: "high",
    incidentType: "safety",
    location: "Science Hall",
    descriptionSummary: "Smoke reported near lab corridor.",
    explanation: "Elevated severity level: HIGH",
    reasons: ["Elevated severity level: HIGH"],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function baseAudit(logId: string, ownerId: string, incidentId: string, action = "Incident Processed") {
  return {
    logId,
    ownerId,
    incidentId,
    action,
    complianceStatus: "Logged",
    status: "unresolved",
    details: "Report recorded in Firestore.",
    automated: true,
    policiesChecked: ["Separate Private Contact Record"],
    createdAt: serverTimestamp(),
  };
}

describe("Firestore Security Rules Emulator Suite", () => {
  let testEnv: RulesTestEnvironment;

  beforeAll(async () => {
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: { rules: RULES },
    });
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
  });

  afterAll(async () => {
    await testEnv.cleanup();
  });

  it("1. denies unauthenticated reads and writes", async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, "incidents", "INC-1")));
    await assertFails(setDoc(doc(db, "incidents", "INC-1"), baseIncident("INC-1", "anon-1")));
  });

  it("2. allows anonymous user to create an unresolved incident and linked audit log", async () => {
    const ctx = testEnv.authenticatedContext("guest-a", {
      firebase: { sign_in_provider: "anonymous" },
    });
    const db = ctx.firestore();
    const batch = writeBatch(db);
    batch.set(doc(db, "incidents", "INC-ANON-1"), baseIncident("INC-ANON-1", "guest-a"));
    batch.set(doc(db, "auditLogs", "LOG-1"), baseAudit("LOG-1", "guest-a", "INC-ANON-1"));
    await assertSucceeds(batch.commit());
  });

  it("3. denies cross-user read and list on incidents", async () => {
    await testEnv.withSecurityRulesDisabled(async (adminCtx) => {
      await setDoc(doc(adminCtx.firestore(), "incidents", "INC-A"), baseIncident("INC-A", "guest-a"));
    });
    const guestB = testEnv.authenticatedContext("guest-b", {
      firebase: { sign_in_provider: "anonymous" },
    }).firestore();
    await assertFails(getDoc(doc(guestB, "incidents", "INC-A")));
    await assertFails(getDocs(collection(guestB, "incidents")));
    await assertSucceeds(getDocs(query(collection(guestB, "incidents"), where("ownerId", "==", "guest-b"))));
  });

  it("4. keeps incidentTracking locked closed for everyone", async () => {
    const adminDb = testEnv.authenticatedContext("admin-1", {
      email: ADMIN_EMAIL,
      email_verified: true,
      firebase: { sign_in_provider: "password" },
    }).firestore();
    await assertFails(setDoc(doc(adminDb, "incidentTracking", "INC-1"), { hash: "abc" }));
    await assertFails(getDoc(doc(adminDb, "incidentTracking", "INC-1")));
  });

  it("5. denies admin access when sign_in_provider is not password", async () => {
    const googleAdminDb = testEnv.authenticatedContext("admin-google", {
      email: ADMIN_EMAIL,
      email_verified: true,
      firebase: { sign_in_provider: "google.com" },
    }).firestore();
    await assertFails(getDocs(collection(googleAdminDb, "incidents")));
  });

  it("6. denies admin access when email is not verified", async () => {
    const unverifiedDb = testEnv.authenticatedContext("admin-unverified", {
      email: ADMIN_EMAIL,
      email_verified: false,
      firebase: { sign_in_provider: "password" },
    }).firestore();
    await assertFails(getDocs(collection(unverifiedDb, "incidents")));
  });

  it("7. denies admin access when email does not match the authorized admin", async () => {
    const wrongEmailDb = testEnv.authenticatedContext("other-admin", {
      email: "attacker@example.com",
      email_verified: true,
      firebase: { sign_in_provider: "password" },
    }).firestore();
    await assertFails(getDocs(collection(wrongEmailDb, "incidents")));
  });

  it("8. allows verified password-authenticated authorized admin to list and resolve incidents", async () => {
    await testEnv.withSecurityRulesDisabled(async (adminCtx) => {
      await setDoc(doc(adminCtx.firestore(), "incidents", "INC-RES-1"), baseIncident("INC-RES-1", "guest-a"));
    });
    const adminDb = testEnv.authenticatedContext("admin-uid", {
      email: ADMIN_EMAIL,
      email_verified: true,
      firebase: { sign_in_provider: "password" },
    }).firestore();
    await assertSucceeds(getDocs(collection(adminDb, "incidents")));
    await assertSucceeds(
      updateDoc(doc(adminDb, "incidents", "INC-RES-1"), {
        status: "resolved",
        resolvedBy: ADMIN_EMAIL,
        resolvedAt: serverTimestamp(),
        resolutionFeedback: "Verified and closed.",
        resolutionReason: "Verified and closed.",
        updatedAt: serverTimestamp(),
      })
    );
  });

  it("9. enforces identified-only /private/reporter with docId=='reporter' and required universityId", async () => {
    const ctx = testEnv.authenticatedContext("guest-id", {
      firebase: { sign_in_provider: "anonymous" },
    });
    const db = ctx.firestore();

    // Valid identified report + /private/reporter succeeds
    const validBatch = writeBatch(db);
    validBatch.set(doc(db, "incidents", "INC-ID-1"), baseIncident("INC-ID-1", "guest-id", { anonymous: false }));
    validBatch.set(doc(db, "incidents", "INC-ID-1", "private", "reporter"), {
      incidentId: "INC-ID-1",
      ownerId: "guest-id",
      reporterName: "Asha Rao",
      universityId: "2024CS0142",
      reporterRole: "student",
      updatedAt: serverTimestamp(),
    });
    await assertSucceeds(validBatch.commit());

    // Anonymous report with /private/reporter must fail
    const anonPiiBatch = writeBatch(db);
    anonPiiBatch.set(doc(db, "incidents", "INC-ANON-PII"), baseIncident("INC-ANON-PII", "guest-id", { anonymous: true }));
    anonPiiBatch.set(doc(db, "incidents", "INC-ANON-PII", "private", "reporter"), {
      incidentId: "INC-ANON-PII",
      ownerId: "guest-id",
      reporterName: "Should Fail",
      universityId: "2024CS0999",
      reporterRole: "student",
      updatedAt: serverTimestamp(),
    });
    await assertFails(anonPiiBatch.commit());

    // Wrong private docId must fail
    const badDocIdBatch = writeBatch(db);
    badDocIdBatch.set(doc(db, "incidents", "INC-BAD-DOCID"), baseIncident("INC-BAD-DOCID", "guest-id", { anonymous: false }));
    badDocIdBatch.set(doc(db, "incidents", "INC-BAD-DOCID", "private", "other"), {
      incidentId: "INC-BAD-DOCID",
      ownerId: "guest-id",
      reporterName: "Asha Rao",
      universityId: "2024CS0142",
      reporterRole: "student",
      updatedAt: serverTimestamp(),
    });
    await assertFails(badDocIdBatch.commit());
  });

  it("10. keeps auditLogs immutable (no updates or deletes even for admin)", async () => {
    await testEnv.withSecurityRulesDisabled(async (adminCtx) => {
      await setDoc(doc(adminCtx.firestore(), "auditLogs", "LOG-IMMUT"), baseAudit("LOG-IMMUT", "guest-a", "INC-1"));
    });
    const adminDb = testEnv.authenticatedContext("admin-uid", {
      email: ADMIN_EMAIL,
      email_verified: true,
      firebase: { sign_in_provider: "password" },
    }).firestore();
    await assertFails(updateDoc(doc(adminDb, "auditLogs", "LOG-IMMUT"), { details: "tampered" }));
    await assertFails(deleteDoc(doc(adminDb, "auditLogs", "LOG-IMMUT")));
  });

  it("11. denies non-admin status updates/deletes and requires reviewQueue on high severity", async () => {
    const guestDb = testEnv.authenticatedContext("guest-sec", {
      firebase: { sign_in_provider: "anonymous" },
    }).firestore();

    // High severity without reviewQueue must fail
    await assertFails(
      setDoc(
        doc(guestDb, "incidents", "INC-HIGH-NO-Q"),
        baseIncident("INC-HIGH-NO-Q", "guest-sec", { severity: "high", priority: "high", humanReviewRequired: true })
      )
    );

    // High severity WITH reviewQueue succeeds
    const batch = writeBatch(guestDb);
    batch.set(
      doc(guestDb, "incidents", "INC-HIGH-OK"),
      baseIncident("INC-HIGH-OK", "guest-sec", { severity: "high", priority: "high", humanReviewRequired: true })
    );
    batch.set(doc(guestDb, "reviewQueue", "INC-HIGH-OK"), baseReview("INC-HIGH-OK", "guest-sec"));
    await assertSucceeds(batch.commit());

    // Non-admin cannot resolve or delete own incident
    await assertFails(
      updateDoc(doc(guestDb, "incidents", "INC-HIGH-OK"), {
        status: "resolved",
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(deleteDoc(doc(guestDb, "incidents", "INC-HIGH-OK")));
  });
});
