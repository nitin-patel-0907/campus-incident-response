import {
  doc,
  runTransaction,
  serverTimestamp,
  writeBatch,
} from "firebase/firestore";
import { getAdminDb } from "@/lib/firebase/client";
import {
  buildPublicStatusSyncUpdate,
  purgeAllComplaintsInFirestore,
  type PurgeProgress,
} from "@/lib/firebase/adminMaintenance";
import { formatComplaintId, getIstYear } from "@/lib/utils/complaintId";
import { computePublicStatusKey, generateTrackingCode } from "@/lib/utils/publicTracking";
import { BLUEPRINT_LIMITS, clampStr, isAlwaysReviewCategory } from "@/lib/validation/incidentEngine";

export interface SampleComplaintSeed {
  incidentType: string;
  severity: "low" | "medium" | "high" | "critical";
  priority: "low" | "medium" | "high" | "critical" | "urgent";
  location: string;
  description: string;
  targetStatus: "unresolved" | "in_progress" | "resolved" | "spam";
  anonymous: boolean;
  reporterName?: string;
  universityId?: string;
  reporterRole?: "student" | "faculty" | "staff" | "other";
  contact?: string;
  reviewExplanation: string;
  reviewReasons: string[];
  immediateActions: string[];
  resolutionFeedback?: string;
  spamReason?: string;
  source: "gemini" | "heuristic_fallback";
  confidenceScore?: number;
}

