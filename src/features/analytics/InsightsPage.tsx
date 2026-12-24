import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Navigate } from "react-router-dom";
import { CheckCircle2, FilterX, Info, ShieldCheck } from "lucide-react";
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
import { useAuth } from "@/features/auth/FirebaseProvider";
import { CAMPUS_LOCATIONS } from "@/lib/config/campusConfig";
import { FILTER_CATEGORY_OPTIONS } from "@/lib/validation/incidentEngine";
import { fetchInsightsFromFirestore } from "@/lib/firebase/analyticsRepository";
import type { IncidentQueryFilters } from "@/lib/firebase/types";
import {
  ChartLegend,
  ChartTooltip,
  DashboardSkeleton,
  ErrorState,
  PageCard,
  StatusBadge,
} from "@/components/shared/DashboardPrimitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  CHART_PALETTE,
  CHART_SERIES_COLORS,
  formatDurationMinutes,
  formatLabel,
  formatUserFriendlyError,
  severityColorHex,
} from "@/lib/utils/cn";

type Granularity = "daily" | "weekly" | "monthly";

function statusColorHex(status: string): string {
  switch (status) {
    case "resolved":
      return CHART_PALETTE.sageGreen;
    case "in_progress":
      return CHART_PALETTE.burntOrange;
    case "unresolved":
      return CHART_PALETTE.amber;
    case "spam":
      return CHART_PALETTE.deepRed;
    default:
      return CHART_PALETTE.warmTaupe;
  }
}

