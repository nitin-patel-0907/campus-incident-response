import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Play, ShieldCheck, CheckCircle2, Lightbulb, Gauge } from "lucide-react";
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
import { useAuth } from "@/components/FirebaseProvider";
import { analyzeIncidentHeuristic } from "@/lib/incidentEngine";
import {
  fetchInsightsFromFirestore,
  submitIncidentToFirestore,
} from "@/lib/firestoreStore";
import {
  ChartTooltip,
  DashboardSkeleton,
  ErrorState,
  PageCard,
  StatusBadge,
} from "@/components/DashboardPrimitives";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

const SIMULATION_SCENARIOS: Record<
  string,
  { name: string; report: string; severity: string; location: string }
> = {
  theft: {
    name: "Personal Property Theft",
    report:
      "Simulated report: A student reported an unattended laptop bag stolen from the 3rd floor quiet study area in the Main Library.",
    severity: "medium",
    location: "Main Campus Library",
  },
  harassment: {
    name: "Interpersonal Harassment Report",
    report:
      "Simulated report: Repeated aggressive verbal harassment reported near Residence Hall A north entry.",
    severity: "high",
    location: "Residence Hall A",
  },
  medical: {
    name: "Medical Emergency",
    report:
      "Simulated report: An individual slipped on a wet staircase in the Science Building and requires immediate first responder assistance.",
    severity: "high",
    location: "Science & Engineering Complex",
  },
  vandalism: {
    name: "Facility Vandalism",
    report:
      "Simulated report: Graffiti and damaged door handles reported on the exterior of the Arts & Humanities pavilion.",
    severity: "medium",
    location: "Arts & Humanities Pavilion",
  },
  safety: {
    name: "Environmental Safety Hazard",
    report:
      "Simulated report: Minor liquid spill and chemical odor noticed near the second-floor chemistry prep lab.",
    severity: "medium",
    location: "Science & Engineering Complex",
  },
};

