import { doc, getDoc, serverTimestamp, writeBatch } from "firebase/firestore";
import { OperationType, getAdminDb, handleFirestoreError } from "@/lib/firebase/client";
import { fetchAuditLogs } from "@/lib/firebase/auditRepository";
import { fetchIncidents, fetchIncidentTotalCount } from "@/lib/firebase/incidentRepository";
import type { FirestoreAuditLog, FirestoreIncidentRecord } from "@/lib/firebase/types";
import { toLocalDateKey } from "@/lib/utils/cn";
import { getSuggestedActions } from "@/lib/validation/incidentEngine";

export function buildDashboardAnalyticsFromIncidents(
  incidents: FirestoreIncidentRecord[],
  totalStoredCount: number,
  auditTrail: FirestoreAuditLog[] = []
) {
  const active = incidents.filter((i) => i.status !== "spam");
  const total = active.length;
  const resolved = active.filter((i) => i.status === "resolved").length;
  const inProgress = total - resolved;
  const highSeverity = active.filter(
    (i) => i.severity === "high" || i.severity === "critical"
  ).length;

  const geminiScored = active.filter(
    (i) => i.source === "gemini" && typeof i.confidenceScore === "number"
  );
  const avgConfidence: number | null =
    geminiScored.length > 0
      ? Math.round(
          (geminiScored.reduce((sum, i) => sum + (i.confidenceScore || 0), 0) /
            geminiScored.length) *
            10
        ) / 10
      : null;

  const severityMap: Record<string, number> = { low: 0, medium: 0, high: 0, critical: 0 };
  const typeMap: Record<string, number> = {};
  for (const inc of active) {
    severityMap[inc.severity] = (severityMap[inc.severity] || 0) + 1;
    typeMap[inc.incidentType] = (typeMap[inc.incidentType] || 0) + 1;
  }

  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const today = new Date();
  const timeSeries = Array.from({ length: 7 }, (_, idx) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (6 - idx));
    const dayKey = toLocalDateKey(d);
    const matching = active.filter((i) => toLocalDateKey(i.createdAt) === dayKey);
    return {
      name: days[d.getDay()],
      date: dayKey,
      incidents: matching.length,
      resolved: matching.filter((i) => i.status === "resolved").length,
    };
  });

  const resolvedPct = total > 0 ? Math.round((resolved / total) * 100) : null;

  const resolvedDurationsMin = active
    .filter((i) => i.status === "resolved" && i.resolvedAt)
    .map((i) => (new Date(i.resolvedAt!).getTime() - new Date(i.createdAt).getTime()) / 60000)
    .filter((min) => Number.isFinite(min) && min >= 0);
  const avgResolutionMinutes: number | null =
    resolvedDurationsMin.length > 0
      ? Math.round(
          (resolvedDurationsMin.reduce((sum, m) => sum + m, 0) / resolvedDurationsMin.length) * 10
        ) / 10
      : null;

  return {
    stats: {
      total_incidents: total,
      total_stored_count: totalStoredCount,
      resolved,
      in_progress: inProgress,
      high_severity: highSeverity,
      avg_confidence_score: avgConfidence,
      gemini_scored_count: geminiScored.length,
      avg_resolution_time_minutes: avgResolutionMinutes,
    },
    distributions: {
      status: { resolved, unresolved: inProgress },
      severity: severityMap,
      types: typeMap,
    },
    time_series: timeSeries,
    recent_incidents: incidents.slice(0, 10),
    trends: {
      total_change:
        totalStoredCount > total
          ? `${total} shown of ${totalStoredCount} stored`
          : `${total} stored record${total === 1 ? "" : "s"}`,
      resolved_change: resolvedPct !== null ? `${resolvedPct}% resolved` : "No reports yet",
      confidence_change:
        geminiScored.length > 0
          ? `Based on ${geminiScored.length} AI-reviewed report${geminiScored.length === 1 ? "" : "s"}`
          : "Not enough data",
    },
    safeguards: [
      {
        title: "Separate Private Contact Record",
        description:
          "When reporters share a name or contact info, it is stored in a separate private record readable only by the reporter and the verified administrator.",
        status: "Active",
      },
      {
        title: "Mandatory Review for Urgent Reports",
        description:
          "High-severity, critical, and harassment reports automatically require a linked item in the review queue before saving.",
        status: "Active",
      },
      {
        title: "Append-Only Event Log",
        description:
          "Submission, review, resolution, reopen, and spam moderation actions are logged in a record that clients cannot edit or delete.",
        status: "Active",
      },
    ],
    audit_trail: auditTrail,
  };
}

