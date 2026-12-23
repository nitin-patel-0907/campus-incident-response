import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Clock,
  Eye,
  FileImage,
  FilePlus2,
  FileText,
  Loader2,
  Lock,
  MapPin,
  RefreshCw,
  Search,
  ShieldAlert,
  UserX,
} from "lucide-react";
import { useAuth } from "@/features/auth/FirebaseProvider";
import {
  fetchIncidentReporterPrivate,
  fetchIncidentTotalCount,
  markIncidentSpamInFirestore,
  resolveIncidentInFirestore,
  subscribeToIncidents,
} from "@/lib/firebase/incidentRepository";
import type { FirestoreIncidentRecord } from "@/lib/firebase/types";
import { BLUEPRINT_LIMITS } from "@/lib/validation/incidentEngine";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import {
  ErrorState,
  PageCard,
  StatusBadge,
  TableSkeleton,
} from "@/components/shared/DashboardPrimitives";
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
  formatUserFriendlyError,
  severityBadgeClass,
  statusBadgeClass,
} from "@/lib/utils/cn";

const SEVERITY_ORDER: Record<string, number> = {
  critical: 4,
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

const PAGE_STEP = 25;

export default function IncidentHistoryPage() {
  const { user, isAdmin, sessionError, retryingSession, retryAnonymousSession, endGuestSession } =
    useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState("all");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "severity">("newest");
  const [search, setSearch] = useState("");

  const [allRecords, setAllRecords] = useState<FirestoreIncidentRecord[]>([]);
  const [loadedLimit, setLoadedLimit] = useState(PAGE_STEP);
  const [hasMore, setHasMore] = useState(false);
  const [totalStoredCount, setTotalStoredCount] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const [selected, setSelected] = useState<FirestoreIncidentRecord | null>(null);
  const [privateReporter, setPrivateReporter] = useState<Record<string, unknown> | null>(null);
  const [resolutionFeedback, setResolutionFeedback] = useState("");

  const [confirmEndSessionOpen, setConfirmEndSessionOpen] = useState(false);
  const [endingSession, setEndingSession] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{
    type: "resolve" | "spam";
    incident: FirestoreIncidentRecord;
  } | null>(null);

  useEffect(() => {
    if (!user?.uid) {
      setAllRecords([]);
      setIsLoading(false);
      return;
    }

    setIsLoading((prev) => (allRecords.length === 0 ? true : prev));
    setError(null);

    const unsubscribe = subscribeToIncidents({
      uid: user.uid,
      isAdmin,
      limitCount: loadedLimit,
      onData: (rows, more) => {
        setAllRecords(rows);
        setHasMore(more);
        setIsLoading(false);
        setError(null);
      },
      onError: (err) => {
        setError(formatUserFriendlyError(err, "Unable to load reports right now."));
        setIsLoading(false);
      },
    });

    fetchIncidentTotalCount({ uid: user.uid, isAdmin })
      .then((count) => setTotalStoredCount(count))
      .catch(() => {});

    return () => unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, isAdmin, loadedLimit, retryCount]);

  const openInspect = async (inc: FirestoreIncidentRecord) => {
    setSelected(inc);
    setResolutionFeedback("");
    setPrivateReporter(null);
    if (!inc.anonymous) {
      const pii = await fetchIncidentReporterPrivate(inc.id, { isAdmin }).catch(() => null);
      setPrivateReporter(pii);
    }
  };

  useEffect(() => {
    const openId = searchParams.get("open");
    if (!openId || allRecords.length === 0) return;
    const match = allRecords.find((inc) => inc.id === openId);
    if (match) {
      void openInspect(match);
      const next = new URLSearchParams(searchParams);
      next.delete("open");
      setSearchParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allRecords, searchParams, setSearchParams, isAdmin]);

  const handleConfirmEndGuestSession = async () => {
    setEndingSession(true);
    try {
      await endGuestSession();
      queryClient.clear();
      setSelected(null);
      setPrivateReporter(null);
      setConfirmEndSessionOpen(false);
      toast.success("Guest session cleared. Your previous session reports are no longer shown here.");
    } catch (err) {
      toast.error(formatUserFriendlyError(err, "Could not end guest session."));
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
      toast.success("Report resolved and logged.");
      setConfirmAction(null);
      setSelected(null);
      setResolutionFeedback("");
      queryClient.invalidateQueries({ queryKey: ["dashboard-analytics"] });
      queryClient.invalidateQueries({ queryKey: ["review-queue"] });
      queryClient.invalidateQueries({ queryKey: ["insights-data"] });
    },
    onError: (err) => {
      setConfirmAction(null);
      toast.error(formatUserFriendlyError(err, "Could not resolve this report."));
    },
  });

  const spamMutation = useMutation({
    mutationFn: (id: string) =>
      markIncidentSpamInFirestore({
        incidentId: id,
        uid: user!.uid,
        reason: "Marked as spam during manual review",
      }),
    onSuccess: () => {
      toast.success("Report flagged as spam.");
      setConfirmAction(null);
      setSelected(null);
      queryClient.invalidateQueries({ queryKey: ["dashboard-analytics"] });
      queryClient.invalidateQueries({ queryKey: ["review-queue"] });
      queryClient.invalidateQueries({ queryKey: ["insights-data"] });
    },
    onError: (err) => {
      setConfirmAction(null);
      toast.error(formatUserFriendlyError(err, "Could not mark this report as spam."));
    },
  });

  if (user?.uid && isLoading) return <TableSkeleton rows={6} />;
  if (error) {
    return (
      <ErrorState
        message={error}
        onRetry={() => setRetryCount((n) => n + 1)}
      />
    );
  }

  const term = search.trim().toLowerCase();
  const filtered = allRecords
    .filter((inc) => {
      if (statusFilter !== "all" && inc.status !== statusFilter) return false;
      if (severityFilter !== "all" && inc.severity !== severityFilter) return false;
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
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

  const summarySource = allRecords.filter((inc) => inc.status !== "spam");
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
      label: inc.humanReviewRequired ? "Queued for Admin Review" : "Saved for Follow-Up",
      detail: inc.humanReviewRequired
        ? "Flagged for administrator verification"
        : inc.source === "gemini"
        ? "Sorted by automated review"
        : "Sorted by basic safety check",
      done: true,
    },
    {
      label:
        inc.status === "resolved"
          ? "Resolved"
          : inc.status === "spam"
          ? "Marked as Spam"
          : inc.status === "in_progress"
          ? "In Progress"
          : "Awaiting Admin Review",
      detail:
        inc.status === "resolved"
          ? `${inc.resolvedBy || "Safety Administrator"}${inc.resolvedAt ? ` · ${formatDateTime(inc.resolvedAt)}` : ""}`
          : inc.status === "spam"
          ? inc.spamReason || "Moderated during review"
          : "Open in campus safety queue",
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
            {isAdmin ? "Complaint Register" : "My Complaints"}
          </h2>
          <p className="text-sm text-muted-foreground">
            {isAdmin
              ? "Live view of campus complaints and safety reports. Search, filter, inspect, and resolve records."
              : "Complaints submitted from this browser. Only you and the authorised administrator can view them."}
          </p>
        </div>
        {!isAdmin && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {user?.isAnonymous && (
              <Button
                type="button"
                variant="subtle"
                size="sm"
                disabled={endingSession}
                onClick={() => setConfirmEndSessionOpen(true)}
                className="min-h-[44px] sm:min-h-[36px]"
              >
                <UserX className="h-4 w-4" />
                End Guest Session
              </Button>
            )}
            <Button asChild size="sm" className="min-h-[44px] sm:min-h-[36px]">
              <Link to="/report">
                <FilePlus2 className="h-4 w-4" />
                Submit a Complaint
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
            className="shrink-0 min-h-[44px] sm:min-h-[36px]"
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

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <PageCard className="p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-muted-foreground">Loaded</div>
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
            <div className="text-xs font-medium text-muted-foreground">Open</div>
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

      <PageCard className="p-4 space-y-3">
        <div className="relative">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by reference ID, location, category, or description..."
            className="pl-9 min-h-[44px]"
            aria-label="Search reports"
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger aria-label="Filter by status" className="min-h-[44px]">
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
            <SelectTrigger aria-label="Filter by urgency" className="min-h-[44px]">
              <SelectValue placeholder="All Urgencies" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Urgencies</SelectItem>
              <SelectItem value="critical">Critical</SelectItem>
              <SelectItem value="high">High</SelectItem>
              <SelectItem value="medium">Medium</SelectItem>
              <SelectItem value="low">Low</SelectItem>
            </SelectContent>
          </Select>

          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger aria-label="Filter by category" className="min-h-[44px]">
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
            onValueChange={(v) => setSortBy(v as "newest" | "oldest" | "severity")}
          >
            <SelectTrigger aria-label="Sort reports" className="min-h-[44px]">
              <SelectValue placeholder="Sort by" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="newest">Sort: Newest First</SelectItem>
              <SelectItem value="oldest">Sort: Oldest First</SelectItem>
              <SelectItem value="severity">Sort: Highest Urgency</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </PageCard>

      <PageCard className="overflow-hidden">
        <div className="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            Showing{" "}
            <span className="font-semibold text-foreground tabular-nums">{filtered.length}</span>{" "}
            of{" "}
            <span className="tabular-nums">
              {totalStoredCount !== null
                ? Math.max(totalStoredCount, allRecords.length)
                : allRecords.length}
            </span>{" "}
            {isAdmin ? "total records" : "reports in this browser"}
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

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                <th className="py-3.5 px-4">Reference ID</th>
                <th className="py-3.5 px-4">Report</th>
                <th className="py-3.5 px-4">Location</th>
                <th className="py-3.5 px-4">Urgency</th>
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
                    {inc.isSampleData && (
                      <span className="block text-[10px] font-sans text-primary font-medium">
                        Sample Data
                      </span>
                    )}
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
                      {hasFilters ? "No matching reports" : "No reports yet"}
                    </p>
                    <p className="text-xs text-muted-foreground mt-1 mb-4">
                      {hasFilters
                        ? "Try clearing your search or filters."
                        : "Submit a report to check its status here."}
                    </p>
                    {!hasFilters && (
                      <Button asChild size="sm">
                        <Link to="/report">
                          <FilePlus2 className="h-3.5 w-3.5" />
                          Submit a Complaint
                        </Link>
                      </Button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="md:hidden divide-y divide-border">
          {filtered.map((inc) => (
            <button
              key={inc.id}
              type="button"
              onClick={() => void openInspect(inc)}
              className="w-full text-left p-4 space-y-2.5 hover:bg-muted/35 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-foreground">
                    {formatLabel(inc.incidentType)}
                  </div>
                  <div className="font-mono text-[11px] text-muted-foreground truncate">
                    {inc.id}
                    {inc.isSampleData ? " · Sample Data" : ""}
                  </div>
                </div>
                <StatusBadge
                  label={formatLabel(inc.severity)}
                  className={severityBadgeClass(inc.severity)}
                />
              </div>
              <p className="text-xs text-muted-foreground line-clamp-2">{inc.description}</p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground min-w-0">
                  <MapPin className="h-3 w-3 shrink-0" />
                  <span className="truncate max-w-[150px]">{inc.location}</span>
                  <span>·</span>
                  <span className="tabular-nums shrink-0">{formatShortDate(inc.createdAt)}</span>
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
                {hasFilters ? "No matching reports found." : "No reports yet."}
              </p>
              {!hasFilters && (
                <Button asChild size="sm" className="min-h-[44px]">
                  <Link to="/report">
                    <FilePlus2 className="h-3.5 w-3.5" />
                    Submit a Complaint
                  </Link>
                </Button>
              )}
            </div>
          )}
        </div>

        {hasMore && (
          <div className="p-4 border-t border-border flex justify-center">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setLoadedLimit((prev) => prev + PAGE_STEP)}
              className="min-h-[44px] sm:min-h-[36px]"
            >
              Load More Reports
            </Button>
          </div>
        )}
      </PageCard>

      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="max-w-2xl">
          {selected && (
            <>
              <DialogHeader>
                <DialogDescription className="font-mono">
                  {selected.id}
                  {selected.isSampleData ? " · Sample Data" : ""}
                </DialogDescription>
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
                    Description
                  </div>
                  <p className="p-3.5 rounded-lg bg-muted/40 border border-border leading-relaxed whitespace-pre-wrap break-words">
                    {selected.description}
                  </p>
                </div>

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
                          {idx < arr.length - 1 && <div className="w-px h-5 bg-border mt-1" />}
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
                      Suggested Actions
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

                {selected.mediaAttachments.length > 0 && (
                  <div>
                    <div className="text-xs font-semibold text-muted-foreground mb-1.5">
                      Photo Check Summaries
                    </div>
                    <div className="divide-y divide-border rounded-lg border border-border bg-muted/30">
                      {selected.mediaAttachments.map((media, i) => (
                        <div key={i} className="p-3 text-xs space-y-1">
                          <div className="flex items-center gap-1.5 font-medium text-foreground">
                            <FileImage className="h-3.5 w-3.5 text-primary shrink-0" />
                            <span className="truncate">{media.filename}</span>
                          </div>
                          <p className="text-muted-foreground leading-relaxed">{media.summary}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {privateReporter && (
                  <div className="p-3.5 rounded-lg bg-beige/45 border border-border space-y-1 text-xs">
                    <div className="flex items-center gap-1.5 font-semibold text-foreground">
                      <Lock className="h-3.5 w-3.5 text-primary" />
                      Private Contact Details
                    </div>
                    <p>
                      <strong>Name:</strong> {String(privateReporter.reporterName || "")} ·{" "}
                      <strong>Role:</strong> {formatLabel(String(privateReporter.reporterRole || ""))}
                    </p>
                    {Boolean(privateReporter.universityId) && (
                      <p>
                        <strong>Roll Number / University ID:</strong> {String(privateReporter.universityId)}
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
                      Resolution Notes
                    </div>
                    <p>
                      Resolved by <strong>{selected.resolvedBy || "Safety Administrator"}</strong>{" "}
                      {selected.resolvedAt ? `on ${formatDateTime(selected.resolvedAt)}` : ""}
                    </p>
                    <p className="mt-1">{selected.resolutionFeedback}</p>
                  </div>
                )}

                {isAdmin && (
                  <div className="pt-3 border-t border-border flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground tabular-nums">
                    <span>
                      Source:{" "}
                      {selected.source === "gemini" ? "Automated AI review" : "Basic safety check"}
                    </span>
                    {selected.source === "gemini" && selected.confidenceScore !== null && (
                      <span>Confidence: {selected.confidenceScore}%</span>
                    )}
                  </div>
                )}

                {isAdmin && selected.status !== "resolved" && selected.status !== "spam" && (
                  <div className="pt-4 border-t border-border space-y-3">
                    <Label
                      htmlFor="resolution-feedback"
                      className="text-xs font-semibold text-foreground"
                    >
                      Administrator Resolution Notes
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
                        disabled={spamMutation.isPending || resolveMutation.isPending}
                        onClick={() => setConfirmAction({ type: "spam", incident: selected })}
                        className="min-h-[44px] sm:min-h-[36px]"
                      >
                        <ShieldAlert className="h-4 w-4" />
                        Mark as Spam
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={resolveMutation.isPending || spamMutation.isPending}
                        onClick={() => setConfirmAction({ type: "resolve", incident: selected })}
                        className="min-h-[44px] sm:min-h-[36px]"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        Resolve Report
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmEndSessionOpen}
        onOpenChange={setConfirmEndSessionOpen}
        title="End guest session?"
        description="This clears your current browser session on this device. You will no longer see reports submitted from this session here (administrators can still see them). Use this on shared computers."
        confirmLabel="End Guest Session"
        destructive
        busy={endingSession}
        onConfirm={() => void handleConfirmEndGuestSession()}
      />

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onOpenChange={(open) => !open && setConfirmAction(null)}
        title={
          confirmAction?.type === "spam" ? "Mark this report as spam?" : "Resolve this report?"
        }
        description={
          confirmAction?.type === "spam"
            ? `Report ${confirmAction.incident.id} will be moved out of active counts and its review queue item closed.`
            : `Report ${confirmAction?.incident.id} will be marked resolved and its review queue item completed.`
        }
        confirmLabel={confirmAction?.type === "spam" ? "Yes, Mark as Spam" : "Yes, Resolve"}
        destructive={confirmAction?.type === "spam"}
        busy={resolveMutation.isPending || spamMutation.isPending}
        onConfirm={() => {
          if (!confirmAction) return;
          if (confirmAction.type === "spam") {
            spamMutation.mutate(confirmAction.incident.id);
          } else {
            resolveMutation.mutate({
              id: confirmAction.incident.id,
              feedback:
                resolutionFeedback.trim() ||
                "Incident resolved after administrative verification.",
            });
          }
        }}
      />
    </div>
  );
}
