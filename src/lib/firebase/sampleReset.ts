import {
  Timestamp,
  collection,
  doc,
  getCountFromServer,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
} from "firebase/firestore";
import { getAdminDb } from "@/lib/firebase/client";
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
  daysAgo: number;
  hoursAgoOffset: number;
  resolutionDelayHours?: number;
  reviewExplanation: string;
  reviewReasons: string[];
  immediateActions: string[];
  resolutionFeedback?: string;
  spamReason?: string;
  source: "gemini" | "heuristic_fallback";
  confidenceScore?: number;
}

/**
 * 20 fictional Indian campus safety complaints.
 * Every `location` matches an exact entry in DEFAULT_CAMPUS_LOCATIONS.
 * Floor/room/wing details are included in `description`.
 * No real people, no emails, no phone numbers, and no `contact` field.
 */
export const SAMPLE_INDIAN_COMPLAINTS: ReadonlyArray<SampleComplaintSeed> = [
  // --- Recent (0–10 days ago): 10 complaints ---
  {
    incidentType: "ragging",
    severity: "critical",
    priority: "urgent",
    location: "Boys Hostel",
    description:
      "Senior students stopped four first-year residents on the 2nd floor corridor outside Room 214 after 11 PM, took their phones temporarily, and forced them to stand for verbal introductions.",
    targetStatus: "in_progress",
    anonymous: false,
    reporterName: "Rohan Kulkarni",
    universityId: "2026ME0118",
    reporterRole: "student",
    daysAgo: 1,
    hoursAgoOffset: 3,
    reviewExplanation: "Ragging complaint routed straight to Anti-Ragging committee review.",
    reviewReasons: ["Mandatory human review category: ragging", "Critical hostel safety report"],
    immediateActions: [
      "Notify hostel warden and Anti-Ragging Squad immediately.",
      "Move affected students to a supervised room.",
      "Preserve 2nd floor corridor CCTV footage for inquiry.",
    ],
    source: "gemini",
    confidenceScore: 95,
  },
  {
    incidentType: "sexual_harassment",
    severity: "high",
    priority: "urgent",
    location: "Academic Block A",
    description:
      "Repeated unwelcome remarks and blocking the east stairwell near Room 204 after evening practical lab hours.",
    targetStatus: "in_progress",
    anonymous: true,
    daysAgo: 2,
    hoursAgoOffset: 5,
    reviewExplanation: "Confidential complaint routed for ICC human review.",
    reviewReasons: ["Mandatory human review category: sexual_harassment", "High safety priority"],
    immediateActions: [
      "Route strictly to Internal Complaints Committee (ICC).",
      "Share Women's Helpline 181 and Tele-MANAS 14416.",
      "Keep all case records strictly confidential.",
    ],
    source: "gemini",
    confidenceScore: 92,
  },
  {
    incidentType: "fire_electrical",
    severity: "high",
    priority: "high",
    location: "Boys Hostel",
    description:
      "Sparks and a strong burning plastic smell are coming from the geyser switchboard near the ground floor washbasin next to Wing A stairs.",
    targetStatus: "unresolved",
    anonymous: true,
    daysAgo: 0,
    hoursAgoOffset: 4,
    reviewExplanation: "Potential electrical fire hazard requiring urgent maintenance inspection.",
    reviewReasons: ["High-severity electrical hazard"],
    immediateActions: [
      "Switch off the floor MCB if safe to do so.",
      "Alert hostel caretaker and campus electrician.",
      "Keep residents away from the damp wall panel.",
    ],
    source: "gemini",
    confidenceScore: 90,
  },
  {
    incidentType: "hostel_mess_water",
    severity: "medium",
    priority: "medium",
    location: "Hostel Mess",
    description:
      "Drinking water cooler filter near the north dining hall counter is leaking onto the floor and afternoon dal tasted stale; several students skipped lunch.",
    targetStatus: "unresolved",
    anonymous: false,
    reporterName: "Sneha Verma",
    universityId: "2025BT0084",
    reporterRole: "student",
    daysAgo: 1,
    hoursAgoOffset: 9,
    reviewExplanation: "Mess hygiene and drinking water complaint for hostel committee.",
    reviewReasons: [],
    immediateActions: [
      "Inspect water cooler RO filter and kitchen storage.",
      "Request mess supervisor sample check before dinner.",
    ],
    source: "gemini",
    confidenceScore: 87,
  },
  {
    incidentType: "theft",
    severity: "medium",
    priority: "high",
    location: "Central Library",
    description:
      "Black laptop sleeve with a Casio scientific calculator went missing from reading table 14 on the 1st floor reading hall while the student stepped out briefly.",
    targetStatus: "in_progress",
    anonymous: false,
    reporterName: "Arjun Nair",
    universityId: "2024CS0142",
    reporterRole: "student",
    daysAgo: 3,
    hoursAgoOffset: 6,
    reviewExplanation: "Theft report under campus security CCTV review.",
    reviewReasons: ["Campus security footage check requested"],
    immediateActions: [
      "Check library entry/exit register and CCTV between 2 PM and 3 PM.",
      "Notify Campus Security desk.",
    ],
    source: "gemini",
    confidenceScore: 85,
  },
  {
    incidentType: "medical",
    severity: "critical",
    priority: "urgent",
    location: "Sports Complex",
    description:
      "A student collapsed beside the south football pavilion during evening practice due to severe dehydration and required immediate medical attention.",
    targetStatus: "resolved",
    anonymous: false,
    reporterName: "Priya Deshmukh",
    universityId: "2024EC0053",
    reporterRole: "student",
    daysAgo: 4,
    hoursAgoOffset: 2,
    resolutionDelayHours: 3,
    reviewExplanation: "Medical emergency handled promptly by Campus Health Centre.",
    reviewReasons: ["Critical medical incident"],
    immediateActions: [
      "Dispatch Campus Health Centre stretcher team.",
      "Call 108 ambulance if unconscious.",
    ],
    resolutionFeedback:
      "Campus Health Centre doctor treated the student for dehydration and informed parents. Student recovered and was discharged.",
    source: "gemini",
    confidenceScore: 96,
  },
  {
    incidentType: "cyber",
    severity: "medium",
    priority: "medium",
    location: "Administrative Block",
    description:
      "A fake WhatsApp group using the college logo is asking final-year students to pay Rs 500 UPI registration fee for a placement drive outside the Training & Placement Cell.",
    targetStatus: "resolved",
    anonymous: true,
    daysAgo: 6,
    hoursAgoOffset: 4,
    resolutionDelayHours: 18,
    reviewExplanation: "Cyber fraud alert verified with Training & Placement Office.",
    reviewReasons: [],
    immediateActions: [
      "Warn students not to send any UPI payment.",
      "Report the fake group and advise calling 1930 if money was sent.",
    ],
    resolutionFeedback:
      "Placement Cell issued an official circular confirming drives are free and reported the fraudulent group to the cyber cell.",
    source: "gemini",
    confidenceScore: 91,
  },
  {
    incidentType: "discrimination",
    severity: "high",
    priority: "high",
    location: "Department Block",
    description:
      "A student reported repeated caste-based slurs during project team allocation outside Lab 302 and asked for neutral committee intervention.",
    targetStatus: "in_progress",
    anonymous: true,
    daysAgo: 5,
    hoursAgoOffset: 7,
    reviewExplanation: "Discrimination report queued for SC/ST Cell and Equal Opportunity Cell review.",
    reviewReasons: ["Sensitive discrimination complaint", "High safety priority"],
    immediateActions: [
      "Escalate confidentially to Equal Opportunity Cell.",
      "Reassign project supervision pending fair inquiry.",
    ],
    source: "gemini",
    confidenceScore: 89,
  },
  {
    incidentType: "other",
    severity: "low",
    priority: "low",
    location: "Campus Security / Main Gate",
    description: "testing 12345 hello hello just checking if this complaint portal works",
    targetStatus: "spam",
    anonymous: true,
    daysAgo: 2,
    hoursAgoOffset: 10,
    reviewExplanation: "Likely test submission with no safety issue.",
    reviewReasons: [],
    immediateActions: ["Mark as invalid if confirmed as a test."],
    spamReason: "Test submission with no actionable complaint details.",
    source: "heuristic_fallback",
  },
  {
    incidentType: "damage",
    severity: "low",
    priority: "low",
    location: "Academic Block B",
    description:
      "Water seepage near the ceiling beam and two broken bench hinges inside Room 108 on the ground floor make the back row unsafe to sit on.",
    targetStatus: "unresolved",
    anonymous: false,
    reporterName: "Dr. Kavita Iyer",
    universityId: "FAC-EE-019",
    reporterRole: "faculty",
    daysAgo: 8,
    hoursAgoOffset: 2,
    reviewExplanation: "Classroom infrastructure repair request for Estates & Maintenance.",
    reviewReasons: [],
    immediateActions: [
      "Cordon off the damaged back row benches.",
      "Schedule Estates & Maintenance carpentry and seepage check.",
    ],
    source: "heuristic_fallback",
  },

  // --- Mid-window (11–24 days ago): 5 complaints ---
  {
    incidentType: "harassment",
    severity: "high",
    priority: "high",
    location: "Girls Hostel",
    description:
      "A student received repeated intimidating messages from a senior after refusing to cover hostel gate attendance near the reception desk.",
    targetStatus: "in_progress",
    anonymous: true,
    daysAgo: 12,
    hoursAgoOffset: 5,
    reviewExplanation: "Harassment complaint routed for mandatory human review.",
    reviewReasons: ["Mandatory human review category: harassment", "High severity report"],
    immediateActions: [
      "Connect complainant with Hostel Warden and Grievance Committee.",
      "Preserve submitted message timestamps for inquiry.",
    ],
    source: "gemini",
    confidenceScore: 88,
  },
  {
    incidentType: "hostel_mess_water",
    severity: "medium",
    priority: "medium",
    location: "Canteen",
    description:
      "Stale samosas were served twice this week near counter 2 and the handwash tap beside the seating area had no running water during lunch break.",
    targetStatus: "resolved",
    anonymous: false,
    reporterName: "Meenakshi Joshi",
    universityId: "2025BA0207",
    reporterRole: "student",
    daysAgo: 15,
    hoursAgoOffset: 4,
    resolutionDelayHours: 26,
    reviewExplanation: "Canteen hygiene and water supply issue logged for review.",
    reviewReasons: [],
    immediateActions: [
      "Inspect canteen food storage and tap supply line.",
      "Issue warning notice to vendor if non-compliant.",
    ],
    resolutionFeedback:
      "Food committee inspected the kitchen, restored running water at the handwash basin, and fined the vendor for improper oil reuse.",
    source: "gemini",
    confidenceScore: 84,
  },
  {
    incidentType: "theft",
    severity: "medium",
    priority: "medium",
    location: "Parking Area",
    description:
      "A dark blue bicycle locked near Rack C at the two-wheeler parking shed went missing between 9 AM and 4 PM during lecture hours.",
    targetStatus: "unresolved",
    anonymous: false,
    reporterName: "Karanveer Singh",
    universityId: "2024CE0091",
    reporterRole: "student",
    daysAgo: 18,
    hoursAgoOffset: 6,
    reviewExplanation: "Bicycle theft report assigned to Campus Security.",
    reviewReasons: [],
    immediateActions: [
      "Review main gate exit camera footage for Rack C area.",
      "Remind students to use double U-locks at night.",
    ],
    source: "heuristic_fallback",
  },
  {
    incidentType: "medical",
    severity: "high",
    priority: "high",
    location: "Campus Health Centre",
    description:
      "Long wait after 8 PM with no duty nurse available when a student arrived with a sprained ankle from the badminton court.",
    targetStatus: "resolved",
    anonymous: false,
    reporterName: "Ananya Chatterjee",
    universityId: "2023PH0044",
    reporterRole: "student",
    daysAgo: 21,
    hoursAgoOffset: 3,
    resolutionDelayHours: 52,
    reviewExplanation: "Health centre staffing gap reviewed with Chief Medical Officer.",
    reviewReasons: ["High-severity medical access complaint"],
    immediateActions: [
      "Verify night-shift duty roster and emergency bell.",
      "Publish on-call doctor phone list outside the clinic entrance.",
    ],
    resolutionFeedback:
      "CMO updated the night duty roster to guarantee one resident nurse after 8 PM and mounted an illuminated call button outside triage.",
    source: "gemini",
    confidenceScore: 86,
  },
  {
    incidentType: "other",
    severity: "low",
    priority: "low",
    location: "Auditorium",
    description: "free recharge cashback link join telegram channel for cheap exam notes",
    targetStatus: "spam",
    anonymous: true,
    daysAgo: 14,
    hoursAgoOffset: 11,
    reviewExplanation: "Promotional spam message unrelated to campus safety.",
    reviewReasons: [],
    immediateActions: ["Flag as spam and exclude from active metrics."],
    spamReason: "Promotional spam link unrelated to campus safety.",
    source: "heuristic_fallback",
  },

  // --- Earlier window (25–43 days ago): 5 complaints ---
  {
    incidentType: "damage",
    severity: "low",
    priority: "low",
    location: "Auditorium",
    description:
      "Three aisle floor lights near Row G stopped working before the annual seminar, making the steps hard to see when the hall lights dim.",
    targetStatus: "resolved",
    anonymous: true,
    daysAgo: 27,
    hoursAgoOffset: 5,
    resolutionDelayHours: 36,
    reviewExplanation: "Routine auditorium lighting safety repair.",
    reviewReasons: [],
    immediateActions: [
      "Place temporary reflective tape on Row G steps.",
      "Replace LED step strips before next event.",
    ],
    resolutionFeedback:
      "All three aisle LED strips near Row G were replaced and tested by the electrical maintenance team.",
    source: "heuristic_fallback",
  },
  {
    incidentType: "fire_electrical",
    severity: "critical",
    priority: "urgent",
    location: "Department Block",
    description:
      "Overloaded extension board behind the 2nd floor computer lab server rack tripped twice with mild smoke odor during practical exam setup.",
    targetStatus: "resolved",
    anonymous: false,
    reporterName: "Suresh Babu R",
    universityId: "STF-IT-031",
    reporterRole: "staff",
    daysAgo: 31,
    hoursAgoOffset: 4,
    resolutionDelayHours: 6,
    reviewExplanation: "Critical electrical overload resolved with emergency shutdown.",
    reviewReasons: ["Critical fire/electrical hazard"],
    immediateActions: [
      "Cut rack power immediately and keep CO2 extinguisher ready.",
      "Replace daisy-chained strip with dedicated industrial MCB line.",
    ],
    resolutionFeedback:
      "Electrical engineer isolated the faulty strip, installed a dedicated surge-protected PDU line, and certified the lab safe for exams.",
    source: "gemini",
    confidenceScore: 94,
  },
  {
    incidentType: "cyber",
    severity: "medium",
    priority: "medium",
    location: "Central Library",
    description:
      "Public browsing PC 09 on the ground floor digital lab redirected to a phishing page pretending to ask for university ERP passwords.",
    targetStatus: "resolved",
    anonymous: true,
    daysAgo: 35,
    hoursAgoOffset: 8,
    resolutionDelayHours: 96,
    reviewExplanation: "Campus network phishing alert escalated to IT Security.",
    reviewReasons: [],
    immediateActions: [
      "Disconnect PC 09 from campus LAN immediately.",
      "Warn students not to enter ERP credentials on shared terminals.",
    ],
    resolutionFeedback:
      "IT cell re-imaged PC 09, blocked the phishing domain at the campus firewall, and enabled DNS filtering across all library systems.",
    source: "gemini",
    confidenceScore: 88,
  },
  {
    incidentType: "other",
    severity: "low",
    priority: "low",
    location: "Sports Complex",
    description:
      "Request for slightly brighter evening floodlights near the concrete basketball court because practice ends at 6:30 PM during winter.",
    targetStatus: "unresolved",
    anonymous: false,
    reporterName: "Vikramaditya Rao",
    universityId: "2025BB0166",
    reporterRole: "student",
    daysAgo: 39,
    hoursAgoOffset: 4,
    reviewExplanation: "Low-priority campus lighting improvement suggestion.",
    reviewReasons: [],
    immediateActions: [
      "Inspect existing court mast bulbs and timer schedule.",
    ],
    source: "heuristic_fallback",
  },
  {
    incidentType: "other",
    severity: "low",
    priority: "low",
    location: "Parking Area",
    description: "asdf qwerty random keyboard check ignore this entry please",
    targetStatus: "spam",
    anonymous: true,
    daysAgo: 42,
    hoursAgoOffset: 9,
    reviewExplanation: "Random text entry with no actionable safety report.",
    reviewReasons: [],
    immediateActions: ["Mark as invalid submission."],
    spamReason: "Random gibberish test entry with no campus issue.",
    source: "heuristic_fallback",
  },
];