export async function fetchDashboardAnalyticsFromFirestore(params: {
  uid: string;
  isAdmin: boolean;
}) {
  const [incidents, totalCount, auditTrail] = await Promise.all([
    fetchIncidents({ uid: params.uid, isAdmin: params.isAdmin, limitCount: 250 }),
    fetchIncidentTotalCount({ uid: params.uid, isAdmin: params.isAdmin }),
    fetchAuditLogs({ uid: params.uid, isAdmin: params.isAdmin, limitCount: 15 }),
  ]);

  return buildDashboardAnalyticsFromIncidents(
    incidents,
    Math.max(totalCount, incidents.length),
    auditTrail
  );
}

export async function fetchInsightsFromFirestore(params: {
  uid: string;
  isAdmin: boolean;
}) {
  const [incidents, totalStoredCount] = await Promise.all([
    fetchIncidents({ uid: params.uid, isAdmin: params.isAdmin, limitCount: 250 }),
    fetchIncidentTotalCount({ uid: params.uid, isAdmin: params.isAdmin }),
  ]);

  const nonSpam = incidents.filter((i) => i.status !== "spam");
  const spamCount = incidents.filter((i) => i.status === "spam").length;
  const unresolvedCount = nonSpam.filter((i) => i.status !== "resolved").length;
  const resolvedCount = nonSpam.filter((i) => i.status === "resolved").length;
  const humanReviewedCount = nonSpam.filter((i) => i.humanReviewRequired).length;
  const anonymousCount = nonSpam.filter((i) => i.anonymous).length;
  const geminiClassifiedCount = nonSpam.filter((i) => i.source === "gemini").length;
  const heuristicCount = nonSpam.filter((i) => i.source === "heuristic_fallback").length;

  const resolvedDurationsMin = nonSpam
    .filter((i) => i.status === "resolved" && i.resolvedAt)
    .map((i) => (new Date(i.resolvedAt!).getTime() - new Date(i.createdAt).getTime()) / 60000)
    .filter((min) => Number.isFinite(min) && min >= 0);

  const avgResolutionMinutes: number | null =
    resolvedDurationsMin.length > 0
      ? Math.round(
          (resolvedDurationsMin.reduce((sum, m) => sum + m, 0) / resolvedDurationsMin.length) * 10
        ) / 10
      : null;

  const geminiScored = nonSpam.filter(
    (i) => i.source === "gemini" && typeof i.confidenceScore === "number"
  );
  const avgGeminiConfidence: number | null =
    geminiScored.length > 0
      ? Math.round(
          (geminiScored.reduce((sum, i) => sum + (i.confidenceScore || 0), 0) /
            geminiScored.length) *
            10
        ) / 10
      : null;

  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const dayCounts: Record<string, number> = {
    Mon: 0,
    Tue: 0,
    Wed: 0,
    Thu: 0,
    Fri: 0,
    Sat: 0,
    Sun: 0,
  };
  const locationHotspots: Record<string, number> = {};
  const typeCounts: Record<string, number> = {};

  for (const inc of nonSpam) {
    const dayKey = dayNames[new Date(inc.createdAt).getDay()] || "Mon";
    dayCounts[dayKey] = (dayCounts[dayKey] || 0) + 1;
    locationHotspots[inc.location] = (locationHotspots[inc.location] || 0) + 1;
    typeCounts[inc.incidentType] = (typeCounts[inc.incidentType] || 0) + 1;
  }

  return {
    counts: {
      total_stored: Math.max(totalStoredCount, incidents.length),
      analyzed_sample: nonSpam.length,
      resolved: resolvedCount,
      unresolved: unresolvedCount,
      spam_moderated: spamCount,
      human_review_routed: humanReviewedCount,
      anonymous_count: anonymousCount,
      gemini_classified: geminiClassifiedCount,
      heuristic_classified: heuristicCount,
    },
    metrics: {
      resolution_rate_pct:
        nonSpam.length > 0 ? Math.round((resolvedCount / nonSpam.length) * 1000) / 10 : null,
      human_review_rate_pct:
        nonSpam.length > 0 ? Math.round((humanReviewedCount / nonSpam.length) * 1000) / 10 : null,
      anonymous_reporting_rate_pct:
        nonSpam.length > 0 ? Math.round((anonymousCount / nonSpam.length) * 1000) / 10 : null,
      avg_resolution_time_minutes: avgResolutionMinutes,
      resolved_with_timestamps_count: resolvedDurationsMin.length,
      avg_gemini_confidence_pct: avgGeminiConfidence,
      gemini_scored_count: geminiScored.length,
    },
    trends: {
      day_of_week: dayCounts,
      location_hotspots: locationHotspots,
      types: typeCounts,
      period:
        totalStoredCount > incidents.length
          ? `Latest ${incidents.length} of ${totalStoredCount} stored records`
          : `All ${nonSpam.length} non-spam stored record${nonSpam.length === 1 ? "" : "s"}`,
    },
    safeguards: [
      {
        label: "Separate Private Contact Record",
        description:
          "Optional reporter contact info is stored in /incidents/{id}/private/reporter, separate from the incident summary.",
      },
      {
        label: "Mandatory Admin Review for Urgent Reports",
        description:
          "High-severity, critical, and harassment reports cannot be saved unless a linked review queue record is created in the same request.",
      },
      {
        label: "Admin-Only Resolution & Moderation",
        description:
          "New reports always save as unresolved. Only a verified administrator with the admin custom claim can resolve, reopen, or mark a report as spam.",
      },
      {
        label: "Append-Only Activity Log",
        description:
          "Key report actions are written to an activity log that clients cannot edit or delete.",
      },
    ],
  };
}

