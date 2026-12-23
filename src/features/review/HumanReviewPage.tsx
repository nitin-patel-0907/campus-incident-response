import { useCallback, useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { DocumentData, QueryDocumentSnapshot } from "firebase/firestore";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  Clock,
  CopyX,
  Eye,
  HelpCircle,
  History,
  ImageIcon,
  MapPin,
  Play,
  RefreshCw,
  Search,
  ShieldX,
  UserCheck,
} from "lucide-react";
import { useAuth } from "@/features/auth/FirebaseProvider";
import { REVIEW_TARGET_HOURS } from "@/lib/config/campusConfig";
import { fetchAuditLogsForIncident } from "@/lib/firebase/auditRepository";
import { fetchIncidentById } from "@/lib/firebase/incidentRepository";
import {
  completeReviewInFirestore,
  computeReviewAgeing,
  fetchReviewQueueCounts,
  fetchReviewQueuePage,
  sortReviewQueuePriorityFirst,
  startReviewInFirestore,
} from "@/lib/firebase/reviewRepository";
import type {
  FirestoreAuditLog,
  FirestoreIncidentRecord,
  FirestoreReviewItem,
  ReviewDecision,
  ReviewQueueCounts,
} from "@/lib/firebase/types";
import { BLUEPRINT_LIMITS } from "@/lib/validation/incidentEngine";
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

const PAGE_SIZE = 25;

type WorkspaceFilterKey =
  | "all"
  | "pending"
  | "high_priority"
  | "in_review"
  | "awaiting_info"
  | "escalated"
  | "completed";

const DECISION_META: Record<
  ReviewDecision,
  {
    label: string;
    helper: string;
    placeholder: string;
    requiresNotes: boolean;
    buttonLabel: string;
    destructive?: boolean;
  }
> = {
  approve: {
    label: "Verify & Resolve",
    helper: "Marks the complaint as resolved after human verification.",
    placeholder: "Summarise verification findings and action taken...",
    requiresNotes: false,
    buttonLabel: "Verify & Resolve",
  },
  request_info: {
    label: "Request Additional Information",
    helper: "Keeps the complaint open and moves review status to Awaiting Information.",
    placeholder: "Specify what details or clarifications are needed...",
    requiresNotes: false,
    buttonLabel: "Save Awaiting Info",
  },
  escalate: {
    label: "Escalate Complaint",
    helper: "Marks the complaint in-progress and flags it as Escalated for senior attention.",
    placeholder: "State escalation reason and authority to notify (e.g., Campus Security / Proctor)...",
    requiresNotes: false,
    buttonLabel: "Escalate Complaint",
  },
  mark_duplicate: {
    label: "Mark Duplicate",
    helper: "Closes this review item and marks the duplicate record as excluded from active counts.",
    placeholder: "Enter the original Complaint ID or reference notes...",
    requiresNotes: false,
    buttonLabel: "Mark Duplicate",
    destructive: true,
  },
  mark_invalid: {
    label: "Mark Invalid (Reason Required)",
    helper: "Closes this review item and marks the complaint invalid. A clear reason is mandatory.",
    placeholder: "Provide a clear institutional reason why this complaint is invalid...",
    requiresNotes: true,
    buttonLabel: "Mark Invalid",
    destructive: true,
  },
};

