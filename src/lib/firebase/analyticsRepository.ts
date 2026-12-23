import { doc, getDoc, serverTimestamp, writeBatch } from "firebase/firestore";
import { OperationType, getAdminDb, handleFirestoreError } from "@/lib/firebase/client";
import { fetchAuditLogs } from "@/lib/firebase/auditRepository";
import {
  fetchAllMatchingIncidents,
  fetchIncidents,
  fetchIncidentTotalCount,
} from "@/lib/firebase/incidentRepository";
import type {
  FirestoreAuditLog,
  FirestoreIncidentRecord,
  IncidentQueryFilters,
} from "@/lib/firebase/types";
import {
  computeMedian,
  formatShortDate,
  toIstDateKey,
} from "@/lib/utils/cn";
import { getSuggestedActions } from "@/lib/validation/incidentEngine";

export interface TrendBucket {
  key: string;
  label: string;
  complaints: number;
  resolved: number;
}

export interface InsightsAnalyticsResult {
  counts: {
    total_stored: number;
    analyzed_count: number;
    analyzed_sample: number;
    sample_excluded_count: number;
    resolved: number;
    unresolved: number;
    in_progress: number;
    spam_moderated: number;
    human_review_routed: number;
    anonymous_count: number;
    gemini_classified: number;
    heuristic_classified: number;
    unknown_source: number;
  };
  metrics: {
    resolution_rate_pct: number | null;
    human_review_rate_pct: number | null;
    anonymous_reporting_rate_pct: number | null;
    avg_resolution_time_minutes: number | null;
    median_resolution_time_minutes: number | null;
    resolved_with_timestamps_count: number;
    avg_gemini_confidence_pct: number | null;
    gemini_scored_count: number;
  };
  trends: {
    daily: TrendBucket[];
    weekly: TrendBucket[];
    monthly: TrendBucket[];
    day_of_week: Record<string, number>;
    location_hotspots: Record<string, number>;
    types: Record<string, number>;
    severities: Record<string, number>;
    statuses: Record<string, number>;
    ageing: Array<{ bucket: string; count: number }>;
    resolution_buckets: Array<{ bucket: string; count: number }>;
    classification_sources: Array<{ name: string; count: number }>;
    period: string;
    date_range_label: string;
  };
  data_quality: {
    is_truncated: boolean;
    index_fallback_used: boolean;
    include_sample_data: boolean;
    server_date_filtered: boolean;
    server_constraints_applied: string[];
    sample_database_count: number;
  };
  safeguards: Array<{ label: string; description: string }>;
}

const MONTH_LABELS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

function getIsoWeekKey(istDateKey: string): string {
  const [y, m, d] = istDateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const day = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() - day + 1); // Monday start of week
  const wy = dt.getUTCFullYear();
  const wm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const wd = String(dt.getUTCDate()).padStart(2, "0");
  return `${wy}-${wm}-${wd}`;
}

function formatTrendDayLabel(dateKey: string): string {
  const [, m, d] = dateKey.split("-").map(Number);
  return `${String(d || 1).padStart(2, "0")} ${MONTH_LABELS[(m || 1) - 1] || "Jan"}`;
}

function formatTrendMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  return `${MONTH_LABELS[(m || 1) - 1] || "Jan"} ${y || ""}`;
}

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
  const todayIstKey = toIstDateKey(new Date());
  const [ty, tm, td] = todayIstKey.split("-").map(Number);
  const timeSeries = Array.from({ length: 7 }, (_, idx) => {
    const d = new Date(Date.UTC(ty, (tm || 1) - 1, (td || 1) - (6 - idx)));
    const dayKey = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
    const matching = active.filter((i) => toIstDateKey(i.createdAt) === dayKey);
    return {
      name: days[d.getUTCDay()],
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
  const medianRaw = computeMedian(resolvedDurationsMin);
  const medianResolutionMinutes: number | null =
    medianRaw !== null ? Math.round(medianRaw * 10) / 10 : null;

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
      median_resolution_time_minutes: medianResolutionMinutes,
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
          ? `${total} active of ${totalStoredCount} stored`
          : `${total} stored record${total === 1 ? "" : "s"}`,
      resolved_change: resolvedPct !== null ? `${resolvedPct}% resolved` : "No complaints yet",
      confidence_change:
        geminiScored.length > 0
          ? `Based on ${geminiScored.length} Gemini-classified report${geminiScored.length === 1 ? "" : "s"}`
          : "Not enough data",
    },
    safeguards: [
      {
        title: "Isolated Reporter Contact Record",
        description:
          "When reporters share a name or Roll Number / University ID, it is stored in a separate private record readable only by the reporter and the authorised administrator.",
        status: "Active",
      },
      {
        title: "Mandatory Review for Urgent Complaints",
        description:
          "High-severity, critical, and harassment complaints automatically require a linked item in the Human Review queue before saving.",
        status: "Active",
      },
      {
        title: "Append-Only Audit Log",
        description:
          "Submission, verification, resolution, reopening, escalation, and moderation actions are logged immutably for institutional accountability.",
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

  const nonSample = incidents.filter((i) => !i.isSampleData);
  return buildDashboardAnalyticsFromIncidents(
    nonSample,
    Math.max(totalCount, incidents.length),
    auditTrail
  );
}

/**
 * Pure aggregator for all 8 Insights charts. Exposed for unit testing and real Firestore analytics.
 */
export function buildInsightsFromIncidents(params: {
  rows: FirestoreIncidentRecord[];
  totalDatabaseCount: number;
  sampleDatabaseCount?: number;
  sampleExcludedCount: number;
  truncated: boolean;
  indexFallbackUsed: boolean;
  includeSampleData: boolean;
  serverDateFiltered?: boolean;
  serverConstraintsApplied?: string[];
  dateFrom?: string;
  dateTo?: string;
  nowMs?: number;
}): InsightsAnalyticsResult {
  const { rows } = params;
  const nowMs = params.nowMs ?? Date.now();

  const nonSpam = rows.filter((i) => i.status !== "spam");
  const spamCount = rows.filter((i) => i.status === "spam").length;
  const resolvedCount = nonSpam.filter((i) => i.status === "resolved").length;
  const inProgressCount = nonSpam.filter((i) => i.status === "in_progress").length;
  const unresolvedCount = nonSpam.filter((i) => i.status === "unresolved").length;
  const humanReviewedCount = nonSpam.filter((i) => i.humanReviewRequired).length;
  const anonymousCount = nonSpam.filter((i) => i.anonymous).length;
  const geminiClassifiedCount = nonSpam.filter((i) => i.source === "gemini").length;
  const heuristicCount = nonSpam.filter((i) => i.source === "heuristic_fallback").length;
  const unknownSourceCount = nonSpam.length - geminiClassifiedCount - heuristicCount;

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
  const medianRaw = computeMedian(resolvedDurationsMin);
  const medianResolutionMinutes: number | null =
    medianRaw !== null ? Math.round(medianRaw * 10) / 10 : null;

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
    Mon: 0, Tue: 0, Wed: 0, Thu: 0, Fri: 0, Sat: 0, Sun: 0,
  };
  const locationHotspots: Record<string, number> = {};
  const typeCounts: Record<string, number> = {};
  const severityCounts: Record<string, number> = {
    low: 0, medium: 0, high: 0, critical: 0,
  };
  const statusCounts: Record<string, number> = {
    unresolved: unresolvedCount,
    in_progress: inProgressCount,
    resolved: resolvedCount,
    spam: spamCount,
  };

  const dailyMap = new Map<string, { complaints: number; resolved: number }>();
  const weeklyMap = new Map<string, { complaints: number; resolved: number }>();
  const monthlyMap = new Map<string, { complaints: number; resolved: number }>();

  const ageingBuckets = [
    { bucket: "< 24 hrs", count: 0 },
    { bucket: "1–3 days", count: 0 },
    { bucket: "3–7 days", count: 0 },
    { bucket: "7–14 days", count: 0 },
    { bucket: "14+ days", count: 0 },
  ];

  const resolutionBuckets = [
    { bucket: "< 1 hr", count: 0 },
    { bucket: "1–6 hrs", count: 0 },
    { bucket: "6–24 hrs", count: 0 },
    { bucket: "1–3 days", count: 0 },
    { bucket: "3–7 days", count: 0 },
    { bucket: "7+ days", count: 0 },
  ];

  for (const inc of nonSpam) {
    const dt = new Date(inc.createdAt);
    const istKey = toIstDateKey(dt);
    if (istKey) {
      const dEntry = dailyMap.get(istKey) || { complaints: 0, resolved: 0 };
      dEntry.complaints += 1;
      if (inc.status === "resolved") dEntry.resolved += 1;
      dailyMap.set(istKey, dEntry);

      const wkKey = getIsoWeekKey(istKey);
      const wEntry = weeklyMap.get(wkKey) || { complaints: 0, resolved: 0 };
      wEntry.complaints += 1;
      if (inc.status === "resolved") wEntry.resolved += 1;
      weeklyMap.set(wkKey, wEntry);

      const moKey = istKey.slice(0, 7);
      const mEntry = monthlyMap.get(moKey) || { complaints: 0, resolved: 0 };
      mEntry.complaints += 1;
      if (inc.status === "resolved") mEntry.resolved += 1;
      monthlyMap.set(moKey, mEntry);
    }

    const dayKey = dayNames[dt.getDay()] || "Mon";
    dayCounts[dayKey] = (dayCounts[dayKey] || 0) + 1;
    locationHotspots[inc.location] = (locationHotspots[inc.location] || 0) + 1;
    typeCounts[inc.incidentType] = (typeCounts[inc.incidentType] || 0) + 1;
    severityCounts[inc.severity] = (severityCounts[inc.severity] || 0) + 1;

    if (inc.status !== "resolved") {
      const ageHours = (nowMs - dt.getTime()) / (1000 * 60 * 60);
      if (ageHours < 24) ageingBuckets[0].count += 1;
      else if (ageHours < 72) ageingBuckets[1].count += 1;
      else if (ageHours < 168) ageingBuckets[2].count += 1;
      else if (ageHours < 336) ageingBuckets[3].count += 1;
      else ageingBuckets[4].count += 1;
    }
  }

  for (const mins of resolvedDurationsMin) {
    if (mins < 60) resolutionBuckets[0].count += 1;
    else if (mins < 360) resolutionBuckets[1].count += 1;
    else if (mins < 1440) resolutionBuckets[2].count += 1;
    else if (mins < 4320) resolutionBuckets[3].count += 1;
    else if (mins < 10080) resolutionBuckets[4].count += 1;
    else resolutionBuckets[5].count += 1;
  }

  const daily: TrendBucket[] = Array.from(dailyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, val]) => ({
      key,
      label: formatTrendDayLabel(key),
      complaints: val.complaints,
      resolved: val.resolved,
    }));

  const weekly: TrendBucket[] = Array.from(weeklyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, val]) => ({
      key,
      label: `Wk ${formatTrendDayLabel(key)}`,
      complaints: val.complaints,
      resolved: val.resolved,
    }));

  const monthly: TrendBucket[] = Array.from(monthlyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, val]) => ({
      key,
      label: formatTrendMonthLabel(key),
      complaints: val.complaints,
      resolved: val.resolved,
    }));

  let dateRangeLabel = "All stored dates";
  if (params.dateFrom || params.dateTo) {
    const fromText = params.dateFrom ? formatShortDate(`${params.dateFrom}T00:00:00+05:30`) : "Start";
    const toText = params.dateTo ? formatShortDate(`${params.dateTo}T00:00:00+05:30`) : "Today";
    dateRangeLabel = `${fromText} to ${toText}`;
  } else if (rows.length > 0) {
    const times = rows.map((r) => new Date(r.createdAt).getTime()).filter(Number.isFinite);
    if (times.length > 0) {
      const minDate = formatShortDate(new Date(Math.min(...times)).toISOString());
      const maxDate = formatShortDate(new Date(Math.max(...times)).toISOString());
      dateRangeLabel = minDate === maxDate ? minDate : `${minDate} to ${maxDate}`;
    }
  }

  const classificationSources = [
    { name: "Gemini AI", count: geminiClassifiedCount },
    { name: "Heuristic Fallback", count: heuristicCount },
    ...(unknownSourceCount > 0 ? [{ name: "Unspecified", count: unknownSourceCount }] : []),
  ];

  return {
    counts: {
      total_stored: params.totalDatabaseCount,
      analyzed_count: rows.length,
      analyzed_sample: nonSpam.length,
      sample_excluded_count: params.sampleExcludedCount,
      resolved: resolvedCount,
      unresolved: unresolvedCount,
      in_progress: inProgressCount,
      spam_moderated: spamCount,
      human_review_routed: humanReviewedCount,
      anonymous_count: anonymousCount,
      gemini_classified: geminiClassifiedCount,
      heuristic_classified: heuristicCount,
      unknown_source: unknownSourceCount,
    },
    metrics: {
      resolution_rate_pct:
        nonSpam.length > 0 ? Math.round((resolvedCount / nonSpam.length) * 1000) / 10 : null,
      human_review_rate_pct:
        nonSpam.length > 0 ? Math.round((humanReviewedCount / nonSpam.length) * 1000) / 10 : null,
      anonymous_reporting_rate_pct:
        nonSpam.length > 0 ? Math.round((anonymousCount / nonSpam.length) * 1000) / 10 : null,
      avg_resolution_time_minutes: avgResolutionMinutes,
      median_resolution_time_minutes: medianResolutionMinutes,
      resolved_with_timestamps_count: resolvedDurationsMin.length,
      avg_gemini_confidence_pct: avgGeminiConfidence,
      gemini_scored_count: geminiScored.length,
    },
    trends: {
      daily,
      weekly,
      monthly,
      day_of_week: dayCounts,
      location_hotspots: locationHotspots,
      types: typeCounts,
      severities: severityCounts,
      statuses: statusCounts,
      ageing: ageingBuckets,
      resolution_buckets: resolutionBuckets,
      classification_sources: classificationSources,
      period: params.truncated
        ? `Bounded scan: ${rows.length} matching records (ceiling reached of ${params.totalDatabaseCount} total stored)`
        : `${nonSpam.length} active matching complaint${nonSpam.length === 1 ? "" : "s"} out of ${params.totalDatabaseCount} stored in database`,
      date_range_label: dateRangeLabel,
    },
    data_quality: {
      is_truncated: params.truncated,
      index_fallback_used: params.indexFallbackUsed,
      include_sample_data: params.includeSampleData,
      server_date_filtered: Boolean(params.serverDateFiltered),
      server_constraints_applied: params.serverConstraintsApplied || [],
      sample_database_count: params.sampleDatabaseCount ?? params.sampleExcludedCount,
    },
    safeguards: [
      {
        label: "Isolated Reporter Contact Record",
        description:
          "Optional reporter identity and Roll Number / University ID are stored in /incidents/{id}/private/reporter, separate from the complaint summary.",
      },
      {
        label: "Mandatory Review for Urgent Complaints",
        description:
          "High-severity, critical, and harassment complaints require a linked Human Review queue entry created atomically during submission.",
      },
      {
        label: "Authorised Admin-Only Decisions",
        description:
          "New complaints always save as unresolved. AI never makes final administrative decisions; only the verified administrator can resolve, escalate, reopen, or mark invalid.",
      },
      {
        label: "Append-Only Audit Log",
        description:
          "All submission and administrative actions are permanently recorded in an append-only audit log.",
      },
    ],
  };
}