/**
 * Admin-only, idempotent sample loader routed through the isolated admin Firestore instance.
 */
export async function seedSampleIncidentsToFirestore(
  uid: string
): Promise<{ created: number; skipped: number }> {
  const adminDb = getAdminDb();
  const samples = [
    {
      incidentId: "SEED-THEFT-001",
      incidentType: "theft" as const,
      severity: "medium" as const,
      priority: "medium" as const,
      location: "Main Campus Library",
      description: "[Sample Data] Unattended laptop bag reported missing from 3rd floor quiet study room.",
      humanReviewRequired: true,
      reviewReasons: ["Sample record: property loss verification"],
    },
    {
      incidentId: "SEED-MED-002",
      incidentType: "medical" as const,
      severity: "high" as const,
      priority: "high" as const,
      location: "Science & Engineering Complex",
      description: "[Sample Data] Student slipped on wet stairwell near Room 204 and needed first aid.",
      humanReviewRequired: true,
      reviewReasons: ["Elevated severity level: HIGH"],
    },
    {
      incidentId: "SEED-SAFETY-003",
      incidentType: "maintenance" as const,
      severity: "low" as const,
      priority: "low" as const,
      location: "North Parking Deck",
      description: "[Sample Data] Two overhead lights flickering near stairwell exit B during evening hours.",
      humanReviewRequired: false,
      reviewReasons: [],
    },
    {
      incidentId: "SEED-HARASS-004",
      incidentType: "harassment" as const,
      severity: "high" as const,
      priority: "high" as const,
      location: "Residence Hall A",
      description: "[Sample Data] Repeated verbal harassment reported near the main north entry lobby.",
      humanReviewRequired: true,
      reviewReasons: [
        "Sensitive harassment report requires administrator review",
        "Elevated severity level: HIGH",
      ],
    },
  ];

  try {
    const existingSnaps = await Promise.all(
      samples.map((s) => getDoc(doc(adminDb, "incidents", s.incidentId)))
    );

    const batch = writeBatch(adminDb);
    let created = 0;
    let skipped = 0;

    samples.forEach((s, idx) => {
      if (existingSnaps[idx].exists()) {
        skipped += 1;
        return;
      }

      created += 1;
      batch.set(doc(adminDb, "incidents", s.incidentId), {
        incidentId: s.incidentId,
        ownerId: uid,
        incidentType: s.incidentType,
        severity: s.severity,
        priority: s.priority,
        location: s.location,
        description: s.description,
        status: "unresolved",
        anonymous: false,
        humanReviewRequired: s.humanReviewRequired,
        reviewReasons: s.reviewReasons,
        reviewExplanation: s.humanReviewRequired
          ? `Sample incident ${s.incidentId} queued for administrator review.`
          : "",
        immediateActions: getSuggestedActions(s.incidentType, s.location, s.severity),
        resolutionReason: "Sample data — awaiting administrator review",
        source: "heuristic_fallback",
        isSampleData: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (s.humanReviewRequired) {
        batch.set(doc(adminDb, "reviewQueue", s.incidentId), {
          incidentId: s.incidentId,
          ownerId: uid,
          status: "pending",
          priority: s.severity === "high" ? "high" : "medium",
          incidentType: s.incidentType,
          location: s.location,
          descriptionSummary: s.description,
          explanation: `Sample incident ${s.incidentId} flagged for administrator review.`,
          reasons: s.reviewReasons,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });

    if (created > 0) {
      const logId = `LOG-SEED-${Date.now()}`;
      batch.set(doc(adminDb, "auditLogs", logId), {
        logId,
        ownerId: uid,
        incidentId: "SEED-THEFT-001",
        action: "Sample Records Loaded",
        complianceStatus: "Sample Data",
        status: "unresolved",
        details: `Loaded ${created} sample record${created === 1 ? "" : "s"} (${skipped} already present).`,
        automated: false,
        policiesChecked: ["Admin Sample Seeding"],
        createdAt: serverTimestamp(),
      });
      await batch.commit();
    }

    return { created, skipped };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, "incidents");
  }
}
