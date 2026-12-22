import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Play,
  ShieldCheck,
  CheckCircle2,
  Lightbulb,
  Gauge,
} from "lucide-react";
import {
  ResponsiveContainer,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";
import apiClient from "@/lib/api";
import {
  ChartTooltip,
  ErrorState,
  LoadingState,
  PageCard,
  StatusBadge,
} from "@/components/DashboardPrimitives";
import { formatLabel } from "@/lib/utils";

export default function InsightsPage() {
  const queryClient = useQueryClient();
  const [selectedScenario, setSelectedScenario] = useState("theft");

  const overviewQuery = useQuery({
    queryKey: ["analytics-overview"],
    queryFn: async () => {
      const res = await fetch("/api/analytics/overview");
      if (!res.ok) throw new Error("Failed to load overview analytics");
      return res.json();
    },
  });

  const trendsQuery = useQuery({
    queryKey: ["analytics-trends"],
    queryFn: async () => {
      const res = await fetch("/api/analytics/trends");
      if (!res.ok) throw new Error("Failed to load trend analytics");
      return res.json();
    },
  });

  const policiesQuery = useQuery({
    queryKey: ["analytics-policies"],
    queryFn: async () => {
      const res = await fetch("/api/analytics/policies");
      if (!res.ok) throw new Error("Failed to load policy analytics");
      return res.json();
    },
  });

  const performanceQuery = useQuery({
    queryKey: ["performance-insights"],
    queryFn: async () => {
      const res = await fetch("/api/v1/analytics/performance-insights");
      if (!res.ok) throw new Error("Failed to load performance insights");
      return res.json();
    },
  });

  const scenariosQuery = useQuery({
    queryKey: ["simulation-scenarios"],
    queryFn: () => apiClient.getSimulationScenarios(),
  });

  const runSimulationMutation = useMutation({
    mutationFn: (scenarioType: string) =>
      apiClient.runSimulation({
        scenario_type: scenarioType,
        incident_count: 1,
        time_acceleration: 1,
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      queryClient.invalidateQueries({ queryKey: ["dashboard-analytics"] });
      queryClient.invalidateQueries({ queryKey: ["incident-history"] });
      queryClient.invalidateQueries({ queryKey: ["review-queue"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-overview"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-trends"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Simulation failed.");
    },
  });

  if (
    overviewQuery.isLoading ||
    trendsQuery.isLoading ||
    policiesQuery.isLoading ||
    performanceQuery.isLoading
  ) {
    return <LoadingState message="Loading analytics and evaluation insights..." />;
  }

  if (overviewQuery.error || !overviewQuery.data) {
    return (
      <ErrorState
        message="Could not fetch analytics overview."
        onRetry={() => overviewQuery.refetch()}
      />
    );
  }

  const overview = overviewQuery.data;
  const trends = trendsQuery.data;
  const policies = policiesQuery.data;
  const insights = performanceQuery.data?.insights;
  const scenarios = scenariosQuery.data?.scenarios || {};

  const dayOfWeekData = Object.entries(trends?.day_of_week || {}).map(([day, count]) => ({
    day: day.slice(0, 3),
    incidents: Number(count),
  }));

  const hotspotData = Object.entries(trends?.location_hotspots || {})
    .map(([location, count]) => ({ location, count: Number(count) }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold">Evaluation Insights & Simulation</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Performance benchmarks, campus hotspot trends, compliance checks, and live scenario runner.
          </p>
        </div>

        <PageCard className="p-2 flex flex-wrap items-center gap-2">
          <select
            value={selectedScenario}
            onChange={(e) => setSelectedScenario(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          >
            {Object.entries(scenarios).map(([key, val]: [string, any]) => (
              <option key={key} value={key}>
                {val?.name || formatLabel(key)}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={runSimulationMutation.isPending}
            onClick={() => runSimulationMutation.mutate(selectedScenario)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 disabled:opacity-60"
          >
            <Play className="h-3.5 w-3.5" />
            {runSimulationMutation.isPending ? "Running..." : "Run Simulation"}
          </button>
        </PageCard>
      </div>

      {/* Accuracy & efficiency metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <PageCard className="p-5">
          <div className="text-xs text-muted-foreground uppercase">Classification Accuracy</div>
          <div className="text-2xl font-bold font-sora mt-1">
            {insights?.accuracy?.overall_accuracy ?? "—"}%
          </div>
          <div className="text-xs text-muted-foreground mt-1">
            Severity prediction: {insights?.accuracy?.severity_prediction_accuracy ?? "—"}%
          </div>
        </PageCard>
        <PageCard className="p-5">
          <div className="text-xs text-muted-foreground uppercase">Autonomous Resolution</div>
          <div className="text-2xl font-bold font-sora mt-1">
            {insights?.resolution?.autonomous_resolution_rate ?? "—"}%
          </div>
          <div className="text-xs text-muted-foreground mt-1">
            Human review rate: {insights?.resolution?.human_intervention_rate ?? "—"}%
          </div>
        </PageCard>
        <PageCard className="p-5">
          <div className="text-xs text-muted-foreground uppercase">Avg Resolution Time</div>
          <div className="text-2xl font-bold font-sora mt-1">
            {insights?.resolution?.avg_resolution_time_minutes ?? "—"} min
          </div>
          <div className="text-xs text-muted-foreground mt-1">
            First response: {insights?.resolution?.first_response_latency_seconds ?? "—"}s
          </div>
        </PageCard>
        <PageCard className="p-5">
          <div className="text-xs text-muted-foreground uppercase">Spam Defense</div>
          <div className="text-2xl font-bold font-sora mt-1">
            {insights?.spam_defense?.total_spam_blocked ?? 0}
          </div>
          <div className="text-xs text-muted-foreground mt-1">
            Gibberish blocked: {insights?.spam_defense?.gibberish_detected ?? 0}
          </div>
        </PageCard>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <PageCard className="p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold">Pipeline Evaluation Radar</h3>
              <p className="text-xs text-muted-foreground">
                Overall Score: {overview.overall_score}% (+{overview.trend}%)
              </p>
            </div>
            <Gauge className="h-5 w-5 text-primary" />
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={overview.performance_metrics || []}>
                <PolarGrid stroke="hsl(var(--border))" />
                <PolarAngleAxis
                  dataKey="subject"
                  tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }}
                />
                <PolarRadiusAxis
                  angle={30}
                  domain={[0, 100]}
                  tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10 }}
                />
                <Radar
                  name="Score"
                  dataKey="score"
                  stroke="#0ea5e9"
                  fill="#0ea5e9"
                  fillOpacity={0.35}
                />
                <Tooltip content={<ChartTooltip valuePrefix="Score" />} />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </PageCard>

        <PageCard className="p-5">
          <div className="mb-4">
            <h3 className="text-base font-semibold">Activity by Day of Week</h3>
            <p className="text-xs text-muted-foreground">
              {trends?.period || "Last 30 Days"} • Anonymous rate:{" "}
              {trends?.anonymous_reporting_rate ?? 0}%
            </p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dayOfWeekData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="day" stroke="hsl(var(--muted-foreground))" fontSize={12} />
                <YAxis stroke="hsl(var(--muted-foreground))" fontSize={12} allowDecimals={false} />
                <Tooltip content={<ChartTooltip valuePrefix="Incidents" />} />
                <Bar dataKey="incidents" fill="#6366f1" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </PageCard>
      </div>

      {/* Hotspots & Policy checks */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <PageCard className="p-5 space-y-4">
          <h3 className="text-base font-semibold">Location Hotspots</h3>
          <div className="space-y-3">
            {hotspotData.map((spot) => {
              const max = hotspotData[0]?.count || 1;
              return (
                <div key={spot.location}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium truncate pr-2">{spot.location}</span>
                    <span className="font-semibold">{spot.count}</span>
                  </div>
                  <div className="h-2 rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-full bg-primary rounded-full"
                      style={{ width: `${Math.round((spot.count / max) * 100)}%` }}
                    />
                  </div>
                </div>
              );
            })}
            {hotspotData.length === 0 && (
              <p className="text-sm text-muted-foreground">No location data yet.</p>
            )}
          </div>
        </PageCard>

        <PageCard className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold">Policy Compliance Checklist</h3>
            <StatusBadge
              label={`${policies?.compliance_rate ?? 0}% Compliant`}
              className="bg-success/15 text-emerald-700 dark:text-emerald-400 border-success/30"
            />
          </div>
          <div className="space-y-2.5">
            {(policies?.items || []).map((item: any) => (
              <div
                key={item.label}
                className="flex items-start gap-2.5 p-3 rounded-lg border border-border bg-background/60"
              >
                {item.status ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                ) : (
                  <ShieldCheck className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="text-sm font-medium">{item.label}</div>
                  <div className="text-xs text-muted-foreground">{item.description}</div>
                </div>
              </div>
            ))}
          </div>
        </PageCard>
      </div>

      {/* Lessons learned */}
      <PageCard className="p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Lightbulb className="h-5 w-5 text-amber-500" />
          <h3 className="text-base font-semibold">Lessons Learned & Recommendations</h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(overview.lessons_learned || []).map((lesson: any) => (
            <div
              key={lesson.title}
              className="p-4 rounded-lg border border-border bg-background/60 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">{lesson.title}</span>
                <StatusBadge
                  label={`Impact: ${lesson.impact}`}
                  className="bg-primary/10 text-primary border-primary/25"
                />
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">{lesson.insight}</p>
            </div>
          ))}
        </div>
      </PageCard>
    </div>
  );
}