export interface SampleOperationProgress {
  stage: string;
  current: number;
  total: number;
}

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/**
 * Counts existing sample records (`isSampleData == true`).
 */
export async function countExistingSampleRecords(): Promise<number> {
  const adminDb = getAdminDb();
  const q = query(collection(adminDb, "incidents"), where("isSampleData", "==", true));
  const snap = await getCountFromServer(q);
  return snap.data().count;
}

/**
 * Non-destructive sample loader.
 * Refuses to run if any sample records already exist. Never deletes anything.
 * Tags every created record with `isSampleData: true` and spreads `createdAt` across the last 45 days.
 */
export async function loadTwentySampleComplaintsInFirestore(params: {
  adminUid: string;
  adminLabel: string;
  onProgress?: (progress: SampleOperationProgress) => void;
}): Promise<{ createdIds: string[] }> {
  const existingCount = await countExistingSampleRecords();
  if (existingCount > 0) {
    throw new Error(
      `Sample data already exists (${existingCount} record${existingCount === 1 ? "" : "s"}). Remove existing sample data first.`
    );
  }

  const adminDb = getAdminDb();
  const year = getIstYear();
  const counterRef = doc(adminDb, "counters", year);
  const createdIds: string[] = [];
  const nowMs = Date.now();

  for (let i = 0; i < SAMPLE_INDIAN_COMPLAINTS.length; i++) {
    const sample = SAMPLE_INDIAN_COMPLAINTS[i];
    const trackingCode = generateTrackingCode();
    const needsReview =
      sample.severity === "high" ||
      sample.severity === "critical" ||
      isAlwaysReviewCategory(sample.incidentType) ||
      sample.targetStatus === "in_progress";

    // Clamp strictly to past (at least 5 minutes ago) and never older than 45 days
    const rawCreatedMs = nowMs - sample.daysAgo * DAY_MS - sample.hoursAgoOffset * HOUR_MS;
    const minAllowedMs = nowMs - 45 * DAY_MS;
    const maxAllowedMs = nowMs - 5 * 60_000;
    const createdAtMs = Math.max(minAllowedMs, Math.min(maxAllowedMs, rawCreatedMs));
    const createdTs = Timestamp.fromMillis(createdAtMs);

    params.onProgress?.({
      stage: `Loading sample complaint ${i + 1} of ${SAMPLE_INDIAN_COMPLAINTS.length}...`,
      current: i + 1,
      total: SAMPLE_INDIAN_COMPLAINTS.length,
    });

    const assigned = await runTransaction(adminDb, async (tx) => {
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
        isSampleData: true,
        publicStatusKey,
        createdAt: createdTs,
        updatedAt: serverTimestamp(),
      };

      if (sample.source === "gemini" && typeof sample.confidenceScore === "number") {
        incidentPayload.confidenceScore = sample.confidenceScore;
      }

      tx.set(doc(adminDb, "incidents", incidentId), incidentPayload);

      if (!sample.anonymous && sample.reporterName && sample.universityId) {
        tx.set(doc(adminDb, "incidents", incidentId, "private", "reporter"), {
          incidentId,
          ownerId: params.adminUid,
          reporterName: clampStr(sample.reporterName, BLUEPRINT_LIMITS.displayNameMax),
          universityId: clampStr(sample.universityId, BLUEPRINT_LIMITS.universityIdMax),
          reporterRole: sample.reporterRole || "student",
          updatedAt: serverTimestamp(),
        });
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
        createdAt: createdTs,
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
          createdAt: createdTs,
          updatedAt: serverTimestamp(),
        });
      }

      return { incidentId, publicStatusKey };
    });

    createdIds.push(assigned.incidentId);

    if (sample.targetStatus !== "unresolved") {
      const batch = writeBatch(adminDb);
      const incRef = doc(adminDb, "incidents", assigned.incidentId);
      const pubRef = doc(adminDb, "publicStatus", assigned.publicStatusKey);
      const revRef = doc(adminDb, "reviewQueue", assigned.incidentId);

      if (sample.targetStatus === "in_progress") {
        batch.update(incRef, {
          status: "in_progress",
          humanReviewRequired: true,
          updatedAt: serverTimestamp(),
        });
        batch.update(pubRef, {
          status: "in_progress",
          statusNote: "Under active review by campus safety team.",
          updatedAt: serverTimestamp(),
        });
        if (needsReview) {
          batch.update(revRef, {
            status: "in_review",
            reviewerId: clampStr(params.adminLabel, 120),
            reviewerUid: params.adminUid,
            updatedAt: serverTimestamp(),
          });
        }
      } else if (sample.targetStatus === "resolved") {
        const note = sample.resolutionFeedback || "Resolved by campus safety team.";
        const delayHours = Math.max(2, Math.min(144, sample.resolutionDelayHours ?? 24));
        const safeNowMinusMin = Date.now() - 60_000;
        const resolvedAtMs = Math.max(
          createdAtMs + 60_000,
          Math.min(createdAtMs + delayHours * HOUR_MS, safeNowMinusMin)
        );
        const resolvedTs = Timestamp.fromMillis(resolvedAtMs);

        batch.update(incRef, {
          status: "resolved",
          resolvedBy: clampStr(params.adminLabel, 120),
          resolvedAt: resolvedTs,
          resolutionFeedback: clampStr(note, 1000),
          resolutionReason: "Verified and resolved by administrator.",
          updatedAt: serverTimestamp(),
        });
        batch.update(pubRef, {
          status: "resolved",
          statusNote: clampStr(note, 240),
          resolvedAt: resolvedTs,
          updatedAt: serverTimestamp(),
        });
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
        batch.update(pubRef, {
          status: "spam",
          statusNote: "Closed as invalid submission.",
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
    }
  }

  const logId = `LOG-SAMPLES-LOAD-${Date.now()}`;
  const auditBatch = writeBatch(adminDb);
  auditBatch.set(doc(adminDb, "auditLogs", logId), {
    logId,
    ownerId: params.adminUid,
    incidentId: `SAMPLES-${Date.now()}`,
    action: "Loaded 20 Sample Complaints",
    complianceStatus: "Sample Data",
    status: "completed",
    details: clampStr(
      `Loaded ${createdIds.length} fictional Indian campus sample complaints by ${params.adminLabel}. No existing records were deleted.`,
      BLUEPRINT_LIMITS.actionDetailsMax
    ),
    automated: false,
    policiesChecked: [
      "Password Reauthentication",
      "Sequential Complaint IDs",
      "No Existing Records Deleted",
    ],
    createdAt: serverTimestamp(),
  });
  await auditBatch.commit();

  return { createdIds };
}

async function deleteRefsChunked(
  adminDb: ReturnType<typeof getAdminDb>,
  refs: Array<ReturnType<typeof doc>>,
  onChunk: (count: number) => void
): Promise<number> {
  let deleted = 0;
  const CHUNK_SIZE = 150;
  for (let i = 0; i < refs.length; i += CHUNK_SIZE) {
    const chunk = refs.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(adminDb);
    for (const ref of chunk) batch.delete(ref);
    await batch.commit();
    deleted += chunk.length;
    onChunk(chunk.length);
  }
  return deleted;
}

/**
 * Deletes ONLY sample records (`isSampleData == true`) and their linked private/reporter,
 * reviewQueue, and publicStatus docs. Handles partly failed loads safely without touching real data.
 */
export async function removeSampleDataInFirestore(params: {
  adminUid: string;
  adminLabel: string;
  onProgress?: (progress: SampleOperationProgress) => void;
}): Promise<{ deletedIncidents: number }> {
  const adminDb = getAdminDb();
  const sampleSnap = await getDocs(
    query(collection(adminDb, "incidents"), where("isSampleData", "==", true))
  );

  if (sampleSnap.empty) {
    return { deletedIncidents: 0 };
  }

  const samples = sampleSnap.docs.map((d) => ({
    id: d.id,
    publicStatusKey:
      typeof d.data().publicStatusKey === "string" ? String(d.data().publicStatusKey) : undefined,
  }));

  // Delete reporter private + reviewQueue + publicStatus for EVERY sample ID (including partial loads)
  const privateRefs = samples.map((s) => doc(adminDb, "incidents", s.id, "private", "reporter"));
  const reviewRefs = samples.map((s) => doc(adminDb, "reviewQueue", s.id));
  const publicStatusRefs = samples
    .filter((s) => Boolean(s.publicStatusKey))
    .map((s) => doc(adminDb, "publicStatus", s.publicStatusKey!));
  const incidentRefs = samples.map((s) => doc(adminDb, "incidents", s.id));

  const totalDocs =
    privateRefs.length + reviewRefs.length + publicStatusRefs.length + incidentRefs.length;
  let completed = 0;

  const report = (stage: string) => {
    params.onProgress?.({ stage, current: completed, total: Math.max(1, totalDocs) });
  };

  report("Removing sample private reporter records...");
  await deleteRefsChunked(adminDb, privateRefs, (n) => {
    completed += n;
    report("Removing sample private reporter records...");
  });

  report("Removing sample review queue items...");
  await deleteRefsChunked(adminDb, reviewRefs, (n) => {
    completed += n;
    report("Removing sample review queue items...");
  });

  report("Removing sample tracking status records...");
  await deleteRefsChunked(adminDb, publicStatusRefs, (n) => {
    completed += n;
    report("Removing sample tracking status records...");
  });

  report("Removing sample complaints...");
  const deletedIncidents = await deleteRefsChunked(adminDb, incidentRefs, (n) => {
    completed += n;
    report("Removing sample complaints...");
  });

  const logId = `LOG-SAMPLES-REMOVE-${Date.now()}`;
  const auditBatch = writeBatch(adminDb);
  auditBatch.set(doc(adminDb, "auditLogs", logId), {
    logId,
    ownerId: params.adminUid,
    incidentId: `SAMPLES-RM-${Date.now()}`,
    action: "Removed Sample Complaints",
    complianceStatus: "Sample Cleanup",
    status: "completed",
    details: clampStr(
      `Removed ${deletedIncidents} sample complaints and linked private/review/tracking records by ${params.adminLabel}. Real complaints were preserved.`,
      BLUEPRINT_LIMITS.actionDetailsMax
    ),
    automated: false,
    policiesChecked: [
      "Password Reauthentication",
      "Sample-Only Cleanup",
      "Batched Record Deletion",
    ],
    createdAt: serverTimestamp(),
  });
  await auditBatch.commit();

  params.onProgress?.({ stage: "Completed", current: totalDocs, total: Math.max(1, totalDocs) });
  return { deletedIncidents };
}
