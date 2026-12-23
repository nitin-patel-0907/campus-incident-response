import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Search,
  CheckCircle2,
  ShieldAlert,
  Eye,
  Lock,
  Clock,
  FileText,
  MapPin,
  FilePlus2,
  Activity,
  KeyRound,
  Loader2,
  UserX,
  AlertCircle,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "@/components/FirebaseProvider";
import {
  FirestoreIncidentRecord,
  fetchIncidentReporterPrivate,
  fetchIncidents,
  markIncidentSpamInFirestore,
  resolveIncidentInFirestore,
} from "@/lib/firestoreStore";
import { BLUEPRINT_LIMITS } from "@/lib/incidentEngine";
import {
  ErrorState,
  PageCard,
  StatusBadge,
  TableSkeleton,
} from "@/components/DashboardPrimitives";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  formatDateTime,
  formatLabel,
  formatShortDate,
  severityBadgeClass,
  statusBadgeClass,
} from "@/lib/utils";

const SEVERITY_ORDER: Record<string, number> = {
  critical: 4,
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

interface TrackedReportStatus {
  incidentId: string;
  incidentType: string;
  severity: string;
  status: string;
  location: string;
  createdAt: string;
  updatedAt?: string;
}

export default function IncidentHistoryPage() {
  const { user, isAdmin, sessionError, retryingSession, retryAnonymousSession, endGuestSession } =
    useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("all");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "severity" | "confidence">("newest");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<FirestoreIncidentRecord | null>(null);
  const [privateReporter, setPrivateReporter] = useState<Record<string, unknown> | null>(null);
  const [resolutionFeedback, setResolutionFeedback] = useState("");

  // Cross-device tracking recovery state
  const [trackOpen, setTrackOpen] = useState(false);
  const [trackRef, setTrackRef] = useState("");
  const [trackCode, setTrackCode] = useState("");
  const [trackLoading, setTrackLoading] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [trackedResult, setTrackedResult] = useState<TrackedReportStatus | null>(null);
  const [endingSession, setEndingSession] = useState(false);

  // Strictly scoped to user.uid when not admin; admins load all campus incidents under Firestore rules.
  const { data = [], isLoading, error, refetch } = useQuery({
    queryKey: ["incident-history", user?.uid, isAdmin, statusFilter, severityFilter],
    enabled: Boolean(user?.uid),
    queryFn: () =>
      fetchIncidents({
        uid: user!.uid,
        isAdmin,
        statusFilter,
        severityFilter,
        limitCount: 100,
      }),
  });

  // Unfiltered summary query for compact counts
  const { data: allForSummary = data } = useQuery({
    queryKey: ["incident-history-summary", user?.uid, isAdmin],
    enabled: Boolean(user?.uid),
    queryFn: () =>
      fetchIncidents({
        uid: user!.uid,
        isAdmin,
        statusFilter: "all",
        severityFilter: "all",
        limitCount: 100,
      }),
    staleTime: 15000,
  });

  const openInspect = async (inc: FirestoreIncidentRecord) => {
    setSelected(inc);
    setResolutionFeedback("");
    setPrivateReporter(null);
    if (!inc.anonymous) {
      const pii = await fetchIncidentReporterPrivate(inc.id).catch(() => null);
      setPrivateReporter(pii);
    }
  };

  // Auto-open the submitted report when redirected via /history?open=<incidentId>
  useEffect(() => {
    const openId = searchParams.get("open");
    if (!openId || data.length === 0) return;
    const match = data.find((inc) => inc.id === openId);
    if (match) {
      void openInspect(match);
      const next = new URLSearchParams(searchParams);
      next.delete("open");
      setSearchParams(next, { replace: true });
    }
  }, [data, searchParams, setSearchParams]);

  const handleTrackLookup = async (e: FormEvent) => {
    e.preventDefault();
    setTrackLoading(true);
    setTrackError(null);
    setTrackedResult(null);
    try {
      const res = await fetch("/api/v1/tracking/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          incidentId: trackRef.trim(),
          trackingCode: trackCode.trim(),
        }),
      });
      const payload = (await res.json()) as {
        error?: string;
        report?: TrackedReportStatus;
      };
      if (!res.ok) {
        setTrackError(payload.error || "Unable to verify tracking credentials.");
        return;
      }
      if (payload.report) {
        setTrackedResult(payload.report);
      } else {
        setTrackError("No matching report status returned.");
      }
    } catch {
      setTrackError("Could not reach the tracking verification endpoint. Please try again.");
    } finally {
      setTrackLoading(false);
    }
  };

  const handleResetGuestSession = async () => {
    setEndingSession(true);
    try {
      await endGuestSession();
      queryClient.clear();
      setSelected(null);
      setPrivateReporter(null);
      toast.success("Guest session ended. Previous reports were cleared from this browser session.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not end guest session.");
    } finally {
      setEndingSession(false);
    }
  };

  const resolveMutation = useMutation({
    mutationFn: ({ id, feedback }: { id: string; feedback: string }) =>
      resolveIncidentInFirestore({
        incidentId: id,
        uid: user!.uid,
        resolvedBy: user!.displayName || user!.email || "Campus Safety Admin",
        feedback,
      }),
    onSuccess: () => {
      toast.success("Incident resolved and logged.");
      setSelected(null);
      setResolutionFeedback("");
      queryClient.invalidateQueries({ queryKey: ["incident-history"] });
      queryClient.invalidateQueries({ queryKey: ["incident-history-summary"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-analytics"] });
      queryClient.invalidateQueries({ queryKey: ["review-queue"] });
      queryClient.invalidateQueries({ queryKey: ["insights-data"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to resolve incident.");
    },
  });

  const spamMutation = useMutation({
    mutationFn: (id: string) =>
      markIncidentSpamInFirestore({
        incidentId: id,
        uid: user!.uid,
        reason: "Manual admin review",
      }),
    onSuccess: () => {
      toast.success("Incident flagged as spam.");
      setSelected(null);
      queryClient.invalidateQueries({ queryKey: ["incident-history"] });
      queryClient.invalidateQueries({ queryKey: ["incident-history-summary"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-analytics"] });
      queryClient.invalidateQueries({ queryKey: ["insights-data"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to mark as spam.");
    },
  });

  if (user?.uid && isLoading) return <TableSkeleton rows={6} />;
  if (error) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : "Unable to load incident history."}
        onRetry={() => refetch()}
      />
    );
  }

  const term = search.trim().toLowerCase();
  const filtered = data
    .filter((inc) => {
      if (categoryFilter !== "all" && inc.incidentType !== categoryFilter) return false;
      if (!term) return true;
      return (
        inc.id.toLowerCase().includes(term) ||
        inc.description.toLowerCase().includes(term) ||
        inc.location.toLowerCase().includes(term) ||
        inc.incidentType.toLowerCase().includes(term)
      );
    })
    .sort((a, b) => {
      if (sortBy === "oldest") {
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      }
      if (sortBy === "severity") {
        const diff =
          (SEVERITY_ORDER[b.severity.toLowerCase()] || 0) -
          (SEVERITY_ORDER[a.severity.toLowerCase()] || 0);
        if (diff !== 0) return diff;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      if (sortBy === "confidence") {
        return (a.confidenceScore || 0) - (b.confidenceScore || 0);
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

  const summarySource = allForSummary.filter((inc) => inc.status !== "spam");
  const totalCount = summarySource.length;
  const activeCount = summarySource.filter((inc) => inc.status === "unresolved").length;
  const inProgressCount = summarySource.filter((inc) => inc.status === "in_progress").length;
  const resolvedCount = summarySource.filter((inc) => inc.status === "resolved").length;

  const buildTimeline = (inc: FirestoreIncidentRecord) => [
    {
      label: "Report Submitted",
      detail: formatDateTime(inc.createdAt),
      done: true,
    },
    {
      label: inc.humanReviewRequired ? "Human Review Queue" : "Automated Triage",
      detail: inc.humanReviewRequired
        ? inc.reviewExplanation || "Escalated for administrative verification"
        : inc.source === "gemini"
        ? "Classified via Gemini AI"
        : "Classified via heuristic rules",
      done: true,
    },
    {
      label:
        inc.status === "resolved"
          ? "Resolved"
          : inc.status === "spam"
          ? "Flagged as Spam"
          : inc.status === "in_progress"
          ? "In Progress"
          : "Awaiting Resolution",
      detail:
        inc.status === "resolved"
          ? `${inc.resolvedBy || "Safety Team"}${inc.resolvedAt ? ` · ${formatDateTime(inc.resolvedAt)}` : ""}`
          : inc.status === "spam"
          ? inc.spamReason || "Moderated during review"
          : "Active in campus safety tracking",
      done: inc.status === "resolved" || inc.status === "spam",
    },
  ];

  const hasFilters =
    statusFilter !== "all" ||
    severityFilter !== "all" ||
    categoryFilter !== "all" ||
    search.trim().length > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-2xl sm:text-[26px] font-bold tracking-tight text-foreground">
            {isAdmin ? "Incident History & Tracking" : "My Submitted Reports"}
          </h2>
          <p className="text-sm text-muted-foreground">
            {isAdmin
              ? "Administrator view: search, filter, inspect, and resolve all campus safety records."
              : "Reports submitted from your current browser session. Only you and the safety administrator can view them."}
          </p>
        </div>
        {!isAdmin && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setTrackError(null);
                setTrackedResult(null);
                setTrackOpen(true);
              }}
            >
              <KeyRound className="h-4 w-4 text-primary" />
              Track a Report
            </Button>
            {user?.isAnonymous && (
              <Button
                type="button"
                variant="subtle"
                size="sm"
                disabled={endingSession}
                onClick={() => void handleResetGuestSession()}
              >
                <UserX className="h-4 w-4" />
                {endingSession ? "Clearing..." : "End Guest Session"}
              </Button>
            )}
            <Button asChild size="sm">
              <Link to="/report">
                <FilePlus2 className="h-4 w-4" />
                New Report
              </Link>
            </Button>
          </div>
        )}
      </div>

      {!user?.uid && sessionError && (
        <PageCard className="p-5 border-warning/35 bg-warning/8 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs sm:text-sm text-foreground">
            <AlertCircle className="h-4 w-4 text-[#8C5B12] dark:text-[#F2C882] shrink-0 mt-0.5" />
            <span>{sessionError}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={retryingSession}
            onClick={() => void retryAnonymousSession()}
            className="shrink-0"
          >
            {retryingSession ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {retryingSession ? "Retrying..." : "Retry Session"}
          </Button>
        </PageCard>
      )}

      {/* Compact Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <PageCard className="p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-muted-foreground">Total</div>
            <div className="text-2xl font-bold tabular-nums text-foreground mt-0.5">
              {totalCount}
            </div>
          </div>
          <div className="p-2 rounded-lg bg-beige border border-border text-foreground shrink-0">
            <Activity className="h-4 w-4" />
          </div>
        </PageCard>
        <PageCard className="p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-muted-foreground">Active</div>
            <div className="text-2xl font-bold tabular-nums text-foreground mt-0.5">
              {activeCount}
            </div>
          </div>
          <div className="p-2 rounded-lg bg-[#B87A1E]/12 border border-[#B87A1E]/25 text-[#8C5B12] dark:text-[#F2C882] shrink-0">
            <Clock className="h-4 w-4" />
          </div>
        </PageCard>
        <PageCard className="p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-muted-foreground">In Progress</div>
            <div className="text-2xl font-bold tabular-nums text-foreground mt-0.5">
              {inProgressCount}
            </div>
          </div>
          <div className="p-2 rounded-lg bg-primary/12 border border-primary/25 text-primary shrink-0">
            <Eye className="h-4 w-4" />
          </div>
        </PageCard>
        <PageCard className="p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-muted-foreground">Resolved</div>
            <div className="text-2xl font-bold tabular-nums text-foreground mt-0.5">
              {resolvedCount}
            </div>
          </div>
          <div className="p-2 rounded-lg bg-[#4F7A5D]/12 border border-[#4F7A5D]/25 text-[#3A5D46] dark:text-[#B4D8BF] shrink-0">
            <CheckCircle2 className="h-4 w-4" />
          </div>
        </PageCard>
      </div>

      {/* Filters & Search Toolbar */}
      <PageCard className="p-4 space-y-3">
        <div className="relative">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by reference ID, location, category, or description..."
            className="pl-9"
            aria-label="Search incidents"
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger aria-label="Filter by status">
              <SelectValue placeholder="All Statuses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="unresolved">Unresolved</SelectItem>
              <SelectItem value="in_progress">In Progress</SelectItem>
              <SelectItem value="resolved">Resolved</SelectItem>
              {isAdmin && <SelectItem value="spam">Spam</SelectItem>}
            </SelectContent>
          </Select>

          <Select value={severityFilter} onValueChange={setSeverityFilter}>
            <SelectTrigger aria-label="Filter by severity">
              <SelectValue placeholder="All Severities" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Severities</SelectItem>
              <SelectItem value="critical">Critical</SelectItem>
              <SelectItem value="high">High</SelectItem>
              <SelectItem value="medium">Medium</SelectItem>
              <SelectItem value="low">Low</SelectItem>
            </SelectContent>
          </Select>

          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger aria-label="Filter by category">
              <SelectValue placeholder="All Categories" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              <SelectItem value="theft">Theft</SelectItem>
              <SelectItem value="harassment">Harassment</SelectItem>
              <SelectItem value="medical">Medical</SelectItem>
              <SelectItem value="vandalism">Vandalism</SelectItem>
              <SelectItem value="safety">Safety Hazard</SelectItem>
              <SelectItem value="maintenance">Maintenance</SelectItem>
              <SelectItem value="other">Other</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={sortBy}
            onValueChange={(v) =>
              setSortBy(v as "newest" | "oldest" | "severity" | "confidence")
            }
          >
            <SelectTrigger aria-label="Sort incidents">
              <SelectValue placeholder="Sort by" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="newest">Sort: Newest First</SelectItem>
              <SelectItem value="oldest">Sort: Oldest First</SelectItem>
              <SelectItem value="severity">Sort: Highest Severity</SelectItem>
              {isAdmin && <SelectItem value="confidence">Sort: Lowest Confidence</SelectItem>}
            </SelectContent>
          </Select>
        </div>
      </PageCard>

      <PageCard className="overflow-hidden">
        <div className="px-5 py-3.5 border-b border-border flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            Showing{" "}
            <span className="font-semibold text-foreground tabular-nums">{filtered.length}</span>{" "}
            of <span className="tabular-nums">{data.length}</span>{" "}
            {isAdmin ? "campus records" : "submitted reports"}
          </span>
          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setStatusFilter("all");
                setSeverityFilter("all");
                setCategoryFilter("all");
              }}
              className="text-xs font-medium text-primary hover:underline"
            >
              Clear filters
            </button>
          )}
        </div>

        {/* Streamlined Desktop Table (technical AI confidence moved into detail dialog) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                <th className="py-3.5 px-4">Reference ID</th>
                <th className="py-3.5 px-4">Incident</th>
                <th className="py-3.5 px-4">Location</th>
                <th className="py-3.5 px-4">Severity</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4 text-right">Submitted</th>
                <th className="py-3.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((inc) => (
                <tr
                  key={inc.id}
                  onClick={() => void openInspect(inc)}
                  className="hover:bg-muted/35 transition-colors cursor-pointer"
                >
                  <td className="py-4 px-4 font-mono text-xs text-muted-foreground whitespace-nowrap">
                    {inc.id}
                  </td>
                  <td className="py-4 px-4 max-w-xs">
                    <div className="font-semibold text-foreground">
                      {formatLabel(inc.incidentType)}
                    </div>
                    <div className="text-xs text-muted-foreground truncate mt-0.5">
                      {inc.description}
                    </div>
                  </td>
                  <td className="py-4 px-4 text-muted-foreground whitespace-nowrap">
                    {inc.location}
                  </td>
                  <td className="py-4 px-4">
                    <StatusBadge
                      label={formatLabel(inc.severity)}
                      className={severityBadgeClass(inc.severity)}
                    />
                  </td>
                  <td className="py-4 px-4">
                    <StatusBadge
                      label={formatLabel(inc.status)}
                      className={statusBadgeClass(inc.status)}
                    />
                  </td>
                  <td className="py-4 px-4 text-right text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                    {formatShortDate(inc.createdAt)}
                  </td>
                  <td className="py-4 px-4 text-right">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        void openInspect(inc);
                      }}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Details
                    </Button>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-14 text-center">
                    <FileText className="h-8 w-8 mx-auto text-muted-foreground/50 mb-2.5" />
                    <p className="text-sm font-semibold text-foreground">
                      {hasFilters ? "No matching reports" : "No submitted reports yet"}
                    </p>
                    <p className="text-xs text-muted-foreground mt-1 mb-4">
                      {hasFilters
                        ? "Try adjusting your search query or filters."
                        : "Submit a campus safety report to track its status here."}
                    </p>
                    {!hasFilters && (
                      <Button asChild size="sm">
                        <Link to="/report">
                          <FilePlus2 className="h-3.5 w-3.5" />
                          Report Incident
                        </Link>
                      </Button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-border">
          {filtered.map((inc) => (
            <button
              key={inc.id}
              type="button"
              onClick={() => void openInspect(inc)}
              className="w-full text-left p-4 space-y-2.5 hover:bg-muted/35 transition-colors"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-foreground">
                    {formatLabel(inc.incidentType)}
                  </div>
                  <div className="font-mono text-[11px] text-muted-foreground">{inc.id}</div>
                </div>
                <StatusBadge
                  label={formatLabel(inc.severity)}
                  className={severityBadgeClass(inc.severity)}
                />
              </div>
              <p className="text-xs text-muted-foreground line-clamp-2">{inc.description}</p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <MapPin className="h-3 w-3 shrink-0" />
                  <span className="truncate max-w-[160px]">{inc.location}</span>
                  <span>·</span>
                  <span className="tabular-nums">{formatShortDate(inc.createdAt)}</span>
                </div>
                <StatusBadge
                  label={formatLabel(inc.status)}
                  className={statusBadgeClass(inc.status)}
                />
              </div>
            </button>
          ))}
          {filtered.length === 0 && (
            <div className="p-10 text-center space-y-3">
              <p className="text-xs text-muted-foreground">
                {hasFilters ? "No matching reports found." : "No submitted reports yet."}
              </p>
              {!hasFilters && (
                <Button asChild size="sm">
                  <Link to="/report">
                    <FilePlus2 className="h-3.5 w-3.5" />
                    Report Incident
                  </Link>
                </Button>
              )}
            </div>
          )}
        </div>
      </PageCard>

      {/* Incident Detail Dialog with Status Timeline */}
      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="max-w-2xl">
          {selected && (
            <>
              <DialogHeader>
                <DialogDescription className="font-mono">{selected.id}</DialogDescription>
                <DialogTitle className="text-lg">
                  {formatLabel(selected.incidentType)} — {selected.location}
                </DialogTitle>
              </DialogHeader>

              <div className="p-6 overflow-y-auto space-y-5 text-sm">
                <div className="flex flex-wrap gap-2">
                  <StatusBadge
                    label={formatLabel(selected.severity)}
                    className={severityBadgeClass(selected.severity)}
                  />
                  <StatusBadge
                    label={formatLabel(selected.status)}
                    className={statusBadgeClass(selected.status)}
                  />
                  <StatusBadge
                    label={selected.anonymous ? "Anonymous" : "Identified"}
                    className="bg-muted text-foreground border-border"
                  />
                </div>

                <div>
                  <div className="text-xs font-semibold text-muted-foreground mb-1.5">
                    Report Description
                  </div>
                  <p className="p-3.5 rounded-lg bg-muted/40 border border-border leading-relaxed whitespace-pre-wrap">
                    {selected.description}
                  </p>
                </div>

                {/* Status Progression Timeline */}
                <div>
                  <div className="text-xs font-semibold text-muted-foreground mb-2">
                    Status Timeline
                  </div>
                  <div className="space-y-3 pl-1">
                    {buildTimeline(selected).map((step, idx, arr) => (
                      <div key={step.label} className="flex items-start gap-3">
                        <div className="flex flex-col items-center">
                          {step.done ? (
                            <CheckCircle2 className="h-4 w-4 text-success shrink-0 mt-0.5" />
                          ) : (
                            <Clock className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
                          )}
                          {idx < arr.length - 1 && (
                            <div className="w-px h-5 bg-border mt-1" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-foreground">{step.label}</div>
                          <div className="text-[11px] text-muted-foreground">{step.detail}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {selected.immediateActions.length > 0 && (
                  <div>
                    <div className="text-xs font-semibold text-muted-foreground mb-1.5">
                      Recommended Response Actions
                    </div>
                    <ul className="divide-y divide-border rounded-lg border border-border bg-muted/30 px-3.5">
                      {selected.immediateActions.map((act, i) => (
                        <li key={i} className="py-2 text-xs text-foreground/90">
                          {act}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {privateReporter && (
                  <div className="p-3.5 rounded-lg bg-beige/45 border border-border space-y-1 text-xs">
                    <div className="flex items-center gap-1.5 font-semibold text-foreground">
                      <Lock className="h-3.5 w-3.5 text-primary" />
                      Protected Reporter Details
                    </div>
                    <p>
                      <strong>Name:</strong> {String(privateReporter.reporterName || "")} ·{" "}
                      <strong>Role:</strong> {formatLabel(String(privateReporter.reporterRole || ""))}
                    </p>
                    {Boolean(privateReporter.universityId) && (
                      <p>
                        <strong>University ID:</strong> {String(privateReporter.universityId)}
                      </p>
                    )}
                    {Boolean(privateReporter.contact) && (
                      <p>
                        <strong>Contact:</strong> {String(privateReporter.contact)}
                      </p>
                    )}
                  </div>
                )}

                {selected.resolutionFeedback && (
                  <div className="p-3.5 rounded-lg bg-success/10 border border-success/25 text-xs">
                    <div className="font-semibold text-[#3A5D46] dark:text-[#B4D8BF] mb-1">
                      Resolution Record
                    </div>
                    <p>
                      Resolved by <strong>{selected.resolvedBy || "Safety Team"}</strong>{" "}
                      {selected.resolvedAt ? `on ${formatDateTime(selected.resolvedAt)}` : ""}
                    </p>
                    <p className="mt-1">{selected.resolutionFeedback}</p>
                  </div>
                )}

                {/* Technical triage metadata tucked cleanly inside detail view */}
                <div className="pt-3 border-t border-border flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground tabular-nums">
                  <span>
                    Classification:{" "}
                    {selected.source === "gemini" ? "Gemini AI" : "Heuristic fallback"}
                  </span>
                  <span>Confidence: {Math.round(selected.confidenceScore)}%</span>
                </div>

                {isAdmin && selected.status !== "resolved" && selected.status !== "spam" && (
                  <div className="pt-4 border-t border-border space-y-3">
                    <Label htmlFor="resolution-feedback" className="text-xs font-semibold text-foreground">
                      Administrative Resolution Notes
                    </Label>
                    <Textarea
                      id="resolution-feedback"
                      rows={3}
                      maxLength={BLUEPRINT_LIMITS.resolutionFeedbackMax}
                      value={resolutionFeedback}
                      onChange={(e) => setResolutionFeedback(e.target.value)}
                      placeholder="Enter verification notes or closure actions..."
                    />
                    <div className="flex flex-wrap gap-2 justify-end">
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={spamMutation.isPending}
                        onClick={() => spamMutation.mutate(selected.id)}
                      >
                        <ShieldAlert className="h-4 w-4" />
                        Mark as Spam
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={resolveMutation.isPending}
                        onClick={() =>
                          resolveMutation.mutate({
                            id: selected.id,
                            feedback:
                              resolutionFeedback.trim() ||
                              "Incident resolved after administrative verification.",
                          })
                        }
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        {resolveMutation.isPending ? "Saving..." : "Resolve Incident"}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Cross-Device Tracking Recovery Dialog */}
      <Dialog open={trackOpen} onOpenChange={(open) => !open && setTrackOpen(false)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <div className="h-10 w-10 rounded-xl bg-beige border border-border flex items-center justify-center text-primary mb-2">
              <KeyRound className="h-5 w-5" />
            </div>
            <DialogTitle className="text-xl">Track a Report</DialogTitle>
            <DialogDescription>
              Enter both your public incident reference number and your private tracking code. Personal reporter details are never returned here.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={(e) => void handleTrackLookup(e)} className="p-6 pt-2 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="track-ref" className="text-xs font-medium text-foreground">
                Incident Reference Number
              </Label>
              <Input
                id="track-ref"
                required
                value={trackRef}
                onChange={(e) => setTrackRef(e.target.value)}
                placeholder="e.g., INC-1735000000000-ABCD"
                className="font-mono text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="track-code" className="text-xs font-medium text-foreground">
                Private Tracking Code
              </Label>
              <Input
                id="track-code"
                required
                value={trackCode}
                onChange={(e) => setTrackCode(e.target.value)}
                placeholder="TRK-XXXX-XXXX-XXXX-XXXX"
                className="font-mono text-xs"
              />
            </div>

            {trackError && (
              <div
                role="alert"
                className="p-3.5 rounded-lg border border-warning/35 bg-warning/10 text-xs text-foreground leading-relaxed flex items-start gap-2"
              >
                <AlertCircle className="h-4 w-4 text-[#8C5B12] dark:text-[#F2C882] shrink-0 mt-0.5" />
                <span>{trackError}</span>
              </div>
            )}

            {trackedResult && (
              <div className="p-4 rounded-xl border border-border bg-muted/40 space-y-2 text-xs">
                <div className="font-mono font-semibold text-foreground">
                  {trackedResult.incidentId}
                </div>
                <div className="flex flex-wrap gap-2">
                  <StatusBadge
                    label={formatLabel(trackedResult.severity)}
                    className={severityBadgeClass(trackedResult.severity)}
                  />
                  <StatusBadge
                    label={formatLabel(trackedResult.status)}
                    className={statusBadgeClass(trackedResult.status)}
                  />
                </div>
                <div className="text-muted-foreground">
                  {formatLabel(trackedResult.incidentType)} · {trackedResult.location}
                </div>
                <div className="text-muted-foreground tabular-nums">
                  Submitted: {formatDateTime(trackedResult.createdAt)}
                </div>
              </div>
            )}

            <Button type="submit" disabled={trackLoading} className="w-full">
              {trackLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Search className="h-4 w-4" />
              )}
              {trackLoading ? "Verifying..." : "Verify & Track Status"}
            </Button>

            <p className="text-[11px] text-muted-foreground text-center leading-relaxed">
              Verified strictly on a trusted backend using salted SHA-256 hashes — reference numbers alone cannot read a report.
            </p>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
