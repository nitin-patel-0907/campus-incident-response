import fs from "fs";
import path from "path";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const RULES = fs.readFileSync(path.resolve(process.cwd(), "firestore.rules"), "utf-8");
const PROJECT_ID = "campus-safety-rules-test";
const ADMIN_UID = "p4Qhix5KslPVo2Z49hLJHyiAJF12";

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

  it("2. allows anonymous user to create a CIR complaint via counters/2026 transaction with linked audit log", async () => {
    const ctx = testEnv.authenticatedContext("guest-a", {
      firebase: { sign_in_provider: "anonymous" },
    });
    const db = ctx.firestore();
    const incidentId = "CIR-2026-000001";
    const batch = writeBatch(db);
    batch.set(doc(db, "counters", "2026"), { last: 1, lastIncidentId: incidentId });
    batch.set(doc(db, "incidents", incidentId), baseIncident(incidentId, "guest-a"));
    batch.set(doc(db, "auditLogs", "LOG-1"), baseAudit("LOG-1", "guest-a", incidentId));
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
    const adminDb = testEnv.authenticatedContext(ADMIN_UID, {
      email_verified: true,
      firebase: { sign_in_provider: "password" },
    }).firestore();
    await assertFails(setDoc(doc(adminDb, "incidentTracking", "INC-1"), { hash: "abc" }));
    await assertFails(getDoc(doc(adminDb, "incidentTracking", "INC-1")));
  });

  it("5. denies admin access when sign_in_provider is not password", async () => {
    const googleAdminDb = testEnv.authenticatedContext(ADMIN_UID, {
      email_verified: true,
      firebase: { sign_in_provider: "google.com" },
    }).firestore();
    await assertFails(getDocs(collection(googleAdminDb, "incidents")));
  });

  it("6. denies admin access when email is not verified", async () => {
    const unverifiedDb = testEnv.authenticatedContext(ADMIN_UID, {
      email_verified: false,
      firebase: { sign_in_provider: "password" },
    }).firestore();
    await assertFails(getDocs(collection(unverifiedDb, "incidents")));
  });

  it("7. denies admin access when UID does not match the authorized admin", async () => {
    const wrongUidDb = testEnv.authenticatedContext("other-admin-uid", {
      email_verified: true,
      firebase: { sign_in_provider: "password" },
    }).firestore();
    await assertFails(getDocs(collection(wrongUidDb, "incidents")));
  });

  it("8. allows verified password-authenticated authorized admin to list and resolve incidents", async () => {
    await testEnv.withSecurityRulesDisabled(async (adminCtx) => {
      await setDoc(doc(adminCtx.firestore(), "incidents", "INC-RES-1"), baseIncident("INC-RES-1", "guest-a"));
    });
    const adminDb = testEnv.authenticatedContext(ADMIN_UID, {
      email_verified: true,
      firebase: { sign_in_provider: "password" },
    }).firestore();
    await assertSucceeds(getDocs(collection(adminDb, "incidents")));
    await assertSucceeds(
      updateDoc(doc(adminDb, "incidents", "INC-RES-1"), {
        status: "resolved",
        resolvedBy: "Campus Administrator",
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
    validBatch.set(doc(db, "counters", "2026"), { last: 1, lastIncidentId: "CIR-2026-000001" });
    validBatch.set(doc(db, "incidents", "CIR-2026-000001"), baseIncident("CIR-2026-000001", "guest-id", { anonymous: false }));
    validBatch.set(doc(db, "incidents", "CIR-2026-000001", "private", "reporter"), {
      incidentId: "CIR-2026-000001",
      ownerId: "guest-id",
      reporterName: "Asha Rao",
      universityId: "2024CS0142",
      reporterRole: "student",
      updatedAt: serverTimestamp(),
    });
    await assertSucceeds(validBatch.commit());

    // Anonymous report with /private/reporter must fail
    const anonPiiBatch = writeBatch(db);
    anonPiiBatch.set(doc(db, "counters", "2026"), { last: 2, lastIncidentId: "CIR-2026-000002" });
    anonPiiBatch.set(doc(db, "incidents", "CIR-2026-000002"), baseIncident("CIR-2026-000002", "guest-id", { anonymous: true }));
    anonPiiBatch.set(doc(db, "incidents", "CIR-2026-000002", "private", "reporter"), {
      incidentId: "CIR-2026-000002",
      ownerId: "guest-id",
      reporterName: "Should Fail",
      universityId: "2024CS0999",
      reporterRole: "student",
      updatedAt: serverTimestamp(),
    });
    await assertFails(anonPiiBatch.commit());

    // Wrong private docId must fail
    const badDocIdBatch = writeBatch(db);
    badDocIdBatch.set(doc(db, "counters", "2026"), { last: 2, lastIncidentId: "CIR-2026-000002" });
    badDocIdBatch.set(doc(db, "incidents", "CIR-2026-000002"), baseIncident("CIR-2026-000002", "guest-id", { anonymous: false }));
    badDocIdBatch.set(doc(db, "incidents", "CIR-2026-000002", "private", "other"), {
      incidentId: "CIR-2026-000002",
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
    const adminDb = testEnv.authenticatedContext(ADMIN_UID, {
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
    const noQueueBatch = writeBatch(guestDb);
    noQueueBatch.set(doc(guestDb, "counters", "2026"), { last: 1, lastIncidentId: "CIR-2026-000001" });
    noQueueBatch.set(
      doc(guestDb, "incidents", "CIR-2026-000001"),
      baseIncident("CIR-2026-000001", "guest-sec", { severity: "high", priority: "high", humanReviewRequired: true })
    );
    await assertFails(noQueueBatch.commit());

    // High severity WITH reviewQueue succeeds
    const batch = writeBatch(guestDb);
    batch.set(doc(guestDb, "counters", "2026"), { last: 1, lastIncidentId: "CIR-2026-000001" });
    batch.set(
      doc(guestDb, "incidents", "CIR-2026-000001"),
      baseIncident("CIR-2026-000001", "guest-sec", { severity: "high", priority: "high", humanReviewRequired: true })
    );
    batch.set(doc(guestDb, "reviewQueue", "CIR-2026-000001"), baseReview("CIR-2026-000001", "guest-sec"));
    await assertSucceeds(batch.commit());

    // Non-admin cannot resolve or delete own incident
    await assertFails(
      updateDoc(doc(guestDb, "incidents", "CIR-2026-000001"), {
        status: "resolved",
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(deleteDoc(doc(guestDb, "incidents", "CIR-2026-000001")));
  });

  it("12. rejects incident creation without a matching counter increment, and rejects counter skip/lower/list/delete", async () => {
    const guestA = testEnv.authenticatedContext("guest-c1", {
      firebase: { sign_in_provider: "anonymous" },
    }).firestore();
    const guestB = testEnv.authenticatedContext("guest-c2", {
      firebase: { sign_in_provider: "anonymous" },
    }).firestore();

    // Incident without counter update fails
    await assertFails(
      setDoc(doc(guestA, "incidents", "CIR-2026-000001"), baseIncident("CIR-2026-000001", "guest-c1"))
    );

    // Skipping directly to 2 fails
    const skipBatch = writeBatch(guestA);
    skipBatch.set(doc(guestA, "counters", "2026"), { last: 2, lastIncidentId: "CIR-2026-000002" });
    skipBatch.set(doc(guestA, "incidents", "CIR-2026-000002"), baseIncident("CIR-2026-000002", "guest-c1"));
    await assertFails(skipBatch.commit());

    // Two concurrent transactions receive distinct sequential IDs
    const createWithCounter = async (db: typeof guestA, ownerId: string) =>
      runTransaction(db, async (tx) => {
        const counterRef = doc(db, "counters", "2026");
        const snap = await tx.get(counterRef);
        const nextLast = (snap.exists() ? Number(snap.data().last) : 0) + 1;
        const incidentId = `CIR-2026-${String(nextLast).padStart(6, "0")}`;
        tx.set(counterRef, { last: nextLast, lastIncidentId: incidentId });
        tx.set(doc(db, "incidents", incidentId), baseIncident(incidentId, ownerId));
        return incidentId;
      });

    const [idA, idB] = await Promise.all([
      createWithCounter(guestA, "guest-c1"),
      createWithCounter(guestB, "guest-c2"),
    ]);
    expect(idA).not.toBe(idB);
    expect([idA, idB].sort()).toEqual(["CIR-2026-000001", "CIR-2026-000002"]);

    // Lowering counter or listing/deleting counters fails
    const lowerBatch = writeBatch(guestA);
    lowerBatch.set(doc(guestA, "counters", "2026"), { last: 1, lastIncidentId: "CIR-2026-000001" });
    lowerBatch.set(doc(guestA, "incidents", "CIR-2026-000001"), baseIncident("CIR-2026-000001", "guest-c1"));
    await assertFails(lowerBatch.commit());

    await assertFails(getDocs(collection(guestA, "counters")));
    await assertFails(deleteDoc(doc(guestA, "counters", "2026")));
  });

  it("13. allows past createdAt ONLY for verified admin creating isSampleData==true records within 45 days", async () => {
    const adminDb = testEnv.authenticatedContext(ADMIN_UID, {
      email_verified: true,
      firebase: { sign_in_provider: "password" },
    }).firestore();
    const guestDb = testEnv.authenticatedContext("guest-backdate", {
      firebase: { sign_in_provider: "anonymous" },
    }).firestore();

    const dayMs = 86_400_000;
    const validPastTs = Timestamp.fromMillis(Date.now() - 10 * dayMs);
    const tooOldTs = Timestamp.fromMillis(Date.now() - 60 * dayMs);
    const futureTs = Timestamp.fromMillis(Date.now() + 2 * dayMs);
    const statusKey = "a".repeat(64);
    const statusKeyFail = "b".repeat(64);

    // Valid admin backdated sample incident + publicStatus + reviewQueue succeeds
    const validBatch = writeBatch(adminDb);
    validBatch.set(doc(adminDb, "counters", "2026"), { last: 1, lastIncidentId: "CIR-2026-000001" });
    validBatch.set(
      doc(adminDb, "incidents", "CIR-2026-000001"),
      baseIncident("CIR-2026-000001", ADMIN_UID, {
        isSampleData: true,
        severity: "high",
        priority: "high",
        humanReviewRequired: true,
        publicStatusKey: statusKey,
        createdAt: validPastTs,
      })
    );
    validBatch.set(doc(adminDb, "publicStatus", statusKey), {
      statusKey,
      incidentId: "CIR-2026-000001",
      ownerId: ADMIN_UID,
      status: "unresolved",
      incidentType: "maintenance",
      severity: "high",
      location: "Academic Block A",
      statusNote: "Sample received.",
      createdAt: validPastTs,
      updatedAt: serverTimestamp(),
    });
    validBatch.set(doc(adminDb, "reviewQueue", "CIR-2026-000001"), {
      ...baseReview("CIR-2026-000001", ADMIN_UID),
      createdAt: validPastTs,
    });
    await assertSucceeds(validBatch.commit());

    // Admin backdating a NON-sample incident must fail
    const nonSampleBatch = writeBatch(adminDb);
    nonSampleBatch.set(doc(adminDb, "counters", "2026"), { last: 2, lastIncidentId: "CIR-2026-000002" });
    nonSampleBatch.set(
      doc(adminDb, "incidents", "CIR-2026-000002"),
      baseIncident("CIR-2026-000002", ADMIN_UID, {
        createdAt: validPastTs,
      })
    );
    await assertFails(nonSampleBatch.commit());

    // Admin backdating >46 days ago must fail
    const tooOldBatch = writeBatch(adminDb);
    tooOldBatch.set(doc(adminDb, "counters", "2026"), { last: 2, lastIncidentId: "CIR-2026-000002" });
    tooOldBatch.set(
      doc(adminDb, "incidents", "CIR-2026-000002"),
      baseIncident("CIR-2026-000002", ADMIN_UID, {
        isSampleData: true,
        createdAt: tooOldTs,
      })
    );
    await assertFails(tooOldBatch.commit());

    // Admin setting a future createdAt on sample must fail
    const futureBatch = writeBatch(adminDb);
    futureBatch.set(doc(adminDb, "counters", "2026"), { last: 2, lastIncidentId: "CIR-2026-000002" });
    futureBatch.set(
      doc(adminDb, "incidents", "CIR-2026-000002"),
      baseIncident("CIR-2026-000002", ADMIN_UID, {
        isSampleData: true,
        createdAt: futureTs,
      })
    );
    await assertFails(futureBatch.commit());

    // Guest backdating (even trying isSampleData: true) must fail
    const guestBatch = writeBatch(guestDb);
    guestBatch.set(doc(guestDb, "counters", "2026"), { last: 2, lastIncidentId: "CIR-2026-000002" });
    guestBatch.set(
      doc(guestDb, "incidents", "CIR-2026-000002"),
      baseIncident("CIR-2026-000002", "guest-backdate", {
        isSampleData: true,
        publicStatusKey: statusKeyFail,
        createdAt: validPastTs,
      })
    );
    await assertFails(guestBatch.commit());
  });
});
