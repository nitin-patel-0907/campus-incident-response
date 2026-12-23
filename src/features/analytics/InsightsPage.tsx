import { useQuery } from "@tanstack/react-query";
import { Navigate } from "react-router-dom";
import { CheckCircle2, ShieldCheck } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAuth } from "@/features/auth/FirebaseProvider";
import { fetchInsightsFromFirestore } from "@/lib/firebase/analyticsRepository";
import {
  ChartTooltip,
  DashboardSkeleton,
  ErrorState,
  PageCard,
  StatusBadge,
} from "@/components/shared/DashboardPrimitives";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  CHART_PALETTE,
  formatDurationMinutes,
  formatLabel,
  formatUserFriendlyError,
} from "@/lib/utils/cn";

export default function InsightsPage() {
  const { user, authReady, isAdmin } = useAuth();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["insights-data", user?.uid, isAdmin],
    enabled: Boolean(authReady && isAdmin && user?.uid),
    queryFn: () => fetchInsightsFromFirestore({ uid: user!.uid, isAdmin }),
  });

  if (!authReady) return <DashboardSkeleton cards={4} />;
  if (!isAdmin) return <Navigate to="/" replace />;
  if (isLoading) return <DashboardSkeleton cards={4} />;
  if (error || !data) {
    return (
      <ErrorState
        message={formatUserFriendlyError(error, "Could not load analytics.")}
        onRetry={() => refetch()}
      />
    );
  }

  const { counts, metrics, trends, safeguards } = data;

  const dayOfWeekData = Object.entries(trends.day_of_week).map(([day, count]) => ({
    day,
    incidents: Number(count),
  }));

  const hotspotData = Object.entries(trends.location_hotspots)
    .map(([location, count]) => ({ location, count: Number(count) }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const categoryData = Object.entries(trends.types)
    .map(([type, count]) => ({ type: formatLabel(type), count: Number(count) }))
    .sort((a, b) => b.count - a.count);

  const resolutionRateLabel =
    metrics.resolution_rate_pct !== null ? `${metrics.resolution_rate_pct}%` : "Not enough data";
  const humanReviewRateLabel =
    metrics.human_review_rate_pct !== null
      ? `${metrics.human_review_rate_pct}%`
      : "Not enough data";
  const anonymousRateLabel =
    metrics.anonymous_reporting_rate_pct !== null
      ? `${metrics.anonymous_reporting_rate_pct}%`
      : "Not enough data";
  const avgResolutionLabel = formatDurationMinutes(metrics.avg_resolution_time_minutes);
  const avgGeminiConfidenceLabel =
    metrics.avg_gemini_confidence_pct !== null
      ? `${metrics.avg_gemini_confidence_pct}%`
      : "Not enough data";

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-2xl sm:text-[26px] font-bold tracking-tight text-foreground">
          Insights &amp; Analytics
        </h2>
        <p className="text-sm text-muted-foreground">
          Factual counts and patterns calculated strictly from stored campus records.{" "}
          <span className="text-foreground/80">({trends.period})</span>
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <PageCard className="p-5">
          <div className="text-xs font-medium text-muted-foreground">Total Stored Records</div>
          <div className="text-[28px] font-bold tabular-nums text-foreground mt-1">
            {counts.total_stored}
          </div>
          <div className="text-xs text-muted-foreground mt-1 tabular-nums">
            {counts.unresolved} unresolved · {counts.resolved} resolved · {counts.spam_moderated} spam
          </div>
        </PageCard>

        <PageCard className="p-5">
          <div className="text-xs font-medium text-muted-foreground">Resolution Rate</div>
          <div
            className={
              metrics.resolution_rate_pct !== null
                ? "text-[28px] font-bold tabular-nums text-foreground mt-1"
                : "text-lg font-bold text-muted-foreground mt-2"
            }
          >
            {resolutionRateLabel}
          </div>
          <div className="text-xs text-muted-foreground mt-1 tabular-nums">
            {counts.resolved} of {counts.analyzed_sample} non-spam reports closed
          </div>
        </PageCard>

        <PageCard className="p-5">
          <div className="text-xs font-medium text-muted-foreground">Avg Resolution Time</div>
          <div
            className={
              metrics.avg_resolution_time_minutes !== null
                ? "text-[28px] font-bold tabular-nums text-foreground mt-1"
                : "text-lg font-bold text-muted-foreground mt-2"
            }
          >
            {avgResolutionLabel}
          </div>
          <div className="text-xs text-muted-foreground mt-1 tabular-nums">
            {metrics.resolved_with_timestamps_count > 0
              ? `From ${metrics.resolved_with_timestamps_count} resolved timestamp${
                  metrics.resolved_with_timestamps_count === 1 ? "" : "s"
                }`
              : "No resolved timestamps yet"}
          </div>
        </PageCard>

        <PageCard className="p-5">
          <div className="text-xs font-medium text-muted-foreground">Routed to Human Review</div>
          <div
            className={
              metrics.human_review_rate_pct !== null
                ? "text-[28px] font-bold tabular-nums text-foreground mt-1"
                : "text-lg font-bold text-muted-foreground mt-2"
            }
          >
            {humanReviewRateLabel}
          </div>
          <div className="text-xs text-muted-foreground mt-1 tabular-nums">
            {counts.human_review_routed} report{counts.human_review_routed === 1 ? "" : "s"} flagged
            for review
          </div>
        </PageCard>
      </div>

      <Tabs defaultValue="patterns" className="space-y-4">
        <TabsList>
          <TabsTrigger value="patterns">Patterns &amp; Sources</TabsTrigger>
          <TabsTrigger value="locations">Locations &amp; Safeguards</TabsTrigger>
        </TabsList>

        <TabsContent value="patterns" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <PageCard className="p-5">
            <div className="mb-4">
              <h3 className="text-base font-semibold text-foreground">Incidents by Day of Week</h3>
              <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
                Non-spam stored reports grouped by local day
              </p>
            </div>
            <div className="h-72 w-full">
              {counts.analyzed_sample === 0 ? (
                <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                  Not enough data yet.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dayOfWeekData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis
                      dataKey="day"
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
                    <Bar
                      dataKey="incidents"
                      fill={CHART_PALETTE.mutedOlive}
                      radius={[6, 6, 0, 0]}
                      maxBarSize={44}
                    />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </PageCard>

          <PageCard className="p-5 space-y-5">
            <div>
              <h3 className="text-base font-semibold text-foreground">
                Classification &amp; Privacy Breakdown
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                How stored non-spam reports were processed and submitted
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3.5 rounded-lg border border-border bg-muted/30">
                <div className="text-[11px] font-medium text-muted-foreground">
                  Automated AI Review
                </div>
                <div className="text-xl font-bold tabular-nums text-foreground mt-0.5">
                  {counts.gemini_classified}
                </div>
              </div>
              <div className="p-3.5 rounded-lg border border-border bg-muted/30">
                <div className="text-[11px] font-medium text-muted-foreground">
                  Basic Safety Check
                </div>
                <div className="text-xl font-bold tabular-nums text-foreground mt-0.5">
                  {counts.heuristic_classified}
                </div>
              </div>
              <div className="p-3.5 rounded-lg border border-border bg-muted/30">
                <div className="text-[11px] font-medium text-muted-foreground">
                  Avg AI Confidence
                </div>
                <div className="text-base font-bold tabular-nums text-foreground mt-1">
                  {avgGeminiConfidenceLabel}
                </div>
                {metrics.gemini_scored_count > 0 && (
                  <div className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                    Across {metrics.gemini_scored_count} AI-reviewed report
                    {metrics.gemini_scored_count === 1 ? "" : "s"}
                  </div>
                )}
              </div>
              <div className="p-3.5 rounded-lg border border-border bg-muted/30">
                <div className="text-[11px] font-medium text-muted-foreground">
                  Anonymous Reports
                </div>
                <div className="text-base font-bold tabular-nums text-foreground mt-1">
                  {anonymousRateLabel}
                </div>
                <div className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                  {counts.anonymous_count} of {counts.analyzed_sample} reports
                </div>
              </div>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-border">
              <div className="text-xs font-semibold text-foreground">Category Counts</div>
              {categoryData.length === 0 ? (
                <p className="text-xs text-muted-foreground">Not enough data yet.</p>
              ) : (
                categoryData.map((cat) => {
                  const max = categoryData[0]?.count || 1;
                  return (
                    <div key={cat.type}>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-medium text-foreground">{cat.type}</span>
                        <span className="font-semibold tabular-nums text-foreground">{cat.count}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                        <div
                          className="h-full bg-primary rounded-full transition-all duration-300"
                          style={{ width: `${Math.round((cat.count / max) * 100)}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </PageCard>
        </TabsContent>

        <TabsContent value="locations" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <PageCard className="p-5 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-foreground">Campus Location Hotspots</h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Areas with the highest number of recorded non-spam reports
              </p>
            </div>
            <div className="space-y-4">
              {hotspotData.map((spot) => {
                const max = hotspotData[0]?.count || 1;
                return (
                  <div key={spot.location}>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="font-medium text-foreground truncate pr-2">
                        {spot.location}
                      </span>
                      <span className="font-semibold tabular-nums text-foreground">
                        {spot.count}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full bg-primary rounded-full transition-all duration-300"
                        style={{ width: `${Math.round((spot.count / max) * 100)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
              {hotspotData.length === 0 && (
                <p className="text-sm text-muted-foreground">Not enough data yet.</p>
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
                  Enforced rules protecting privacy and review integrity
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
                This page intentionally omits simulated scores, grades, or external regulatory
                compliance claims. All figures above come directly from stored records.
              </span>
            </div>
          </PageCard>
        </TabsContent>
      </Tabs>
    </div>
  );
}