export default function InsightsPage() {
  const { user, authReady, isAdmin } = useAuth();

  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [locationFilter, setLocationFilter] = useState("all");
  const [granularity, setGranularity] = useState<Granularity>("daily");
  const [hideSamples, setHideSamples] = useState(false);

  const filters: IncidentQueryFilters = useMemo(
    () => ({
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      incidentType: categoryFilter,
      severity: severityFilter,
      status: statusFilter,
      location: locationFilter,
      includeSampleData: !hideSamples,
    }),
    [dateFrom, dateTo, categoryFilter, severityFilter, statusFilter, locationFilter, hideSamples]
  );

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["insights-data", user?.uid, isAdmin, filters],
    enabled: Boolean(authReady && isAdmin && user?.uid),
    queryFn: () => fetchInsightsFromFirestore({ uid: user!.uid, isAdmin, filters }),
  });

  if (!authReady) return <DashboardSkeleton cards={4} />;
  if (!isAdmin) return <Navigate to="/" replace />;
  if (isLoading) return <DashboardSkeleton cards={4} />;
  if (error || !data) {
    return (
      <ErrorState
        message={formatUserFriendlyError(
          error,
          "Unable to load analytics from the database. No zero placeholder figures are shown."
        )}
        onRetry={() => refetch()}
      />
    );
  }

  const { counts, metrics, trends, data_quality, safeguards } = data;

  const trendSeries =
    granularity === "daily"
      ? trends.daily
      : granularity === "weekly"
      ? trends.weekly
      : trends.monthly;

  const categoryData = Object.entries(trends.types)
    .map(([type, count]) => ({ name: formatLabel(type), count: Number(count) }))
    .sort((a, b) => b.count - a.count);

  const severityData = ["critical", "high", "medium", "low"].map((sev) => ({
    key: sev,
    name: formatLabel(sev),
    count: Number(trends.severities[sev] || 0),
  }));

  const statusData = [
    { key: "unresolved", name: "Unresolved", value: Number(trends.statuses.unresolved || 0) },
    { key: "in_progress", name: "In Progress", value: Number(trends.statuses.in_progress || 0) },
    { key: "resolved", name: "Resolved", value: Number(trends.statuses.resolved || 0) },
    { key: "spam", name: "Spam / Invalid", value: Number(trends.statuses.spam || 0) },
  ].filter((item) => item.value > 0);

  const hotspotData = Object.entries(trends.location_hotspots)
    .map(([location, count]) => ({ location, count: Number(count) }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const locationOptions = Array.from(
    new Set([...CAMPUS_LOCATIONS, ...Object.keys(trends.location_hotspots)])
  ).sort((a, b) => a.localeCompare(b));

  const ageingData = trends.ageing;
  const resolutionBucketData = trends.resolution_buckets;
  const sourceData = trends.classification_sources.filter((item) => item.count > 0);

  const handleResetFilters = () => {
    setDateFrom("");
    setDateTo("");
    setCategoryFilter("all");
    setSeverityFilter("all");
    setStatusFilter("all");
    setLocationFilter("all");
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-2xl sm:text-[26px] font-bold tracking-tight text-foreground">
          Campus Safety Insights
        </h2>
        <p className="text-sm text-muted-foreground">
          Institutional reporting calculated directly from stored Firestore complaint records (Asia/Kolkata IST).
        </p>
      </div>

      {data_quality.sample_database_count > 0 && (
        <div className="p-3 rounded-xl border border-warning/40 bg-warning/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-foreground">
          <span>
            {hideSamples ? (
              <>
                <strong>Sample data hidden:</strong> {data_quality.sample_database_count} sample
                complaint{data_quality.sample_database_count === 1 ? "" : "s"} excluded from charts
                and KPIs.
              </>
            ) : (
              <>
                <strong>Includes sample data:</strong> {data_quality.sample_database_count} sample
                complaint{data_quality.sample_database_count === 1 ? "" : "s"} are included in these
                charts and KPIs.
              </>
            )}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setHideSamples((prev) => !prev)}
            className="shrink-0 min-h-[34px]"
          >
            {hideSamples ? "Show sample data" : "Hide sample data"}
          </Button>
        </div>
      )}

      {/* Filters Bar */}
      <PageCard className="p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-muted-foreground mb-1">
              From Date (IST)
            </label>
            <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-muted-foreground mb-1">
              To Date (IST)
            </label>
            <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-muted-foreground mb-1">
              Category
            </label>
            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Categories</SelectItem>
                {FILTER_CATEGORY_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-muted-foreground mb-1">
              Severity
            </label>
            <Select value={severityFilter} onValueChange={setSeverityFilter}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Severities</SelectItem>
                <SelectItem value="critical">Critical</SelectItem>
                <SelectItem value="high">High</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="low">Low</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-muted-foreground mb-1">
              Status
            </label>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="unresolved">Unresolved</SelectItem>
                <SelectItem value="in_progress">In Progress</SelectItem>
                <SelectItem value="resolved">Resolved</SelectItem>
                <SelectItem value="spam">Spam / Invalid</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-muted-foreground mb-1">
              Campus Location
            </label>
            <Select value={locationFilter} onValueChange={setLocationFilter}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Locations</SelectItem>
                {locationOptions.map((loc) => (
                  <SelectItem key={loc} value={loc}>
                    {loc}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-border">
          <div className="flex items-center gap-2">
            {isFetching && <span className="text-xs text-muted-foreground">Updating...</span>}
            <Button type="button" variant="outline" size="sm" onClick={handleResetFilters}>
              <FilterX className="h-3.5 w-3.5" />
              Reset Filters
            </Button>
          </div>
        </div>
      </PageCard>

      {/* Data Transparency Banner */}
      <div className="p-3.5 rounded-xl border border-border bg-muted/35 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
        <div className="flex items-start gap-2 text-foreground">
          <Info className="h-4 w-4 text-primary shrink-0 mt-0.5" />
          <div>
            <strong>Dataset Scope:</strong> Date range:{" "}
            <span className="font-medium">{trends.date_range_label}</span> · Analysed:{" "}
            <span className="font-semibold tabular-nums">{counts.analyzed_count}</span> matching
            record{counts.analyzed_count === 1 ? "" : "s"} ({counts.analyzed_sample} active,{" "}
            {counts.spam_moderated} spam/invalid) of{" "}
            <span className="font-semibold tabular-nums">{counts.total_stored}</span> total stored
            in database.{" "}
            <span className="text-muted-foreground">
              {data_quality.server_date_filtered
                ? "IST date bounds applied in Firestore query."
                : "Full paginated database scan."}
            </span>
            {data_quality.server_constraints_applied.length > 0 && (
              <span className="text-muted-foreground">
                {" "}
                (Server filters: {data_quality.server_constraints_applied.join(", ")}.)
              </span>
            )}
            {data_quality.sample_database_count > 0 && (
              <>
                {" "}
                <span className="text-muted-foreground">
                  {data_quality.include_sample_data
                    ? `(Includes ${data_quality.sample_database_count} sample record${
                        data_quality.sample_database_count === 1 ? "" : "s"
                      }.)`
                    : `(${data_quality.sample_database_count} sample record${
                        data_quality.sample_database_count === 1 ? "" : "s"
                      } hidden.)`}
                </span>
              </>
            )}
          </div>
        </div>
        {data_quality.is_truncated && (
          <StatusBadge
            label="Partial scan returned"
            className="bg-[#B87A1E]/12 text-[#8C5B12] dark:text-[#F2C882] border-[#B87A1E]/30 shrink-0"
          />
        )}
      </div>

      {data_quality.index_fallback_used && (
        <div className="p-3 rounded-lg border border-border bg-beige/40 text-[11px] text-muted-foreground">
          Note: One or more composite Firestore indexes are not yet deployed; records were fetched via ordered paginated scan and filtered accurately.
        </div>
      )}

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <PageCard className="p-5">
          <div className="text-xs font-medium text-muted-foreground">Total in Database</div>
          <div className="text-[28px] font-bold tabular-nums text-foreground mt-1">
            {counts.total_stored.toLocaleString("en-IN")}
          </div>
          <div className="text-xs text-muted-foreground mt-1 tabular-nums">
            {counts.analyzed_count} matched current filter
          </div>
        </PageCard>

        <PageCard className="p-5">
          <div className="text-xs font-medium text-muted-foreground">Resolution Rate</div>
          <div className="text-[28px] font-bold tabular-nums text-foreground mt-1">
            {metrics.resolution_rate_pct !== null ? `${metrics.resolution_rate_pct}%` : "Not enough data"}
          </div>
          <div className="text-xs text-muted-foreground mt-1 tabular-nums">
            {counts.resolved} of {counts.analyzed_sample} active complaints resolved
          </div>
        </PageCard>

        <PageCard className="p-5">
          <div className="text-xs font-medium text-muted-foreground">Median Resolution Time</div>
          <div className="text-[28px] font-bold tabular-nums text-foreground mt-1">
            {formatDurationMinutes(metrics.median_resolution_time_minutes)}
          </div>
          <div className="text-xs text-muted-foreground mt-1 tabular-nums">
            Avg: {formatDurationMinutes(metrics.avg_resolution_time_minutes)} ({metrics.resolved_with_timestamps_count} resolved)
          </div>
        </PageCard>

        <PageCard className="p-5">
          <div className="text-xs font-medium text-muted-foreground">Human Review &amp; Privacy</div>
          <div className="text-[28px] font-bold tabular-nums text-foreground mt-1">
            {metrics.human_review_rate_pct !== null ? `${metrics.human_review_rate_pct}%` : "Not enough data"}
          </div>
          <div className="text-xs text-muted-foreground mt-1 tabular-nums">
            Routed to review ·{" "}
            {metrics.anonymous_reporting_rate_pct !== null
              ? `${metrics.anonymous_reporting_rate_pct}% anonymous`
              : "0 anonymous"}
          </div>
        </PageCard>
      </div>

      {/* Chart 1: Complaint Submission Trend (Daily / Weekly / Monthly) */}
      <PageCard className="p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base font-semibold text-foreground">
              1. Complaint Submission Trend
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Active non-spam submissions versus resolved complaints grouped in Asia/Kolkata (IST)
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-border p-0.5 bg-muted/40 self-start">
            {(["daily", "weekly", "monthly"] as Granularity[]).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGranularity(g)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors capitalize ${
                  granularity === g
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>
        <div className="h-72 w-full">
          {trendSeries.length === 0 ? (
            <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
              No matching complaints for the selected filters.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendSeries} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="insightCompFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={CHART_PALETTE.burntOrange} stopOpacity={0.28} />
                    <stop offset="95%" stopColor={CHART_PALETTE.burntOrange} stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="insightResFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={CHART_PALETTE.sageGreen} stopOpacity={0.24} />
                    <stop offset="95%" stopColor={CHART_PALETTE.sageGreen} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis dataKey="label" stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} allowDecimals={false} tickLine={false} axisLine={false} />
                <Tooltip content={<ChartTooltip />} />
                <Legend content={<ChartLegend />} />
                <Area
                  type="monotone"
                  dataKey="complaints"
                  name="Submitted"
                  stroke={CHART_PALETTE.burntOrange}
                  strokeWidth={2}
                  fill="url(#insightCompFill)"
                />
                <Area
                  type="monotone"
                  dataKey="resolved"
                  name="Resolved"
                  stroke={CHART_PALETTE.sageGreen}
                  strokeWidth={2}
                  fill="url(#insightResFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </PageCard>

      {/* Row 2: Category & Severity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Chart 2: Category Distribution */}
        <PageCard className="p-5">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-foreground">
              2. Complaint Category Distribution
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Non-spam complaints grouped by institutional category
            </p>
          </div>
          <div className="h-72 w-full">
            {categoryData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                Not enough data.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categoryData} layout="vertical" margin={{ top: 4, right: 20, left: 16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis type="category" dataKey="name" width={100} stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip content={<ChartTooltip valuePrefix="Complaints" />} />
                  <Bar dataKey="count" radius={[0, 6, 6, 0]} maxBarSize={28}>
                    {categoryData.map((entry, idx) => (
                      <Cell key={entry.name} fill={CHART_SERIES_COLORS[idx % CHART_SERIES_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </PageCard>

        {/* Chart 3: Severity Distribution */}
        <PageCard className="p-5">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-foreground">3. Severity Distribution</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Non-spam complaints by triage severity tier
            </p>
          </div>
          <div className="h-72 w-full">
            {counts.analyzed_sample === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                Not enough data.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={severityData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="name" stroke="hsl(var(--muted-foreground))" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis allowDecimals={false} stroke="hsl(var(--muted-foreground))" fontSize={12} tickLine={false} axisLine={false} />
                  <Tooltip content={<ChartTooltip valuePrefix="Complaints" />} />
                  <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={56}>
                    {severityData.map((entry) => (
                      <Cell key={entry.key} fill={severityColorHex(entry.key)} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </PageCard>
      </div>

      {/* Row 3: Status & Location Hotspots */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Chart 4: Complaint Status Distribution */}
        <PageCard className="p-5">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-foreground">
              4. Complaint Status Distribution
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Includes spam / invalid records matching current filter
            </p>
          </div>
          <div className="h-72 w-full">
            {statusData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                Not enough data.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="45%"
                    innerRadius={56}
                    outerRadius={86}
                    paddingAngle={2}
                    strokeWidth={0}
                  >
                    {statusData.map((entry) => (
                      <Cell key={entry.key} fill={statusColorHex(entry.key)} />
                    ))}
                  </Pie>
                  <Tooltip content={<ChartTooltip />} />
                  <Legend content={<ChartLegend />} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </PageCard>

        {/* Chart 5: Campus Location Hotspots */}
        <PageCard className="p-5">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-foreground">
              5. Campus Location Hotspots
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Top campus buildings and blocks by recorded complaint volume
            </p>
          </div>
          <div className="h-72 w-full">
            {hotspotData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                Not enough data.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={hotspotData} layout="vertical" margin={{ top: 4, right: 20, left: 24, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis type="category" dataKey="location" width={135} stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip content={<ChartTooltip valuePrefix="Complaints" />} />
                  <Bar dataKey="count" fill={CHART_PALETTE.burntOrange} radius={[0, 6, 6, 0]} maxBarSize={24} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </PageCard>
      </div>

      {/* Row 4: Ageing & Resolution Time */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Chart 6: Complaint Ageing */}
        <PageCard className="p-5">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-foreground">
              6. Complaint Ageing (Open Queue)
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Unresolved &amp; in-progress complaints grouped by time since submission
            </p>
          </div>
          <div className="h-72 w-full">
            {counts.unresolved + counts.in_progress === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                No open complaints in the selected dataset.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={ageingData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="bucket" stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis allowDecimals={false} stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip content={<ChartTooltip valuePrefix="Open" />} />
                  <Bar dataKey="count" fill={CHART_PALETTE.amber} radius={[6, 6, 0, 0]} maxBarSize={48} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </PageCard>

        {/* Chart 7: Resolution Time Analysis */}
        <PageCard className="p-5">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-foreground">
                7. Resolution Time Analysis
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Time-to-close distribution for resolved complaints with timestamps
              </p>
            </div>
            <div className="text-right text-[11px] text-muted-foreground tabular-nums">
              <div>
                Median:{" "}
                <strong className="text-foreground">
                  {formatDurationMinutes(metrics.median_resolution_time_minutes)}
                </strong>
              </div>
              <div>
                Average:{" "}
                <strong className="text-foreground">
                  {formatDurationMinutes(metrics.avg_resolution_time_minutes)}
                </strong>
              </div>
            </div>
          </div>
          <div className="h-72 w-full">
            {metrics.resolved_with_timestamps_count === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                Not enough resolved timestamp data yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={resolutionBucketData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="bucket" stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis allowDecimals={false} stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip content={<ChartTooltip valuePrefix="Resolved" />} />
                  <Bar dataKey="count" fill={CHART_PALETTE.sageGreen} radius={[6, 6, 0, 0]} maxBarSize={48} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </PageCard>
      </div>

      {/* Row 5: Gemini vs Heuristic & Institutional Safeguards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Chart 8: Gemini vs Heuristic Classification Distribution */}
        <PageCard className="p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-foreground">
                8. Gemini AI vs Heuristic Fallback
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Classification source breakdown across active complaints
              </p>
            </div>
            <div className="text-right text-[11px] text-muted-foreground tabular-nums">
              Gemini Avg Confidence:{" "}
              <strong className="text-foreground">
                {metrics.avg_gemini_confidence_pct !== null
                  ? `${metrics.avg_gemini_confidence_pct}% (${metrics.gemini_scored_count})`
                  : "Not enough data"}
              </strong>
            </div>
          </div>
          <div className="h-64 w-full">
            {sourceData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                Not enough data.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={sourceData}
                    dataKey="count"
                    nameKey="name"
                    cx="50%"
                    cy="45%"
                    innerRadius={52}
                    outerRadius={82}
                    paddingAngle={2}
                    strokeWidth={0}
                  >
                    {sourceData.map((entry, idx) => (
                      <Cell
                        key={entry.name}
                        fill={
                          entry.name === "Gemini AI"
                            ? CHART_PALETTE.burntOrange
                            : entry.name === "Heuristic Fallback"
                            ? CHART_PALETTE.mutedOlive
                            : CHART_SERIES_COLORS[idx % CHART_SERIES_COLORS.length]
                        }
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

        <PageCard className="p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-foreground">
                Data &amp; Review Safeguards
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Enforced institutional controls protecting privacy and accountability
              </p>
            </div>
            <StatusBadge
              label="Enforced"
              className="bg-success/12 text-[#3A5D46] dark:text-[#B4D8BF] border-success/25"
            />
          </div>
          <Accordion type="multiple" defaultValue={safeguards.map((s) => s.label)}>
            {safeguards.map((item) => (
              <AccordionItem key={item.label} value={item.label}>
                <AccordionTrigger className="text-sm">
                  <span className="flex items-center gap-2 text-left">
                    <CheckCircle2 className="h-4 w-4 text-success shrink-0" />
                    {item.label}
                  </span>
                </AccordionTrigger>
                <AccordionContent className="text-xs text-muted-foreground leading-relaxed">
                  {item.description}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
          <div className="pt-2 flex items-start gap-2 text-[11px] text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5" />
            <span>
              All figures on this page come directly from stored Firestore records. Heuristic fallback entries never contribute to AI confidence averages.
            </span>
          </div>
        </PageCard>
      </div>
    </div>
  );
}