export const SAMPLE_INDIAN_COMPLAINTS: ReadonlyArray<SampleComplaintSeed> = [
  {
    incidentType: "ragging",
    severity: "critical",
    priority: "urgent",
    location: "Boys Hostel Block B, 2nd Floor",
    description:
      "Senior students stopped four first-year residents in the corridor after 11 PM, took their phones, and forced them to stand outside Room 214 for introductions.",
    targetStatus: "in_progress",
    anonymous: false,
    reporterName: "Rohan Kulkarni",
    universityId: "2026ME0118",
    reporterRole: "student",
    contact: "9876543210",
    reviewExplanation: "Ragging complaint routed straight to Anti-Ragging committee review.",
    reviewReasons: ["Mandatory human review category: ragging", "Critical hostel safety report"],
    immediateActions: [
      "Notify hostel warden and Anti-Ragging Squad immediately.",
      "Move affected students to a supervised room.",
      "Preserve corridor CCTV footage for inquiry.",
    ],
    source: "gemini",
    confidenceScore: 94,
  },
  {
    incidentType: "sexual_harassment",
    severity: "high",
    priority: "urgent",
    location: "Academic Block A, Corridor",
    description:
      "Repeated unwelcome remarks and blocking the east stairwell near Room 204 after evening practical lab hours.",
    targetStatus: "in_progress",
    anonymous: true,
    reviewExplanation: "Confidential complaint routed for ICC human review.",
    reviewReasons: ["Mandatory human review category: sexual_harassment", "High safety priority"],
    immediateActions: [
      "Route strictly to Internal Complaints Committee (ICC).",
      "Share Women's Helpline 181 and Tele-MANAS 14416.",
      "Keep all details confidential.",
    ],
    source: "gemini",
    confidenceScore: 91,
  },
  {
    incidentType: "fire_electrical",
    severity: "high",
    priority: "high",
    location: "Boys Hostel Block A, Washroom",
    description:
      "Sparks and a strong burning plastic smell are coming from the geyser switchboard on the ground floor near the washbasin.",
    targetStatus: "unresolved",
    anonymous: true,
    reviewExplanation: "Potential electrical fire hazard requiring urgent maintenance check.",
    reviewReasons: ["High-severity electrical hazard"],
    immediateActions: [
      "Switch off the floor MCB if safe to do so.",
      "Alert hostel caretaker and campus electrician.",
      "Keep students away from the damp wall panel.",
    ],
    source: "gemini",
    confidenceScore: 89,
  },
  {
    incidentType: "hostel_mess_water",
    severity: "medium",
    priority: "medium",
    location: "Main Hostel Mess",
    description:
      "Drinking water cooler filter is leaking onto the floor and afternoon dal tasted stale; several students skipped lunch.",
    targetStatus: "unresolved",
    anonymous: false,
    reporterName: "Sneha Verma",
    universityId: "2025BT0084",
    reporterRole: "student",
    reviewExplanation: "Mess hygiene and drinking water complaint for hostel committee.",
    reviewReasons: [],
    immediateActions: [
      "Inspect water cooler RO filter and kitchen storage.",
      "Request mess supervisor sample check before dinner.",
    ],
    source: "gemini",
    confidenceScore: 86,
  },
  {
    incidentType: "theft",
    severity: "medium",
    priority: "high",
    location: "Central Library, Reading Hall",
    description:
      "Black laptop sleeve with a Casio calculator went missing from reading table 14 while the student stepped out for five minutes.",
    targetStatus: "in_progress",
    anonymous: false,
    reporterName: "Arjun Nair",
    universityId: "2024CS0142",
    reporterRole: "student",
    reviewExplanation: "Theft report under campus security CCTV review.",
    reviewReasons: ["Campus security footage check requested"],
    immediateActions: [
      "Check library entry/exit register and CCTV between 2 PM and 3 PM.",
      "Notify Campus Security desk.",
    ],
    source: "gemini",
    confidenceScore: 84,
  },
  {
    incidentType: "medical",
    severity: "critical",
    priority: "urgent",
    location: "Sports Ground & Pavilion",
    description:
      "A student collapsed during evening football practice due to severe dehydration and needed immediate Campus Health Centre support.",
    targetStatus: "resolved",
    anonymous: false,
    reporterName: "Priya Deshmukh",
    universityId: "2024EC0053",
    reporterRole: "student",
    reviewExplanation: "Medical emergency handled by Campus Health Centre.",
    reviewReasons: ["Critical medical incident"],
    immediateActions: [
      "Dispatch Campus Health Centre stretcher team.",
      "Call 108 ambulance if unconscious.",
    ],
    resolutionFeedback:
      "Campus Health Centre doctor treated the student for dehydration and informed parents. Student is stable and discharged.",
    source: "gemini",
    confidenceScore: 96,
  },
  {
    incidentType: "cyber",
    severity: "medium",
    priority: "medium",
    location: "Admin & Placement Cell",
    description:
      "A fake WhatsApp group using the college logo is asking final-year students to pay Rs 500 UPI registration fee for a placement drive.",
    targetStatus: "resolved",
    anonymous: true,
    reviewExplanation: "Cyber fraud alert verified with Training & Placement Office.",
    reviewReasons: [],
    immediateActions: [
      "Warn students not to send any UPI payment.",
      "Report the fake group and advise calling 1930 if money was sent.",
    ],
    resolutionFeedback:
      "Placement Cell issued an official circular clarifying drives are free and reported the phone number to the cyber cell.",
    source: "gemini",
    confidenceScore: 90,
  },
  {
    incidentType: "damage",
    severity: "low",
    priority: "low",
    location: "Academic Block B, Room 108",
    description:
      "Ceiling fan regulator is sparking slightly and two wooden window latches are loose in the corner lecture hall.",
    targetStatus: "resolved",
    anonymous: false,
    reporterName: "Dr. Kavita Iyer",
    universityId: "FAC-EE-019",
    reporterRole: "faculty",
    reviewExplanation: "Routine classroom maintenance completed by estates team.",
    reviewReasons: [],
    immediateActions: [
      "Schedule electrician and carpenter visit after 4 PM classes.",
    ],
    resolutionFeedback:
      "Fan regulator replaced and both window latches repaired by the Estates & Maintenance team.",
    source: "heuristic_fallback",
  },
  {
    incidentType: "other",
    severity: "low",
    priority: "low",
    location: "Main Gate",
    description: "testing 12345 hello hello just checking if this complaint form works",
    targetStatus: "spam",
    anonymous: true,
    reviewExplanation: "Likely test submission with no safety issue.",
    reviewReasons: [],
    immediateActions: ["Mark as invalid if confirmed as a test."],
    spamReason: "Test submission with no actionable complaint details.",
    source: "heuristic_fallback",
  },
  {
    incidentType: "other",
    severity: "low",
    priority: "low",
    location: "Campus Grounds",
    description: "free recharge cashback link join telegram channel for cheap exam notes",
    targetStatus: "spam",
    anonymous: true,
    reviewExplanation: "Promotional spam message unrelated to campus safety.",
    reviewReasons: [],
    immediateActions: ["Flag as spam and exclude from active metrics."],
    spamReason: "Promotional spam link unrelated to campus safety.",
    source: "heuristic_fallback",
  },
];

export interface ResetAndSeedProgress {
  stage: string;
  current: number;
  total: number;
  purgeProgress?: PurgeProgress;
}

