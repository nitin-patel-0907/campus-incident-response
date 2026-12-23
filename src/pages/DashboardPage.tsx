import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Database,
  FilePlus2,
  FileText,
  History,
  MapPin,
  PhoneCall,
  ShieldCheck,
  Timer,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAuth } from "@/components/FirebaseProvider";
import {
  FirestoreAuditLog,
  FirestoreIncidentRecord,
  buildDashboardAnalyticsFromIncidents,
  fetchAuditLogs,
  fetchIncidentTotalCount,
  seedSampleIncidentsToFirestore,
  subscribeToIncidents,
} from "@/lib/firestoreStore";
import {
  ChartLegend,
  ChartTooltip,
  DashboardSkeleton,
  ErrorState,
  PageCard,
  StatusBadge,
} from "@/components/DashboardPrimitives";
import { Button } from "@/components/ui/button";
import {
  CHART_PALETTE,
  CHART_SERIES_COLORS,
  formatDateTime,
  formatDurationMinutes,
  formatLabel,
  formatShortDate,
  formatUserFriendlyError,
  severityBadgeClass,
  severityColorHex,
  statusBadgeClass,
} from "@/lib/utils";

const SEVERITY_RANK: Record<string, number> = {
  critical: 4,
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export default function DashboardPage() {
  const { user, isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [seeding, setSeeding] = useState(false);
  const [incidents, setIncidents] = useState<FirestoreIncidentRecord[]>([]);
  const [totalStoredCount, setTotalStoredCount] = useState(0);
  const [auditTrail, setAuditTrail] = useState<FirestoreAuditLog[]>([]);
  const [isLoading, setIsLoading] = useState(Boolean(user?.uid));
  const [error, setError] = useState<Error | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    if (!user?.uid) {
      setIncidents([]);
      setTotalStoredCount(0);
      setAuditTrail([]);
      setIsLoading(false);
      setError(null);
      return;
    }

    setIsLoading(true);
    setError(null);

    void fetchIncidentTotalCount({ uid: user.uid, isAdmin }).then((count) => {
      setTotalStoredCount(count);
    });

    if (isAdmin) {
      void fetchAuditLogs({ uid: user.uid, isAdmin: true, limitCount: 15 })
        .then((logs) => setAuditTrail(logs))
        .catch(() => {
          // Audit log summary is non-blocking on the main dashboard
        });
    }

    const unsubscribe = subscribeToIncidents({
      uid: user.uid,
      isAdmin,
      limitCount: 250,
      onData: (rows) => {
        setIncidents(rows);
        setTotalStoredCount((prev) => Math.max(prev, rows.length));
        setIsLoading(false);
        setError(null);
      },
      onError: (err) => {
        setError(err);
        setIsLoading(false);
      },
    });

    return () => unsubscribe();
  }, [user?.uid, isAdmin, retryCount]);

  const data = useMemo(
    () =>
      buildDashboardAnalyticsFromIncidents(
        incidents,
        Math.max(totalStoredCount, incidents.length),
        auditTrail
      ),
    [incidents, totalStoredCount, auditTrail]
  );

  const handleSeedSamples = async () => {
    if (!user?.uid || !isAdmin) return;
    setSeeding(true);
    try {
      const result = await seedSampleIncidentsToFirestore(user.uid);
      if (result.created === 0) {
        toast.info(`All ${result.skipped} sample records are already present.`);
      } else {
        toast.success(
          `Loaded ${result.created} sample record${result.created === 1 ? "" : "s"}${
            result.skipped > 0 ? ` (${result.skipped} already present)` : ""
          }.`
        );
      }
      queryClient.invalidateQueries({ queryKey: ["dashboard-analytics"] });
      queryClient.invalidateQueries({ queryKey: ["incident-history"] });
      queryClient.invalidateQueries({ queryKey: ["review-queue"] });
      queryClient.invalidateQueries({ queryKey: ["insights-data"] });
    } catch (err) {
      toast.error(formatUserFriendlyError(err, "Failed to load sample records."));
    } finally {
      setSeeding(false);
    }
  };

  if (user?.uid && isLoading) {
    return <DashboardSkeleton cards={isAdmin ? 5 : 3} />;
  }

  if (user?.uid && error) {
    return (
      <ErrorState
        message={formatUserFriendlyError(error, "Command center data unavailable.")}
        onRetry={() => setRetryCount((n) => n + 1)}
      />
    );
  }

  // Public visitor Command Center — emergency-first, zero login required, strictly scoped to visitor's own reports
  if (!isAdmin) {
    const myReports = data.recent_incidents;
    const myTotal = data.stats.total_incidents;
    const myOpen = data.stats.in_progress;
    const myResolved = data.stats.resolved;

    return (
      <div className="space-y-6">
        <PageCard className="p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="text-xs font-medium text-primary">
              Campus Safety Command Center
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
              Report campus safety concerns immediately—no sign-in required.
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Submit an identified or anonymous report in seconds, receive practical safety steps right away, and track updates on reports sent from this browser.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <Button asChild size="lg" className="min-h-[44px]">
              <Link to="/report">
                <FilePlus2 className="h-4 w-4" />
                Report Incident
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg" className="min-h-[44px]">
              <Link to="/history">
                <History className="h-4 w-4" />
                My Submitted Reports
              </Link>
            </Button>
          </div>
        </PageCard>

        <PageCard className="p-5 sm:p-6 border-[#A6322B]/30 bg-[#A6322B]/6 dark:bg-[#A6322B]/14">
          <div className="flex flex-col sm:flex-row sm:items-start gap-4">
            <div className="h-10 w-10 rounded-lg bg-[#A6322B]/14 border border-[#A6322B]/25 flex items-center justify-center text-[#8F2822] dark:text-[#F09A94] shrink-0">
              <PhoneCall className="h-5 w-5" />
            </div>
            <div className="space-y-1.5 flex-1">
              <h3 className="text-sm font-semibold text-[#8F2822] dark:text-[#F09A94]">
                Emergency Guidance
              </h3>
              <p className="text-xs sm:text-sm text-foreground/85 leading-relaxed">
                If this is a life-threatening emergency, active threat, or urgent medical situation, move to a safe location and call emergency services or campus security first. Submitting a report online does not dispatch responders automatically.
              </p>
            </div>
          </div>
        </PageCard>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <PageCard className="p-5 flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-muted-foreground">My Submitted Reports</div>
              <div className="text-[28px] leading-tight font-bold tabular-nums text-foreground mt-1">
                {myTotal}
              </div>
              <div className="text-xs text-muted-foreground mt-1">From this browser session</div>
            </div>
            <div className="p-2 rounded-lg border bg-beige border-border text-foreground shrink-0">
              <Activity className="h-4 w-4" />
            </div>
          </PageCard>

          <PageCard className="p-5 flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-muted-foreground">Unresolved</div>
              <div className="text-[28px] leading-tight font-bold tabular-nums text-foreground mt-1">
                {myOpen}
              </div>
              <div className="text-xs text-muted-foreground mt-1">
                {myOpen > 0 ? "Awaiting safety review" : "No open reports"}
              </div>
            </div>
            <div className="p-2 rounded-lg border text-[#8C5B12] dark:text-[#F2C882] bg-[#B87A1E]/12 border-[#B87A1E]/25 shrink-0">
              <Clock className="h-4 w-4" />
            </div>
          </PageCard>

          <PageCard className="p-5 flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-muted-foreground">Resolved</div>
              <div className="text-[28px] leading-tight font-bold tabular-nums text-foreground mt-1">
                {myResolved}
              </div>
              <div className="text-xs text-muted-foreground mt-1">Closed by campus safety</div>
            </div>
            <div className="p-2 rounded-lg border text-[#3A5D46] dark:text-[#B4D8BF] bg-[#4F7A5D]/12 border-[#4F7A5D]/25 shrink-0">
              <CheckCircle2 className="h-4 w-4" />
            </div>
          </PageCard>
        </div>

        <PageCard className="overflow-hidden">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-foreground">
                Your Recent Reports
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Only reports submitted from your current browser session are visible here.
              </p>
            </div>
            <Link
              to="/history"
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline whitespace-nowrap shrink-0"
            >
              View History
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="divide-y divide-border">
            {myReports.slice(0, 5).map((inc) => (
              <Link
                key={inc.id}
                to="/history"
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 hover:bg-muted/40 transition-colors"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">
                      {formatLabel(inc.incident_type)}
                    </span>
                    <StatusBadge
                      label={formatLabel(inc.severity)}
                      className={severityBadgeClass(inc.severity)}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3 w-3 shrink-0" />
                      {inc.location}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{inc.id}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatShortDate(inc.created_at)}</span>
                  </div>
                </div>
                <div className="shrink-0">
                  <StatusBadge
                    label={formatLabel(inc.status)}
                    className={statusBadgeClass(inc.status)}
                  />
                </div>
              </Link>
            ))}

            {myReports.length === 0 && (
              <div className="px-6 py-12 text-center space-y-3">
                <FileText className="h-9 w-9 mx-auto text-muted-foreground/50" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-foreground">
                    No reports submitted yet
                  </p>
                  <p className="text-xs text-muted-foreground max-w-sm mx-auto leading-relaxed">
                    When you submit a campus safety report, it will appear here so you can check its status and reference number.
                  </p>
                </div>
                <Button asChild size="sm" className="min-h-[44px] sm:min-h-[36px]">
                  <Link to="/report">
                    <FilePlus2 className="h-3.5 w-3.5" />
                    Submit a Report
                  </Link>
                </Button>
              </div>
            )}
          </div>
        </PageCard>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <PageCard className="p-5 space-y-1.5">
            <div className="font-mono text-xs font-semibold text-primary">01</div>
            <h4 className="text-sm font-semibold text-foreground">Submit Quickly</h4>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Describe what happened and pick a location. You can include contact details so staff can follow up, or report anonymously.
            </p>
          </PageCard>
          <PageCard className="p-5 space-y-1.5">
            <div className="font-mono text-xs font-semibold text-primary">02</div>
            <h4 className="text-sm font-semibold text-foreground">Separate Private Record</h4>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Optional contact details are stored separately from the incident summary and visible only to you and the verified administrator.
            </p>
          </PageCard>
          <PageCard className="p-5 space-y-1.5">
            <div className="font-mono text-xs font-semibold text-primary">03</div>
            <h4 className="text-sm font-semibold text-foreground">Check Your Status</h4>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Open Incident History in this browser to see live updates on your submitted reports and suggested safety steps.
            </p>
          </PageCard>
        </div>
      </div>
    );
  }

  const { stats, distributions, time_series, recent_incidents, trends, safeguards } = data;

  const typeData = Object.entries(distributions.types || {}).map(([key, value]) => ({
    name: formatLabel(key),
    value: Number(value),
  }));

  const severityOrder = ["critical", "high", "medium", "low"];
  const severityData = severityOrder.map((sev) => ({
    name: formatLabel(sev),
    key: sev,
    incidents: Number(distributions.severity?.[sev] || 0),
  }));

  const activePriority = [...incidents]
    .filter((inc) => inc.status === "unresolved" || inc.status === "in_progress")
    .sort((a, b) => {
      const rankDiff =
        (SEVERITY_RANK[(b.severity || "").toLowerCase()] || 0) -
        (SEVERITY_RANK[(a.severity || "").toLowerCase()] || 0);
      if (rankDiff !== 0) return rankDiff;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });

  const resolvedTotal = distributions.status.resolved;
  const openTotal = distributions.status.unresolved;
  const combinedTotal = Math.max(1, resolvedTotal + openTotal);
  const resolvedPercent = Math.round((resolvedTotal / combinedTotal) * 100);

  const avgResLabel = formatDurationMinutes(stats.avg_resolution_time_minutes);

  const statCards = [
    {
      label: "Total Incidents",
      value: stats.total_incidents,
      change: trends.total_change,
      icon: Activity,
      accent: "text-foreground bg-beige border-border",
    },
    {
      label: "Active Incidents",
      value: stats.in_progress,
      change: stats.in_progress > 0 ? "Awaiting closure" : "Queue clear",
      icon: Clock,
      accent:
        "text-[#8C5B12] dark:text-[#F2C882] bg-[#B87A1E]/12 border-[#B87A1E]/25",
    },
    {
      label: "High / Critical",
      value: stats.high_severity,
      change: "Priority attention",
      icon: AlertTriangle,
      accent:
        "text-[#8F2822] dark:text-[#F09A94] bg-[#A6322B]/10 border-[#A6322B]/25",
    },
    {
      label: "Resolved",
      value: stats.resolved,
      change: trends.resolved_change,
      icon: CheckCircle2,
      accent:
        "text-[#3A5D46] dark:text-[#B4D8BF] bg-[#4F7A5D]/12 border-[#4F7A5D]/25",
    },
    {
      label: "Avg Resolution Time",
      value: avgResLabel,
      change:
        stats.avg_confidence_score !== null
          ? `AI confidence: ${stats.avg_confidence_score}% (${stats.gemini_scored_count})`
          : "Based on resolved timestamps",
      icon: Timer,
      accent:
        "text-[#9E4320] dark:text-[#F2AE8F] bg-[#C65D35]/12 border-[#C65D35]/25",
      compact: avgResLabel === "Not enough data",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-2xl sm:text-[26px] font-bold tracking-tight text-foreground">
            Campus Safety Command Center
          </h2>
          <p className="text-sm text-muted-foreground">
            Live overview of active campus incidents, triage priority, and resolution status.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {stats.total_stored_count === 0 && (
            <Button
              type="button"
              variant="outline"
              className="min-h-[44px] sm:min-h-[36px]"
              disabled={seeding}
              onClick={() => void handleSeedSamples()}
            >
              <Database className="h-4 w-4 text-primary" />
              {seeding ? "Loading..." : "Load Sample Data (Admin)"}
            </Button>
          )}
          <Button asChild className="min-h-[44px] sm:min-h-[36px]">
            <Link to="/report">
              <FilePlus2 className="h-4 w-4" />
              Report Incident
            </Link>
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <PageCard
              key={card.label}
              className="p-5 flex flex-col justify-between gap-3 hover:shadow-card-hover transition-shadow"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="text-xs font-medium text-muted-foreground">
                  {card.label}
                </span>
                <div className={`p-2 rounded-lg border shrink-0 ${card.accent}`}>
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <div>
                <div
                  className={
                    card.compact
                      ? "text-lg leading-tight font-bold text-muted-foreground"
                      : "text-[28px] leading-tight font-bold tabular-nums text-foreground"
                  }
                >
                  {card.value}
                </div>
                <div className="text-xs text-muted-foreground mt-1">{card.change}</div>
              </div>
            </PageCard>
          );
        })}
      </div>

      {/* Priority Active Incidents + Recent Activity */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <PageCard className="xl:col-span-7 overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-foreground">
                Active Incident Priority Queue
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Open reports ordered by severity and recency
              </p>
            </div>
            <Link
              to="/admin"
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline whitespace-nowrap shrink-0"
            >
              Manage Queue
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="divide-y divide-border flex-1">
            {activePriority.slice(0, 5).map((inc) => (
              <Link
                key={inc.id}
                to="/admin"
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 hover:bg-muted/40 transition-colors"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">
                      {formatLabel(inc.incident_type)}
                    </span>
                    <StatusBadge
                      label={formatLabel(inc.severity)}
                      className={severityBadgeClass(inc.severity)}
                    />
                    {inc.isSampleData && (
                      <StatusBadge
                        label="Sample Data"
                        className="bg-beige text-beige-foreground border-border"
                      />
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground line-clamp-1">
                    {inc.description}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3 w-3 shrink-0" />
                      {inc.location}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{inc.id}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatShortDate(inc.created_at)}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusBadge
                    label={formatLabel(inc.status)}
                    className={statusBadgeClass(inc.status)}
                  />
                </div>
              </Link>
            ))}

            {activePriority.length === 0 && (
              <div className="px-6 py-12 text-center space-y-2">
                <CheckCircle2 className="h-9 w-9 mx-auto text-success" />
                <p className="text-sm font-semibold text-foreground">No active incidents</p>
                <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                  All recorded incidents are resolved or no reports have been submitted yet.
                </p>
              </div>
            )}
          </div>
        </PageCard>

        <PageCard className="xl:col-span-5 overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-foreground">
                Recent Incident Activity
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Latest logged reports and resolution updates
              </p>
            </div>
          </div>

          <div className="divide-y divide-border flex-1">
            {recent_incidents.slice(0, 5).map((inc) => (
              <div key={inc.id} className="px-5 py-3.5 flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="text-sm font-medium text-foreground truncate">
                    {formatLabel(inc.incident_type)} — {inc.location}
                  </div>
                  <div className="text-xs text-muted-foreground tabular-nums">
                    {formatDateTime(inc.created_at)}
                    {inc.source === "gemini" && typeof inc.confidenceScore === "number"
                      ? ` · ${Math.round(inc.confidenceScore)}% AI confidence`
                      : inc.source === "heuristic_fallback"
                      ? " · Basic safety check"
                      : ""}
                  </div>
                </div>
                <StatusBadge
                  label={formatLabel(inc.status)}
                  className={statusBadgeClass(inc.status)}
                />
              </div>
            ))}

            {recent_incidents.length === 0 && (
              <div className="px-6 py-12 text-center text-xs text-muted-foreground">
                Submitted reports and status updates will appear here.
              </div>
            )}
          </div>

          <div className="px-5 py-3.5 border-t border-border bg-muted/30">
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="font-medium text-foreground">Response Status Overview</span>
              <span className="tabular-nums text-muted-foreground">
                {stats.total_incidents > 0 ? `${resolvedPercent}% resolved` : "No records yet"}
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-border overflow-hidden flex">
              <div
                className="h-full bg-success transition-all duration-300"
                style={{ width: `${stats.total_incidents > 0 ? resolvedPercent : 0}%` }}
              />
              <div
                className="h-full bg-primary transition-all duration-300"
                style={{
                  width: `${stats.total_incidents > 0 ? Math.max(0, 100 - resolvedPercent) : 0}%`,
                }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-muted-foreground mt-2 tabular-nums">
              <span>Resolved: {resolvedTotal}</span>
              <span>Open: {openTotal}</span>
            </div>
          </div>
        </PageCard>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <PageCard className="p-5 lg:col-span-2">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-foreground">7-Day Incident Trends</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Daily reported volume compared against resolved incidents (local dates)
            </p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={time_series} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="warmIncFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={CHART_PALETTE.burntOrange} stopOpacity={0.28} />
                    <stop offset="95%" stopColor={CHART_PALETTE.burntOrange} stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="warmResFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={CHART_PALETTE.sageGreen} stopOpacity={0.26} />
                    <stop offset="95%" stopColor={CHART_PALETTE.sageGreen} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis
                  dataKey="name"
                  stroke="hsl(var(--muted-foreground))"
                  fontSize={12}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  stroke="hsl(var(--muted-foreground))"
                  fontSize={12}
                  allowDecimals={false}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip content={<ChartTooltip />} />
                <Legend content={<ChartLegend />} />
                <Area
                  type="monotone"
                  dataKey="incidents"
                  name="Reported"
                  stroke={CHART_PALETTE.burntOrange}
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#warmIncFill)"
                />
                <Area
                  type="monotone"
                  dataKey="resolved"
                  name="Resolved"
                  stroke={CHART_PALETTE.sageGreen}
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#warmResFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </PageCard>

        <PageCard className="p-5">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-foreground">Incidents by Type</h3>
            <p className="text-xs text-muted-foreground mt-0.5">Distribution across categories</p>
          </div>
          <div className="h-72 w-full">
            {typeData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground text-center px-4">
                No incident categories recorded yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={typeData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="45%"
                    innerRadius={54}
                    outerRadius={84}
                    paddingAngle={2}
                    strokeWidth={0}
                  >
                    {typeData.map((entry, idx) => (
                      <Cell
                        key={entry.name}
                        fill={CHART_SERIES_COLORS[idx % CHART_SERIES_COLORS.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip content={<ChartTooltip />} />
                  <Legend content={<ChartLegend />} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </PageCard>
      </div>

      {/* Severity Distribution + Data & Review Safeguards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <PageCard className="p-5">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-foreground">Severity Distribution</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Active and historical incidents by urgency tier
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={severityData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis
                  dataKey="name"
                  stroke="hsl(var(--muted-foreground))"
                  fontSize={12}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  stroke="hsl(var(--muted-foreground))"
                  fontSize={12}
                  allowDecimals={false}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip content={<ChartTooltip valuePrefix="Incidents" />} />
                <Bar dataKey="incidents" radius={[6, 6, 0, 0]} maxBarSize={56}>
                  {severityData.map((entry) => (
                    <Cell key={entry.name} fill={severityColorHex(entry.key)} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </PageCard>

        <PageCard className="p-5 flex flex-col">
          <div className="flex items-start justify-between gap-4 mb-4">
            <div>
              <h3 className="text-base font-semibold text-foreground">Data &amp; Review Safeguards</h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                How stored reports and contact details are protected
              </p>
            </div>
            <ShieldCheck className="h-5 w-5 text-success shrink-0" />
          </div>

          <div className="divide-y divide-border flex-1">
            {safeguards.map((item) => (
              <div key={item.title} className="py-3.5 first:pt-1 last:pb-0 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-foreground">{item.title}</span>
                  <StatusBadge
                    label={item.status}
                    className={statusBadgeClass(item.status)}
                  />
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">{item.description}</p>
              </div>
            ))}
          </div>
        </PageCard>
      </div>

      {/* Recent Incidents Table (Desktop) + Cards (Mobile) */}
      <PageCard className="overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-foreground">Recent Incidents</h3>
            <p className="text-xs text-muted-foreground mt-0.5">Latest stored campus records</p>
          </div>
          <Link
            to="/history"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline whitespace-nowrap shrink-0"
          >
            View All History
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                <th className="py-3 px-4">ID</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Location</th>
                <th className="py-3 px-4">Severity</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Source / Confidence</th>
                <th className="py-3 px-4 text-right">Reported</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {recent_incidents.slice(0, 6).map((inc) => (
                <tr key={inc.id} className="hover:bg-muted/35 transition-colors">
                  <td className="py-3 px-4 font-mono text-xs text-muted-foreground whitespace-nowrap">
                    {inc.id}
                  </td>
                  <td className="py-3 px-4 font-medium text-foreground whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <span>{formatLabel(inc.incident_type)}</span>
                      {inc.isSampleData && (
                        <StatusBadge
                          label="Sample"
                          className="bg-beige text-beige-foreground border-border"
                        />
                      )}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-muted-foreground">{inc.location}</td>
                  <td className="py-3 px-4">
                    <StatusBadge
                      label={formatLabel(inc.severity)}
                      className={severityBadgeClass(inc.severity)}
                    />
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge
                      label={formatLabel(inc.status)}
                      className={statusBadgeClass(inc.status)}
                    />
                  </td>
                  <td className="py-3 px-4 text-right text-xs font-medium tabular-nums text-foreground">
                    {inc.source === "gemini" && typeof inc.confidenceScore === "number"
                      ? `${Math.round(inc.confidenceScore)}% (AI)`
                      : "Basic check"}
                  </td>
                  <td className="py-3 px-4 text-right text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                    {formatDateTime(inc.created_at)}
                  </td>
                </tr>
              ))}
              {recent_incidents.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-muted-foreground">
                    No incidents stored yet. Submit a report or load sample data above.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="md:hidden divide-y divide-border">
          {recent_incidents.slice(0, 6).map((inc) => (
            <div key={inc.id} className="p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-sm text-foreground">
                      {formatLabel(inc.incident_type)}
                    </span>
                    {inc.isSampleData && (
                      <StatusBadge
                        label="Sample"
                        className="bg-beige text-beige-foreground border-border"
                      />
                    )}
                  </div>
                  <div className="font-mono text-[11px] text-muted-foreground">{inc.id}</div>
                </div>
                <StatusBadge
                  label={formatLabel(inc.severity)}
                  className={severityBadgeClass(inc.severity)}
                />
              </div>
              <div className="text-xs text-muted-foreground">
                {inc.location} · {formatShortDate(inc.created_at)} ·{" "}
                <span className="tabular-nums">
                  {inc.source === "gemini" && typeof inc.confidenceScore === "number"
                    ? `${Math.round(inc.confidenceScore)}% AI confidence`
                    : "Basic check"}
                </span>
              </div>
              <div>
                <StatusBadge
                  label={formatLabel(inc.status)}
                  className={statusBadgeClass(inc.status)}
                />
              </div>
            </div>
          ))}
          {recent_incidents.length === 0 && (
            <div className="p-8 text-center text-xs text-muted-foreground">
              No incidents stored yet.
            </div>
          )}
        </div>
      </PageCard>
    </div>
  );
}
