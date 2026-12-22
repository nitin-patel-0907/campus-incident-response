import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ShieldCheck,
  TrendingUp,
  FilePlus2,
  ArrowRight,
  Activity,
  Database,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  Legend,
} from "recharts";
import { useAuth } from "@/components/FirebaseProvider";
import {
  fetchDashboardAnalyticsFromFirestore,
  seedSampleIncidentsToFirestore,
} from "@/lib/firestoreStore";
import {
  ChartLegend,
  ChartTooltip,
  ErrorState,
  LoadingState,
  PageCard,
  StatusBadge,
} from "@/components/DashboardPrimitives";
import {
  formatDateTime,
  formatLabel,
  severityBadgeClass,
  statusBadgeClass,
} from "@/lib/utils";

const PIE_COLORS = ["#0ea5e9", "#6366f1", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6"];

export default function DashboardPage() {
  const { user, isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [seeding, setSeeding] = useState(false);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["dashboard-analytics", user?.uid, isAdmin],
    enabled: Boolean(user?.uid),
    queryFn: () =>
      fetchDashboardAnalyticsFromFirestore({
        uid: user!.uid,
        isAdmin,
      }),
  });

  const handleSeedSamples = async () => {
    if (!user?.uid) return;
    setSeeding(true);
    try {
      const count = await seedSampleIncidentsToFirestore(user.uid);
      toast.success(`Saved ${count} sample campus incidents to Firestore.`);
      queryClient.invalidateQueries({ queryKey: ["dashboard-analytics"] });
      queryClient.invalidateQueries({ queryKey: ["incident-history"] });
      queryClient.invalidateQueries({ queryKey: ["review-queue"] });
      queryClient.invalidateQueries({ queryKey: ["insights-data"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to seed sample incidents.");
    } finally {
      setSeeding(false);
    }
  };

  if (isLoading) return <LoadingState message="Loading campus safety dashboard..." />;
  if (error || !data) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : "Dashboard analytics unavailable."}
        onRetry={() => refetch()}
      />
    );
  }

  const { stats, distributions, time_series, recent_incidents, trends, compliance } = data;

  const typeData = Object.entries(distributions?.types || {}).map(([key, value]) => ({
    name: formatLabel(key),
    value: Number(value),
  }));

  const severityOrder = ["low", "medium", "high", "critical"];
  const severityData = severityOrder.map((sev) => ({
    name: formatLabel(sev),
    incidents: Number(distributions?.severity?.[sev] || 0),
  }));

  const statCards = [
    {
      label: "Total Incidents",
      value: stats.total_incidents,
      change: trends.total_change,
      icon: Activity,
      accent: "text-primary bg-primary/10 border-primary/20",
    },
    {
      label: "Resolved",
      value: stats.resolved,
      change: trends.resolved_change,
      icon: CheckCircle2,
      accent: "text-emerald-600 dark:text-emerald-400 bg-success/10 border-success/20",
    },
    {
      label: "Open / Unresolved",
      value: stats.in_progress,
      change: "Active queue",
      icon: Clock,
      accent: "text-amber-600 dark:text-amber-400 bg-warning/10 border-warning/20",
    },
    {
      label: "High / Critical",
      value: stats.high_severity,
      change: "Priority watch",
      icon: AlertTriangle,
      accent: "text-destructive bg-destructive/10 border-destructive/20",
    },
    {
      label: "Avg Response Score",
      value: `${stats.avg_response_score}%`,
      change: trends.response_score_change,
      icon: TrendingUp,
      accent: "text-sky-600 dark:text-sky-400 bg-sky-500/10 border-sky-500/20",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold">Campus Safety Overview</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Persistent Cloud Firestore summary of incidents, triage scores, and policy compliance.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {stats.total_incidents === 0 && (
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeedSamples}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-border bg-card hover:bg-muted text-sm font-medium transition-colors"
            >
              <Database className="h-4 w-4 text-primary" />
              {seeding ? "Seeding..." : "Load Sample Incidents"}
            </button>
          )}
          <Link
            to="/report"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 transition-opacity shrink-0"
          >
            <FilePlus2 className="h-4 w-4" />
            Report Incident
          </Link>
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <PageCard key={card.label} className="p-5 flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-3">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  {card.label}
                </span>
                <div className={`p-2 rounded-lg border ${card.accent}`}>
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <div>
                <div className="text-2xl font-bold font-sora">{card.value}</div>
                <div className="text-xs text-muted-foreground mt-1">{card.change}</div>
              </div>
            </PageCard>
          );
        })}
      </div>

      {/* Charts grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <PageCard className="p-5 lg:col-span-2">
          <div className="mb-4">
            <h3 className="text-base font-semibold">7-Day Incident Activity</h3>
            <p className="text-xs text-muted-foreground">
              Reported volume compared to resolved cases
            </p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={time_series} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="incFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0ea5e9" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#0ea5e9" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="resFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="name" stroke="hsl(var(--muted-foreground))" fontSize={12} />
                <YAxis stroke="hsl(var(--muted-foreground))" fontSize={12} allowDecimals={false} />
                <Tooltip content={<ChartTooltip />} />
                <Legend content={<ChartLegend />} />
                <Area
                  type="monotone"
                  dataKey="incidents"
                  name="Incidents"
                  stroke="#0ea5e9"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#incFill)"
                />
                <Area
                  type="monotone"
                  dataKey="resolved"
                  name="Resolved"
                  stroke="#10b981"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#resFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </PageCard>

        <PageCard className="p-5">
          <div className="mb-4">
            <h3 className="text-base font-semibold">Incidents by Type</h3>
            <p className="text-xs text-muted-foreground">Category breakdown</p>
          </div>
          <div className="h-72 w-full">
            {typeData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground text-center px-4">
                No incident categories yet. Submit a report or load sample incidents.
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
                    innerRadius={52}
                    outerRadius={82}
                    paddingAngle={3}
                  >
                    {typeData.map((entry, idx) => (
                      <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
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

      {/* Severity + Compliance */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <PageCard className="p-5">
          <div className="mb-4">
            <h3 className="text-base font-semibold">Severity Distribution</h3>
            <p className="text-xs text-muted-foreground">Incident volume by urgency tier</p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={severityData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="name" stroke="hsl(var(--muted-foreground))" fontSize={12} />
                <YAxis stroke="hsl(var(--muted-foreground))" fontSize={12} allowDecimals={false} />
                <Tooltip content={<ChartTooltip valuePrefix="Incidents" />} />
                <Bar dataKey="incidents" radius={[6, 6, 0, 0]}>
                  {severityData.map((entry) => {
                    const color =
                      entry.name === "Critical"
                        ? "#ef4444"
                        : entry.name === "High"
                        ? "#f97316"
                        : entry.name === "Medium"
                        ? "#f59e0b"
                        : "#10b981";
                    return <Cell key={entry.name} fill={color} />;
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </PageCard>

        <PageCard className="p-5 flex flex-col">
          <div className="flex items-start justify-between gap-4 mb-4">
            <div>
              <h3 className="text-base font-semibold">Policy Compliance</h3>
              <p className="text-xs text-muted-foreground">
                Institutional governance & safety checks
              </p>
            </div>
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-success/10 border border-success/30 text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="h-4 w-4" />
              <span className="text-sm font-bold">
                {compliance.overall_score.overall_score}% ({compliance.overall_score.grade})
              </span>
            </div>
          </div>

          <div className="space-y-3 flex-1">
            {compliance.policy_checks.map((check) => (
              <div
                key={check.policy}
                className="p-3.5 rounded-lg border border-border bg-background/60"
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-sm font-medium">{check.policy}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold">{check.score}%</span>
                    <StatusBadge
                      label={formatLabel(check.status)}
                      className={statusBadgeClass(check.status)}
                    />
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">{check.description}</p>
                <div className="mt-2 h-1.5 w-full rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full bg-success rounded-full"
                    style={{ width: `${Math.min(100, check.score)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </PageCard>
      </div>

      {/* Recent Incidents */}
      <PageCard className="overflow-hidden">
        <div className="p-5 border-b border-border flex items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold">Recent Incidents</h3>
            <p className="text-xs text-muted-foreground">Latest persistent records</p>
          </div>
          <Link
            to="/history"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
          >
            View all
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-left text-xs uppercase tracking-wider text-muted-foreground">
                <th className="py-3 px-4">ID</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Location</th>
                <th className="py-3 px-4">Severity</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Score</th>
                <th className="py-3 px-4">Reported</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {recent_incidents.slice(0, 6).map((inc) => (
                <tr key={inc.id} className="hover:bg-muted/30 transition-colors">
                  <td className="py-3 px-4 font-mono text-xs whitespace-nowrap">{inc.id}</td>
                  <td className="py-3 px-4 font-medium">{formatLabel(inc.incident_type)}</td>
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
                  <td className="py-3 px-4 font-medium">
                    {Math.round(inc.confidence_score || 0)}%
                  </td>
                  <td className="py-3 px-4 text-xs text-muted-foreground whitespace-nowrap">
                    {formatDateTime(inc.created_at)}
                  </td>
                </tr>
              ))}
              {recent_incidents.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-muted-foreground">
                    No incidents stored yet. Submit a report or click Load Sample Incidents above.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </PageCard>
    </div>
  );
}