export async function fetchInsightsFromFirestore(params: {
  uid: string;
  isAdmin: boolean;
  filters?: IncidentQueryFilters;
  maxRecords?: number | null;
}): Promise<InsightsAnalyticsResult> {
  const result = await fetchAllMatchingIncidents({
    uid: params.uid,
    isAdmin: params.isAdmin,
    filters: params.filters,
    maxRecords: params.maxRecords ?? null,
  });

  return buildInsightsFromIncidents({
    rows: result.rows,
    totalDatabaseCount: result.totalDatabaseCount,
    sampleDatabaseCount: result.sampleDatabaseCount,
    sampleExcludedCount: result.sampleExcludedCount,
    truncated: result.truncated,
    indexFallbackUsed: result.indexFallbackUsed,
    includeSampleData: Boolean(params.filters?.includeSampleData),
    serverDateFiltered: result.serverDateFiltered,
    serverConstraintsApplied: result.serverConstraintsApplied,
    dateFrom: params.filters?.dateFrom,
    dateTo: params.filters?.dateTo,
  });
}

/**
 * Admin-only, idempotent sample loader routed through the isolated admin Firestore instance.
 * Sample records are tagged with `isSampleData: true` and excluded from production analytics by default.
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
      location: "Central Library",
      description: "[Sample Data] Unattended laptop bag reported missing from the 3rd floor reading room.",
      humanReviewRequired: true,
      reviewReasons: ["Sample record: property loss verification"],
    },
    {
      incidentId: "SEED-MED-002",
      incidentType: "medical" as const,
      severity: "high" as const,
      priority: "high" as const,
      location: "Academic Block A",
      description: "[Sample Data] Student slipped on wet staircase near Room 204 and required first aid from Campus Health Centre.",
      humanReviewRequired: true,
      reviewReasons: ["Elevated severity level: HIGH"],
    },
    {
      incidentId: "SEED-SAFETY-003",
      incidentType: "maintenance" as const,
      severity: "low" as const,
      priority: "low" as const,
      location: "Parking Area",
      description: "[Sample Data] Two overhead lights flickering near the two-wheeler parking exit during evening hours.",
      humanReviewRequired: false,
      reviewReasons: [],
    },
    {
      incidentId: "SEED-HARASS-004",
      incidentType: "harassment" as const,
      severity: "high" as const,
      priority: "high" as const,
      location: "Boys Hostel",
      description: "[Sample Data] Repeated verbal harassment reported near the hostel entrance corridor.",
      humanReviewRequired: true,
      reviewReasons: [
        "Sensitive harassment complaint requires administrator review",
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
          ? `Sample complaint ${s.incidentId} queued for administrator review.`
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
          explanation: `Sample complaint ${s.incidentId} flagged for administrator review.`,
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