export default function HumanReviewPage() {
  const { user, isAdmin } = useAuth();
  const queryClient = useQueryClient();

  const [priorityFilter, setPriorityFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [quickFilter, setQuickFilter] = useState<WorkspaceFilterKey>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [cursor, setCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [indexFallbackUsed, setIndexFallbackUsed] = useState(false);

  const [allItems, setAllItems] = useState<FirestoreReviewItem[]>([]);
  const [dbCounts, setDbCounts] = useState<ReviewQueueCounts | null>(null);
  const [countsError, setCountsError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const [activeItem, setActiveItem] = useState<FirestoreReviewItem | null>(null);
  const [linkedIncident, setLinkedIncident] = useState<FirestoreIncidentRecord | null>(null);
  const [historyLogs, setHistoryLogs] = useState<FirestoreAuditLog[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [historyFallbackNote, setHistoryFallbackNote] = useState(false);

  const [decision, setDecision] = useState<ReviewDecision>("approve");
  const [notes, setNotes] = useState("");

  const effectiveStatusFilter =
    quickFilter === "pending" ||
    quickFilter === "in_review" ||
    quickFilter === "awaiting_info" ||
    quickFilter === "escalated" ||
    quickFilter === "completed"
      ? quickFilter
      : statusFilter;

  const loadInitialQueue = useCallback(async () => {
    if (!user?.uid) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    setCountsError(null);

    const [pageResult, countResult] = await Promise.allSettled([
      fetchReviewQueuePage({
        uid: user.uid,
        isAdmin,
        pageSize: PAGE_SIZE,
        cursor: null,
        statusFilter: effectiveStatusFilter,
        priorityFilter,
      }),
      fetchReviewQueueCounts({ uid: user.uid, isAdmin }),
    ]);

    if (pageResult.status === "fulfilled") {
      setAllItems(pageResult.value.rows);
      setCursor(pageResult.value.lastDoc);
      setHasMore(pageResult.value.hasMore);
      setIndexFallbackUsed(pageResult.value.indexFallbackUsed);
    } else {
      setError(formatUserFriendlyError(pageResult.reason, "Unable to load Complaint Review queue."));
    }

    if (countResult.status === "fulfilled") {
      setDbCounts(countResult.value);
    } else {
      setDbCounts(null);
      setCountsError(
        formatUserFriendlyError(countResult.reason, "Unable to load exact review queue counts.")
      );
    }
    setIsLoading(false);
  }, [user?.uid, isAdmin, effectiveStatusFilter, priorityFilter]);

  useEffect(() => {
    void loadInitialQueue();
  }, [loadInitialQueue, retryCount]);

  const handleLoadMore = async () => {
    if (!user?.uid || !cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await fetchReviewQueuePage({
        uid: user.uid,
        isAdmin,
        pageSize: PAGE_SIZE,
        cursor,
        statusFilter: effectiveStatusFilter,
        priorityFilter,
      });
      setAllItems((prev) => {
        const merged = new Map<string, FirestoreReviewItem>();
        for (const item of prev) merged.set(item.incidentId, item);
        for (const item of next.rows) merged.set(item.incidentId, item);
        return sortReviewQueuePriorityFirst(Array.from(merged.values()));
      });
      setCursor(next.lastDoc);
      setHasMore(next.hasMore);
      if (next.indexFallbackUsed) setIndexFallbackUsed(true);
    } catch (err) {
      toast.error(formatUserFriendlyError(err, "Unable to load additional review items."));
    } finally {
      setLoadingMore(false);
    }
  };

  const openVerificationWorkspace = async (item: FirestoreReviewItem) => {
    setActiveItem(item);
    setDecision("approve");
    setNotes("");
    setLinkedIncident(null);
    setHistoryLogs([]);
    setDetailError(null);
    setHistoryFallbackNote(false);
    setDetailLoading(true);

    try {
      const [incResult, historyResult] = await Promise.allSettled([
        fetchIncidentById(item.incidentId, { isAdmin }),
        isAdmin
          ? fetchAuditLogsForIncident({ incidentId: item.incidentId, limitCount: 50 })
          : Promise.resolve({ logs: [] as FirestoreAuditLog[], indexFallbackUsed: false }),
      ]);

      if (incResult.status === "fulfilled") {
        setLinkedIncident(incResult.value);
      } else {
        setDetailError(
          formatUserFriendlyError(
            incResult.reason,
            "Unable to load full complaint description."
          )
        );
      }

      if (historyResult.status === "fulfilled") {
        setHistoryLogs(historyResult.value.logs);
        setHistoryFallbackNote(historyResult.value.indexFallbackUsed);
      }
    } finally {
      setDetailLoading(false);
    }
  };

  const closeWorkspace = () => {
    setActiveItem(null);
    setLinkedIncident(null);
    setHistoryLogs([]);
    setDetailError(null);
    setNotes("");
  };

  const reviewerDisplayName = user?.displayName || user?.email || "Authorised Reviewer";

  const startMutation = useMutation({
    mutationFn: (incidentId: string) =>
      startReviewInFirestore({
        incidentId,
        reviewerUid: user!.uid,
        reviewerId: reviewerDisplayName,
      }),
    onSuccess: (_res, incidentId) => {
      toast.success("Review marked In Progress.");
      setActiveItem((prev) =>
        prev && prev.incidentId === incidentId
          ? { ...prev, status: "in_review", reviewerId: reviewerDisplayName }
          : prev
      );
      setAllItems((prev) =>
        prev.map((item) =>
          item.incidentId === incidentId
            ? { ...item, status: "in_review", reviewerId: reviewerDisplayName }
            : item
        )
      );
      setRetryCount((n) => n + 1);
      if (isAdmin) {
        void fetchAuditLogsForIncident({ incidentId, limitCount: 50 })
          .then((res) => setHistoryLogs(res.logs))
          .catch(() => {});
      }
    },
    onError: (err) => {
      toast.error(formatUserFriendlyError(err, "Failed to start review."));
    },
  });

  const completeMutation = useMutation({
    mutationFn: ({
      incidentId,
      action,
      reviewNotes,
    }: {
      incidentId: string;
      action: ReviewDecision;
      reviewNotes: string;
    }) =>
      completeReviewInFirestore({
        incidentId,
        reviewerUid: user!.uid,
        reviewerId: reviewerDisplayName,
        action,
        notes: reviewNotes,
      }),
    onSuccess: (_data, vars) => {
      const msgMap: Record<ReviewDecision, string> = {
        approve: "Complaint verified and resolved.",
        request_info: "Saved as Awaiting Information.",
        escalate: "Complaint escalated for senior review.",
        mark_duplicate: "Complaint marked as duplicate.",
        mark_invalid: "Complaint marked as invalid with recorded reason.",
      };
      toast.success(msgMap[vars.action]);
      closeWorkspace();
      setRetryCount((n) => n + 1);
      queryClient.invalidateQueries({ queryKey: ["dashboard-analytics"] });
      queryClient.invalidateQueries({ queryKey: ["insights-data"] });
    },
    onError: (err) => {
      toast.error(formatUserFriendlyError(err, "Failed to record review decision."));
    },
  });

  const filteredQueue = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const filtered = allItems.filter((item) => {
      if (quickFilter === "pending" && item.status !== "pending") return false;
      if (
        quickFilter === "high_priority" &&
        !(item.status !== "completed" && (item.priority === "urgent" || item.priority === "high"))
      ) {
        return false;
      }
      if (quickFilter === "in_review" && item.status !== "in_review") return false;
      if (quickFilter === "awaiting_info" && item.status !== "awaiting_info") return false;
      if (quickFilter === "escalated" && item.status !== "escalated") return false;
      if (quickFilter === "completed" && item.status !== "completed") return false;

      if (priorityFilter !== "all" && item.priority !== priorityFilter) return false;
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (q) {
        const text = [
          item.incidentId,
          item.incidentType,
          item.location,
          item.descriptionSummary,
          item.explanation,
          item.notes || "",
        ]
          .join(" ")
          .toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
    return sortReviewQueuePriorityFirst(filtered);
  }, [allItems, quickFilter, priorityFilter, statusFilter, searchTerm]);

  if (isLoading) return <TableSkeleton rows={4} />;
  if (error) {
    return <ErrorState message={error} onRetry={() => setRetryCount((n) => n + 1)} />;
  }

  const statTiles: Array<{
    key: WorkspaceFilterKey;
    label: string;
    value: number | null;
    icon: typeof Clock;
    tone: string;
  }> = [
    {
      key: "pending",
      label: "Pending Reviews",
      value: dbCounts ? dbCounts.pending : null,
      icon: Clock,
      tone: "text-[#8C5B12] dark:text-[#F2C882]",
    },
    {
      key: "high_priority",
      label: "High-Priority Open",
      value: dbCounts ? dbCounts.highPriorityOpen : null,
      icon: AlertTriangle,
      tone: "text-[#8F2822] dark:text-[#F09A94]",
    },
    {
      key: "in_review",
      label: "In-Progress Reviews",
      value: dbCounts ? dbCounts.inReview : null,
      icon: UserCheck,
      tone: "text-[#9E4320] dark:text-[#F2AE8F]",
    },
    {
      key: "awaiting_info",
      label: "Awaiting Information",
      value: dbCounts ? dbCounts.awaitingInfo : null,
      icon: HelpCircle,
      tone: "text-[#5A5C45] dark:text-[#D5D6C3]",
    },
    {
      key: "escalated",
      label: "Escalated Complaints",
      value: dbCounts ? dbCounts.escalated : null,
      icon: ArrowUpCircle,
      tone: "text-[#8F2822] dark:text-[#F09A94]",
    },
    {
      key: "completed",
      label: "Completed Reviews",
      value: dbCounts ? dbCounts.completed : null,
      icon: CheckCircle2,
      tone: "text-[#3A5D46] dark:text-[#B4D8BF]",
    },
  ];

  const activeMeta = DECISION_META[decision];
  const isInvalidSubmission = decision === "mark_invalid" && notes.trim().length < 5;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-2xl sm:text-[26px] font-bold tracking-tight text-foreground">
            Complaint Review
          </h2>
          <p className="text-sm text-muted-foreground">
            Authorised verification queue sorted by priority (Urgent → Low), oldest waiting first. Standard target: {REVIEW_TARGET_HOURS}h.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start sm:self-auto"
          onClick={() => setRetryCount((n) => n + 1)}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh Queue
        </Button>
      </div>

      {countsError && (
        <div className="p-3 rounded-lg border border-warning/35 bg-warning/10 text-xs text-foreground">
          <strong>Queue Count Warning:</strong> {countsError}
        </div>
      )}

      {indexFallbackUsed && (
        <div className="p-3 rounded-lg border border-border bg-beige/40 text-[11px] text-muted-foreground">
          Composite index fallback active for filtered review queries. Deploy <code>firebase/firestore.indexes.json</code> for faster DB-side filtering.
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {statTiles.map((tile) => {
          const Icon = tile.icon;
          const active = quickFilter === tile.key;
          return (
            <button
              key={tile.key}
              type="button"
              onClick={() => setQuickFilter((prev) => (prev === tile.key ? "all" : tile.key))}
              className={`text-left rounded-xl border p-4 transition-colors ${
                active
                  ? "border-primary bg-primary/8 shadow-xs"
                  : "border-border bg-card hover:bg-muted/40"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-muted-foreground leading-snug">
                  {tile.label}
                </span>
                <Icon className={`h-3.5 w-3.5 shrink-0 ${tile.tone}`} />
              </div>
              <div className={`text-2xl font-bold tabular-nums mt-2 ${tile.tone}`}>
                {tile.value !== null ? tile.value.toLocaleString("en-IN") : "—"}
              </div>
            </button>
          );
        })}
      </div>

      <PageCard className="p-4 flex flex-col md:flex-row items-stretch md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by Complaint ID, location, category, or notes..."
            className="pl-9"
          />
        </div>

        <div className="w-full md:w-44">
          <Select value={priorityFilter} onValueChange={setPriorityFilter}>
            <SelectTrigger aria-label="Filter by priority">
              <SelectValue placeholder="All Priorities" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Priorities</SelectItem>
              <SelectItem value="urgent">Urgent</SelectItem>
              <SelectItem value="high">High</SelectItem>
              <SelectItem value="medium">Medium</SelectItem>
              <SelectItem value="low">Low</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="w-full md:w-48">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger aria-label="Filter by status">
              <SelectValue placeholder="All Statuses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="in_review">In Review</SelectItem>
              <SelectItem value="awaiting_info">Awaiting Info</SelectItem>
              <SelectItem value="escalated">Escalated</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {quickFilter !== "all" && (
          <Button type="button" variant="outline" size="sm" onClick={() => setQuickFilter("all")}>
            Clear Quick Filter
          </Button>
        )}
      </PageCard>

      <div className="space-y-4">
        {filteredQueue.map((item) => {
          const isActionable = item.status !== "completed";
          const ageing = computeReviewAgeing(item.created_at, item.status, item.priority);
          return (
            <PageCard
              key={item.incidentId}
              className="p-5 sm:p-6 space-y-4 hover:shadow-card-hover transition-shadow"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-muted-foreground">
                      {item.incidentId}
                    </span>
                    <StatusBadge
                      label={formatLabel(item.priority)}
                      className={severityBadgeClass(item.priority)}
                    />
                    <StatusBadge
                      label={formatLabel(item.status)}
                      className={statusBadgeClass(item.status)}
                    />
                    {ageing.isOverdue && (
                      <StatusBadge
                        label={`Overdue (${ageing.label})`}
                        className="bg-[#A6322B]/12 text-[#8F2822] dark:text-[#F09A94] border-[#A6322B]/30"
                      />
                    )}
                    {item.decision && (
                      <StatusBadge
                        label={`Decision: ${formatLabel(item.decision)}`}
                        className="bg-beige text-beige-foreground border-border"
                      />
                    )}
                  </div>
                  <h3 className="text-base font-semibold text-foreground">
                    {formatLabel(item.incidentType)} — {item.location}
                  </h3>
                  <p className="text-sm text-muted-foreground leading-relaxed break-words">
                    {item.descriptionSummary}
                  </p>
                </div>
                <div
                  className="text-right text-xs text-muted-foreground whitespace-nowrap tabular-nums shrink-0 space-y-0.5"
                  title={`${formatDateTime(item.created_at)} · Target: ${ageing.targetHours}h`}
                >
                  <div>{formatShortDate(item.created_at)}</div>
                  {isActionable && (
                    <div
                      className={
                        ageing.isOverdue
                          ? "text-[#8F2822] dark:text-[#F09A94] font-semibold"
                          : "text-muted-foreground"
                      }
                    >
                      Waiting {ageing.label} (SLA {ageing.targetHours}h)
                    </div>
                  )}
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-muted/40 border border-border space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <AlertTriangle className="h-3.5 w-3.5 text-primary shrink-0" />
                  AI Screening Reason (Recommendation Only)
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">{item.explanation}</p>
                {item.reasons.length > 0 && (
                  <p className="text-[11px] text-foreground/80 pt-0.5">
                    {item.reasons.join(" · ")}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3 shrink-0" />
                    {item.location}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{item.reviewerId ? `Reviewer: ${item.reviewerId}` : "Unassigned"}</span>
                  {item.notes && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="break-words">Latest Note: {item.notes}</span>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void openVerificationWorkspace(item)}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Inspect &amp; History
                  </Button>
                  {isAdmin && isActionable && (item.status === "pending" || item.status === "awaiting_info") && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={startMutation.isPending}
                      onClick={() => startMutation.mutate(item.incidentId)}
                    >
                      <Play className="h-3.5 w-3.5" />
                      {item.status === "awaiting_info" ? "Resume Review" : "Start Review"}
                    </Button>
                  )}
                  {isAdmin && isActionable && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void openVerificationWorkspace(item)}
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      Verify / Decide
                    </Button>
                  )}
                </div>
              </div>
            </PageCard>
          );
        })}

        {filteredQueue.length === 0 && (
          <PageCard className="p-12 text-center space-y-2">
            <CheckCircle2 className="h-9 w-9 mx-auto text-success" />
            <p className="text-sm font-semibold text-foreground">No matching review items</p>
            <p className="text-xs text-muted-foreground">
              No complaints currently match the selected queue filter or search criteria.
            </p>
          </PageCard>
        )}

        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 text-xs text-muted-foreground">
          <span className="tabular-nums">
            Loaded <strong className="text-foreground">{allItems.length}</strong> review item{allItems.length === 1 ? "" : "s"}
            {dbCounts ? ` of ${dbCounts.total.toLocaleString("en-IN")} total in database` : ""}
          </span>
          {hasMore && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loadingMore}
              onClick={() => void handleLoadMore()}
            >
              {loadingMore ? "Loading next page..." : "Load More Review Items"}
            </Button>
          )}
        </div>
      </div>

      {/* Full Verification & Decision Workspace Modal */}
      <Dialog open={Boolean(activeItem)} onOpenChange={(open) => !open && closeWorkspace()}>
        <DialogContent className="max-w-3xl">
          {activeItem && (
            <>
              <DialogHeader>
                <DialogDescription className="font-mono">{activeItem.incidentId}</DialogDescription>
                <DialogTitle>
                  Verification Workspace — {formatLabel(activeItem.incidentType)} ({activeItem.location})
                </DialogTitle>
              </DialogHeader>

              <div className="p-6 overflow-y-auto space-y-5 text-sm">
                <div className="flex flex-wrap gap-2">
                  <StatusBadge
                    label={`Priority: ${formatLabel(activeItem.priority)}`}
                    className={severityBadgeClass(activeItem.priority)}
                  />
                  {linkedIncident && (
                    <StatusBadge
                      label={`Severity: ${formatLabel(linkedIncident.severity)}`}
                      className={severityBadgeClass(linkedIncident.severity)}
                    />
                  )}
                  <StatusBadge
                    label={`Queue: ${formatLabel(activeItem.status)}`}
                    className={statusBadgeClass(activeItem.status)}
                  />
                  {linkedIncident && (
                    <StatusBadge
                      label={`Complaint: ${formatLabel(linkedIncident.status)}`}
                      className={statusBadgeClass(linkedIncident.status)}
                    />
                  )}
                </div>

                {/* Clear separation of AI Recommendation vs Human Administrative Decision */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-4 rounded-lg border border-border bg-muted/35 space-y-1.5 text-xs">
                    <div className="font-semibold text-foreground">
                      AI Recommendation (Advisory Only)
                    </div>
                    <p className="text-muted-foreground">
                      Classification Source:{" "}
                      <span className="font-medium text-foreground">
                        {linkedIncident?.source === "gemini"
                          ? "Gemini AI"
                          : linkedIncident?.source === "heuristic_fallback"
                          ? "Heuristic Fallback"
                          : "Loading / Unspecified"}
                      </span>
                    </p>
                    {linkedIncident?.aiSuggestedSeverity && (
                      <p className="text-muted-foreground">
                        Suggested Severity:{" "}
                        <span className="font-medium text-foreground">
                          {formatLabel(linkedIncident.aiSuggestedSeverity)}
                        </span>
                      </p>
                    )}
                    {linkedIncident?.source === "gemini" &&
                      typeof linkedIncident.confidenceScore === "number" && (
                        <p className="text-muted-foreground">
                          Model Confidence:{" "}
                          <span className="font-medium text-foreground tabular-nums">
                            {Math.round(linkedIncident.confidenceScore)}%
                          </span>
                        </p>
                      )}
                    <p className="text-muted-foreground pt-1 leading-relaxed">
                      {activeItem.explanation}
                    </p>
                  </div>

                  <div className="p-4 rounded-lg border border-primary/25 bg-primary/5 space-y-1.5 text-xs">
                    <div className="font-semibold text-foreground">
                      Human Administrative Decision
                    </div>
                    <p className="text-muted-foreground">
                      Current Reviewer:{" "}
                      <span className="font-medium text-foreground">
                        {activeItem.reviewerId || "Unassigned"}
                      </span>
                    </p>
                    <p className="text-muted-foreground">
                      Latest Decision:{" "}
                      <span className="font-medium text-foreground">
                        {activeItem.decision ? formatLabel(activeItem.decision) : "Pending decision"}
                      </span>
                    </p>
                    {activeItem.notes ? (
                      <p className="text-foreground/90 pt-1 leading-relaxed">
                        <strong>Previous Reviewer Notes:</strong> {activeItem.notes}
                      </p>
                    ) : (
                      <p className="text-muted-foreground pt-1">
                        No reviewer notes recorded yet.
                      </p>
                    )}
                  </div>
                </div>

                {/* Full Description */}
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-muted-foreground">
                    Full Complaint Description
                  </div>
                  {detailLoading ? (
                    <div className="p-4 rounded-lg border border-border bg-muted/30 text-xs text-muted-foreground">
                      Loading full complaint record and audit history...
                    </div>
                  ) : detailError ? (
                    <div className="p-4 rounded-lg border border-destructive/30 bg-destructive/10 text-xs text-foreground">
                      {detailError}
                    </div>
                  ) : (
                    <p className="p-3.5 rounded-lg bg-muted/40 border border-border leading-relaxed whitespace-pre-wrap">
                      {linkedIncident?.description || activeItem.descriptionSummary}
                    </p>
                  )}
                </div>

                {/* Evidence Metadata */}
                {linkedIncident && linkedIncident.mediaAttachments.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                      <ImageIcon className="h-3.5 w-3.5" />
                      Evidence Metadata
                    </div>
                    <div className="space-y-2">
                      {linkedIncident.mediaAttachments.map((media, idx) => (
                        <div
                          key={`${media.filename}-${idx}`}
                          className="p-3 rounded-lg bg-muted/35 border border-border text-xs space-y-1"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-foreground break-all">
                              {media.filename}
                            </span>
                            <StatusBadge
                              label={
                                media.analyzed
                                  ? "Gemini Image Analysis"
                                  : "Not analysed — manual check required"
                              }
                              className="bg-beige text-beige-foreground border-border"
                            />
                          </div>
                          {media.summary && (
                            <p className="text-muted-foreground">{media.summary}</p>
                          )}
                          {media.objectsDetected.length > 0 && (
                            <p className="text-muted-foreground">
                              <strong>Objects Detected:</strong> {media.objectsDetected.join(", ")}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Review History */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                    <History className="h-3.5 w-3.5" />
                    Review &amp; Audit History
                  </div>
                  {historyLogs.length > 0 ? (
                    <div className="rounded-lg border border-border divide-y divide-border bg-muted/20">
                      {historyLogs.map((log) => (
                        <div key={log.logId} className="p-3 text-xs space-y-0.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-foreground">{log.action}</span>
                            <span className="text-muted-foreground tabular-nums">
                              {formatDateTime(log.createdAt)}
                            </span>
                          </div>
                          <p className="text-muted-foreground">{log.details}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground p-3 rounded-lg border border-border bg-muted/20">
                      {isAdmin
                        ? "No previous audit history entries found for this complaint."
                        : "Audit history is restricted to authorised administrators."}
                    </p>
                  )}
                  {historyFallbackNote && (
                    <p className="text-[11px] text-muted-foreground">
                      Showing recent audit records (deploy composite index for full historical lookup).
                    </p>
                  )}
                </div>

                {/* Human Decision Controls */}
                {isAdmin && activeItem.status !== "completed" && (
                  <div className="pt-4 border-t border-border space-y-4">
                    <div className="space-y-2">
                      <Label className="text-xs font-semibold text-foreground">
                        Record Human Verification Decision
                      </Label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {(Object.keys(DECISION_META) as ReviewDecision[]).map((key) => {
                          const meta = DECISION_META[key];
                          const isSelected = decision === key;
                          const Icon =
                            key === "approve"
                              ? CheckCircle2
                              : key === "request_info"
                              ? HelpCircle
                              : key === "escalate"
                              ? ArrowUpCircle
                              : key === "mark_duplicate"
                              ? CopyX
                              : ShieldX;
                          return (
                            <button
                              key={key}
                              type="button"
                              onClick={() => setDecision(key)}
                              className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                                isSelected
                                  ? meta.destructive
                                    ? "border-destructive bg-destructive/12 text-foreground"
                                    : "border-primary bg-primary/10 text-foreground"
                                  : "border-border bg-card text-muted-foreground hover:bg-muted/40"
                              }`}
                            >
                              <Icon className="h-3.5 w-3.5 shrink-0" />
                              <span>{meta.label}</span>
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-xs text-muted-foreground">{activeMeta.helper}</p>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="review-notes" className="text-xs font-medium text-foreground">
                        {decision === "mark_invalid"
                          ? "Reason (Required — minimum 5 characters)"
                          : "Reviewer Notes"}
                      </Label>
                      <Textarea
                        id="review-notes"
                        rows={3}
                        maxLength={BLUEPRINT_LIMITS.notesMax}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder={activeMeta.placeholder}
                      />
                    </div>

                    <div className="flex justify-end gap-2">
                      <Button type="button" variant="outline" onClick={closeWorkspace}>
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        variant={activeMeta.destructive ? "destructive" : "default"}
                        disabled={completeMutation.isPending || isInvalidSubmission}
                        onClick={() =>
                          completeMutation.mutate({
                            incidentId: activeItem.incidentId,
                            action: decision,
                            reviewNotes: notes.trim(),
                          })
                        }
                      >
                        {completeMutation.isPending ? "Saving..." : activeMeta.buttonLabel}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