/**
 * Deletes every previous complaint across incidents, private/reporter, reviewQueue (incl. orphans),
 * and publicStatus, then immediately creates 10 fresh Indian campus sample complaints using real
 * sequential CIR-YYYY-NNNNNN transactions and proper admin status updates.
 */
export async function resetAllAndLoadTenSamplesInFirestore(params: {
  adminUid: string;
  adminLabel: string;
  onProgress?: (progress: ResetAndSeedProgress) => void;
}): Promise<{ deletedIncidents: number; createdIds: string[] }> {
  const adminDb = getAdminDb();

  // Step 1: Purge all previous complaints cleanly
  const purge = await purgeAllComplaintsInFirestore({
    adminUid: params.adminUid,
    adminLabel: params.adminLabel,
    onProgress: (p) => {
      params.onProgress?.({
        stage: p.phase,
        current: p.deletedIncidents,
        total: Math.max(1, p.totalEstimate),
        purgeProgress: p,
      });
    },
  });

  // Step 2: Create 10 fresh Indian campus complaints using atomic CIR-YYYY-NNNNNN transactions
  const year = getIstYear();
  const counterRef = doc(adminDb, "counters", year);
  const createdIds: string[] = [];

  for (let i = 0; i < SAMPLE_INDIAN_COMPLAINTS.length; i++) {
    const sample = SAMPLE_INDIAN_COMPLAINTS[i];
    const trackingCode = generateTrackingCode();
    const needsReview =
      sample.severity === "high" ||
      sample.severity === "critical" ||
      isAlwaysReviewCategory(sample.incidentType) ||
      sample.targetStatus === "in_progress";

    params.onProgress?.({
      stage: `Loading sample complaint ${i + 1} of ${SAMPLE_INDIAN_COMPLAINTS.length}...`,
      current: i + 1,
      total: SAMPLE_INDIAN_COMPLAINTS.length,
    });

    const assignedId = await runTransaction(adminDb, async (tx) => {
      const counterSnap = await tx.get(counterRef);
      const prevLast = counterSnap.exists() ? Number(counterSnap.data().last) : 0;
      const nextSeq = Number.isInteger(prevLast) && prevLast >= 0 ? prevLast + 1 : 1;
      const incidentId = formatComplaintId(year, nextSeq);
      const publicStatusKey = await computePublicStatusKey(incidentId, trackingCode);

      if (counterSnap.exists()) {
        tx.update(counterRef, { last: nextSeq, lastIncidentId: incidentId });
      } else {
        tx.set(counterRef, { last: nextSeq, lastIncidentId: incidentId });
      }

      const incidentPayload: Record<string, unknown> = {
        incidentId,
        ownerId: params.adminUid,
        incidentType: sample.incidentType,
        severity: sample.severity,
        priority: sample.priority,
        location: clampStr(sample.location, BLUEPRINT_LIMITS.locationMax),
        description: clampStr(sample.description, BLUEPRINT_LIMITS.descriptionMax),
        status: "unresolved",
        anonymous: sample.anonymous,
        humanReviewRequired: needsReview,
        reviewReasons: sample.reviewReasons.slice(0, 5),
        reviewExplanation: clampStr(sample.reviewExplanation, 500),
        immediateActions: sample.immediateActions.slice(0, 6),
        resolutionReason: "Submitted as unresolved for campus review.",
        source: sample.source,
        publicStatusKey,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      if (sample.source === "gemini" && typeof sample.confidenceScore === "number") {
        incidentPayload.confidenceScore = sample.confidenceScore;
      }

      tx.set(doc(adminDb, "incidents", incidentId), incidentPayload);

      if (!sample.anonymous && sample.reporterName && sample.universityId) {
        const privPayload: Record<string, unknown> = {
          incidentId,
          ownerId: params.adminUid,
          reporterName: clampStr(sample.reporterName, BLUEPRINT_LIMITS.displayNameMax),
          universityId: clampStr(sample.universityId, BLUEPRINT_LIMITS.universityIdMax),
          reporterRole: sample.reporterRole || "student",
          updatedAt: serverTimestamp(),
        };
        if (sample.contact) {
          privPayload.contact = clampStr(sample.contact, BLUEPRINT_LIMITS.contactMax);
        }
        tx.set(doc(adminDb, "incidents", incidentId, "private", "reporter"), privPayload);
      }

      tx.set(doc(adminDb, "publicStatus", publicStatusKey), {
        statusKey: publicStatusKey,
        incidentId,
        ownerId: params.adminUid,
        status: "unresolved",
        incidentType: sample.incidentType,
        severity: sample.severity,
        location: clampStr(sample.location, BLUEPRINT_LIMITS.locationMax),
        statusNote: "Complaint received and awaiting review.",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (needsReview) {
        tx.set(doc(adminDb, "reviewQueue", incidentId), {
          incidentId,
          ownerId: params.adminUid,
          status: "pending",
          priority: sample.priority === "critical" ? "urgent" : sample.priority,
          incidentType: sample.incidentType,
          location: clampStr(sample.location, BLUEPRINT_LIMITS.locationMax),
          descriptionSummary: clampStr(sample.description, 480),
          explanation: clampStr(sample.reviewExplanation, 500),
          reasons: sample.reviewReasons.slice(0, 5),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      return { incidentId, publicStatusKey };
    });

    createdIds.push(assignedId.incidentId);

    // Step 3: Transition non-unresolved samples cleanly to in_progress / resolved / spam
    if (sample.targetStatus !== "unresolved") {
      const batch = writeBatch(adminDb);
      const incRef = doc(adminDb, "incidents", assignedId.incidentId);
      const pubRef = doc(adminDb, "publicStatus", assignedId.publicStatusKey);
      const revRef = doc(adminDb, "reviewQueue", assignedId.incidentId);

      if (sample.targetStatus === "in_progress") {
        batch.update(incRef, {
          status: "in_progress",
          humanReviewRequired: true,
          updatedAt: serverTimestamp(),
        });
        batch.update(
          pubRef,
          buildPublicStatusSyncUpdate({
            status: "in_progress",
            statusNote: "Under active review by campus safety team.",
          })
        );
        if (needsReview) {
          batch.update(revRef, {
            status: "in_review",
            reviewerId: clampStr(params.adminLabel, 120),
            reviewerUid: params.adminUid,
            updatedAt: serverTimestamp(),
          });
        }
      } else if (sample.targetStatus === "resolved") {
        const note =
          sample.resolutionFeedback || "Resolved by campus safety team.";
        batch.update(incRef, {
          status: "resolved",
          resolvedBy: clampStr(params.adminLabel, 120),
          resolvedAt: serverTimestamp(),
          resolutionFeedback: clampStr(note, 1000),
          resolutionReason: "Verified and resolved by administrator.",
          updatedAt: serverTimestamp(),
        });
        batch.update(
          pubRef,
          buildPublicStatusSyncUpdate({
            status: "resolved",
            statusNote: clampStr(note, 240),
            includeResolvedAt: "set",
          })
        );
        if (needsReview) {
          batch.update(revRef, {
            status: "completed",
            reviewerId: clampStr(params.adminLabel, 120),
            reviewerUid: params.adminUid,
            decision: "approve",
            notes: clampStr(note, 1000),
            updatedAt: serverTimestamp(),
          });
        }
      } else if (sample.targetStatus === "spam") {
        const reason = sample.spamReason || "Marked as spam during review.";
        batch.update(incRef, {
          status: "spam",
          spamReason: clampStr(reason, 300),
          isGibberish: false,
          resolutionReason: "Flagged as invalid / spam.",
          updatedAt: serverTimestamp(),
        });
        batch.update(
          pubRef,
          buildPublicStatusSyncUpdate({
            status: "spam",
            statusNote: "Closed as invalid submission.",
          })
        );
      }

      await batch.commit();
    }
  }

  // Final audit log entry
  const logId = `LOG-RESET-${Date.now()}`;
  const auditBatch = writeBatch(adminDb);
  auditBatch.set(doc(adminDb, "auditLogs", logId), {
    logId,
    ownerId: params.adminUid,
    incidentId: `RESET-${Date.now()}`,
    action: "Reset & Loaded 10 Samples",
    complianceStatus: "Completed",
    status: "completed",
    details: clampStr(
      `Reset by ${params.adminLabel}: deleted ${purge.deletedIncidents} old complaints and loaded ${createdIds.length} fresh Indian campus sample complaints.`,
      BLUEPRINT_LIMITS.actionDetailsMax
    ),
    automated: false,
    policiesChecked: ["Full Purge", "Sample Reset", "Audit Trail Preserved"],
    createdAt: serverTimestamp(),
  });
  await auditBatch.commit();

  return { deletedIncidents: purge.deletedIncidents, createdIds };
}