export default function InsightsPage() {
  const { user, isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [selectedScenario, setSelectedScenario] = useState("theft");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["insights-data", user?.uid, isAdmin],
    enabled: Boolean(user?.uid),
    queryFn: () => fetchInsightsFromFirestore({ uid: user!.uid, isAdmin }),
  });

  const runSimulationMutation = useMutation({
    mutationFn: async (scenarioKey: string) => {
      if (!user?.uid) throw new Error("Please sign in first.");
      const scenario = SIMULATION_SCENARIOS[scenarioKey] || SIMULATION_SCENARIOS.theft;
      const analyzed = analyzeIncidentHeuristic({
        report: scenario.report,
        executionMode: "simulate",
        incidentType: scenarioKey,
        severity: scenario.severity,
        location: scenario.location,
        anonymous: false,
        reporterName: "Simulation Runner",
        reporterRole: "staff",
      });
      await submitIncidentToFirestore({
        uid: user.uid,
        analyzed,
        reporterName: "Simulation Runner",
        reporterRole: "staff",
      });
      return analyzed.incidentId;
    },
    onSuccess: (incidentId) => {
      toast.success(`Simulation '${selectedScenario}' persisted as ${incidentId}.`);
      queryClient.invalidateQueries({ queryKey: ["insights-data"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-analytics"] });
      queryClient.invalidateQueries({ queryKey: ["incident-history"] });
      queryClient.invalidateQueries({ queryKey: ["review-queue"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Simulation failed.");
    },
  });

  if (isLoading) return <DashboardSkeleton cards={4} />;
  if (error || !data) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : "Could not load insights."}
        onRetry={() => refetch()}
      />
    );
  }

  const { overview, trends, policies, insights } = data;
  const dayOfWeekData = Object.entries(trends.day_of_week).map(([day, count]) => ({
    day,
    incidents: Number(count),
  }));

  const hotspotData = Object.entries(trends.location_hotspots)
    .map(([location, count]) => ({ location, count: Number(count) }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold">Evaluation Insights & Simulation</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Live metrics computed directly from bounded Cloud Firestore queries.
          </p>
        </div>

        <PageCard className="p-2 flex flex-wrap items-center gap-2">
          <div className="w-56">
            <Select value={selectedScenario} onValueChange={setSelectedScenario}>
              <SelectTrigger className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(SIMULATION_SCENARIOS).map(([key, val]) => (
                  <SelectItem key={key} value={key}>
                    {val.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            type="button"
            size="sm"
            disabled={runSimulationMutation.isPending}
            onClick={() => runSimulationMutation.mutate(selectedScenario)}
          >
            <Play className="h-3.5 w-3.5" />
            {runSimulationMutation.isPending ? "Running..." : "Run Simulation"}
          </Button>
        </PageCard>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <PageCard className="p-5">
          <div className="text-xs text-muted-foreground uppercase">Classification Accuracy</div>
          <div className="text-2xl font-bold font-sora mt-1">
            {insights.accuracy.overall_accuracy}%
          </div>
          <div className="text-xs text-muted-foreground mt-1">
            Severity prediction: {insights.accuracy.severity_prediction_accuracy}%
          </div>
        </PageCard>
        <PageCard className="p-5">
          <div className="text-xs text-muted-foreground uppercase">Automated Resolution</div>
          <div className="text-2xl font-bold font-sora mt-1">
            {insights.resolution.autonomous_resolution_rate}%
          </div>
          <div className="text-xs text-muted-foreground mt-1">
            Human review rate: {insights.resolution.human_intervention_rate}%
          </div>
        </PageCard>
        <PageCard className="p-5">
          <div className="text-xs text-muted-foreground uppercase">Avg Resolution Time</div>
          <div className="text-2xl font-bold font-sora mt-1">
            {insights.resolution.avg_resolution_time_minutes} min
          </div>
          <div className="text-xs text-muted-foreground mt-1">
            First response: {insights.resolution.first_response_latency_seconds}s
          </div>
        </PageCard>
        <PageCard className="p-5">
          <div className="text-xs text-muted-foreground uppercase">Spam Defense</div>
          <div className="text-2xl font-bold font-sora mt-1">
            {insights.spam_defense.total_spam_blocked}
          </div>
          <div className="text-xs text-muted-foreground mt-1">
            Gibberish flagged: {insights.spam_defense.gibberish_detected}
          </div>
        </PageCard>
      </div>

      <Tabs defaultValue="charts" className="space-y-4">
        <TabsList>
          <TabsTrigger value="charts">Performance & Activity</TabsTrigger>
          <TabsTrigger value="policies">Hotspots & Policies</TabsTrigger>
        </TabsList>

        <TabsContent value="charts" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <PageCard className="p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-semibold">Pipeline Evaluation Radar</h3>
                <p className="text-xs text-muted-foreground">
                  Overall Score: {overview.overall_score}%
                </p>
              </div>
              <Gauge className="h-5 w-5 text-primary" />
            </div>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={overview.performance_metrics}>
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
                {trends.period} • Anonymous rate: {trends.anonymous_reporting_rate}%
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
        </TabsContent>

        <TabsContent value="policies" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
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
                label={`${policies.compliance_rate}% Compliant`}
                className="bg-success/15 text-emerald-700 dark:text-emerald-400 border-success/30"
              />
            </div>
            <Accordion type="multiple" defaultValue={policies.items.map((i) => i.label)}>
              {policies.items.map((item) => (
                <AccordionItem key={item.label} value={item.label}>
                  <AccordionTrigger>
                    <span className="flex items-center gap-2">
                      {item.status ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                      ) : (
                        <ShieldCheck className="h-4 w-4 text-amber-500 shrink-0" />
                      )}
                      {item.label}
                    </span>
                  </AccordionTrigger>
                  <AccordionContent>{item.description}</AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </PageCard>
        </TabsContent>
      </Tabs>

      <PageCard className="p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Lightbulb className="h-5 w-5 text-amber-500" />
          <h3 className="text-base font-semibold">Lessons Learned & Recommendations</h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {overview.lessons_learned.map((lesson) => (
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
