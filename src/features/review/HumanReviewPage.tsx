import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, MapPin, Play, UserCheck } from "lucide-react";
import { useAuth } from "@/features/auth/FirebaseProvider";
import {
  completeReviewInFirestore,
  startReviewInFirestore,
  subscribeToReviewQueue,
} from "@/lib/firebase/reviewRepository";
import type { FirestoreReviewItem } from "@/lib/firebase/types";
import { BLUEPRINT_LIMITS } from "@/lib/validation/incidentEngine";
import {
  ErrorState,
  PageCard,
  StatusBadge,
  TableSkeleton,
} from "@/components/shared/DashboardPrimitives";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/input";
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
  formatUserFriendlyError,
  severityBadgeClass,
  statusBadgeClass,
} from "@/lib/utils/cn";

const PAGE_STEP = 50;

export default function HumanReviewPage() {
  const { user, isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [loadedLimit, setLoadedLimit] = useState(PAGE_STEP);
  const [hasMore, setHasMore] = useState(false);

  const [allItems, setAllItems] = useState<FirestoreReviewItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const [activeItem, setActiveItem] = useState<FirestoreReviewItem | null>(null);
  const [decision, setDecision] = useState<"approve" | "escalate" | "request_info">("approve");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!user?.uid) {
      setIsLoading(false);
      return;
    }

    setIsLoading((prev) => (allItems.length === 0 ? true : prev));
    setError(null);

    const unsubscribe = subscribeToReviewQueue({
      uid: user.uid,
      isAdmin,
      limitCount: loadedLimit,
      onData: (rows, more) => {
        setAllItems(rows);
        setHasMore(more);
        setIsLoading(false);
        setError(null);
      },
      onError: (err) => {
        setError(formatUserFriendlyError(err, "Unable to load review queue right now."));
        setIsLoading(false);
      },
    });

    return () => unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, isAdmin, loadedLimit, retryCount]);

  const startMutation = useMutation({
    mutationFn: (incidentId: string) =>
      startReviewInFirestore({
        incidentId,
        reviewerUid: user!.uid,
        reviewerId: user!.displayName || user!.email || "Staff Reviewer",
      }),
    onSuccess: () => {
      toast.success("Review marked in progress.");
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
      action: "approve" | "escalate" | "request_info";
      reviewNotes: string;
    }) =>
      completeReviewInFirestore({
        incidentId,
        reviewerUid: user!.uid,
        reviewerId: user!.displayName || user!.email || "Staff Reviewer",
        action,
        notes: reviewNotes,
      }),
    onSuccess: (_data, vars) => {
      toast.success(
        vars.action === "request_info"
          ? "Saved as awaiting info (still open)."
          : vars.action === "escalate"
          ? "Report escalated for follow-up."
          : "Review approved and incident resolved."
      );
      setActiveItem(null);
      setNotes("");
      queryClient.invalidateQueries({ queryKey: ["dashboard-analytics"] });
      queryClient.invalidateQueries({ queryKey: ["insights-data"] });
    },
    onError: (err) => {
      toast.error(formatUserFriendlyError(err, "Failed to save review decision."));
    },
  });

  if (isLoading) return <TableSkeleton rows={4} />;
  if (error) {
    return (
      <ErrorState
        message={error}
        onRetry={() => setRetryCount((n) => n + 1)}
      />
    );
  }

  const queue = allItems.filter((item) => {
    if (priorityFilter !== "all" && item.priority !== priorityFilter) return false;
    if (statusFilter !== "all" && item.status !== statusFilter) return false;
    return true;
  });

  const summary = {
    total: allItems.length,
    urgentHigh: allItems.filter((i) => i.priority === "urgent" || i.priority === "high").length,
    open: allItems.filter(
      (i) =>
        i.status === "pending" ||
        i.status === "in_review" ||
        i.status === "awaiting_info" ||
        i.status === "escalated"
    ).length,
    completed: allItems.filter((i) => i.status === "completed").length,
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-2xl sm:text-[26px] font-bold tracking-tight text-foreground">
          Human Review Queue
        </h2>
        <p className="text-sm text-muted-foreground">
          Live queue of high-urgency, sensitive, or flagged reports awaiting administrator decision.
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <PageCard className="p-5">
          <div className="text-xs font-medium text-muted-foreground">Total Loaded</div>
          <div className="text-[28px] font-bold tabular-nums text-foreground mt-1">
            {summary.total}
          </div>
        </PageCard>
        <PageCard className="p-5">
          <div className="text-xs font-medium text-muted-foreground">Urgent / High</div>
          <div className="text-[28px] font-bold tabular-nums text-[#8F2822] dark:text-[#F09A94] mt-1">
            {summary.urgentHigh}
          </div>
        </PageCard>
        <PageCard className="p-5">
          <div className="text-xs font-medium text-muted-foreground">Open Reviews</div>
          <div className="text-[28px] font-bold tabular-nums text-[#8C5B12] dark:text-[#F2C882] mt-1">
            {summary.open}
          </div>
        </PageCard>
        <PageCard className="p-5">
          <div className="text-xs font-medium text-muted-foreground">Completed</div>
          <div className="text-[28px] font-bold tabular-nums text-[#3A5D46] dark:text-[#B4D8BF] mt-1">
            {summary.completed}
          </div>
        </PageCard>
      </div>

      <PageCard className="p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="w-full sm:w-52">
          <Select value={priorityFilter} onValueChange={setPriorityFilter}>
            <SelectTrigger aria-label="Filter by priority" className="min-h-[44px]">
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

        <div className="w-full sm:w-52">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger aria-label="Filter by status" className="min-h-[44px]">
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
      </PageCard>

      <div className="space-y-4">
        {queue.map((item) => {
          const isActionable = item.status !== "completed";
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
                  </div>
                  <h3 className="text-base font-semibold text-foreground">
                    {formatLabel(item.incidentType)} — {item.location}
                  </h3>
                  <p className="text-sm text-muted-foreground leading-relaxed break-words">
                    {item.descriptionSummary}
                  </p>
                </div>
                <div className="text-xs text-muted-foreground whitespace-nowrap tabular-nums shrink-0">
                  {formatDateTime(item.created_at)}
                </div>
              </div>

              <div className="p-4 rounded-lg bg-muted/40 border border-border space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <AlertTriangle className="h-3.5 w-3.5 text-primary shrink-0" />
                  Why This Needs Review
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">{item.explanation}</p>
                {item.reasons.length > 0 && (
                  <div className="text-[11px] text-foreground/80 pt-1">
                    {item.reasons.join(" · ")}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3 shrink-0" />
                    {item.location}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{item.reviewerId ? `Assigned: ${item.reviewerId}` : "Unassigned"}</span>
                  {item.notes && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="break-words">Notes: {item.notes}</span>
                    </>
                  )}
                </div>

                {isAdmin && isActionable && (
                  <div className="flex flex-wrap gap-2">
                    {(item.status === "pending" || item.status === "awaiting_info") && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={startMutation.isPending}
                        onClick={() => startMutation.mutate(item.incidentId)}
                        className="min-h-[44px] sm:min-h-[36px]"
                      >
                        <Play className="h-3.5 w-3.5" />
                        {item.status === "awaiting_info" ? "Resume Review" : "Start Review"}
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setActiveItem(item);
                        setDecision("approve");
                        setNotes(item.notes || "");
                      }}
                      className="min-h-[44px] sm:min-h-[36px]"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      {item.status === "escalated" ? "Complete Escalated Review" : "Update Decision"}
                    </Button>
                  </div>
                )}
              </div>
            </PageCard>
          );
        })}

        {queue.length === 0 && (
          <PageCard className="p-12 text-center space-y-2">
            <CheckCircle2 className="h-9 w-9 mx-auto text-success" />
            <p className="text-sm font-semibold text-foreground">Review queue is clear</p>
            <p className="text-xs text-muted-foreground">
              No reports match the selected priority or status filters.
            </p>
          </PageCard>
        )}

        {hasMore && (
          <div className="flex justify-center pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setLoadedLimit((prev) => prev + PAGE_STEP)}
              className="min-h-[44px] sm:min-h-[36px]"
            >
              Load More Queue Items
            </Button>
          </div>
        )}
      </div>

      <Dialog open={Boolean(activeItem)} onOpenChange={(open) => !open && setActiveItem(null)}>
        <DialogContent>
          {activeItem && (
            <>
              <DialogHeader>
                <DialogDescription className="font-mono">{activeItem.incidentId}</DialogDescription>
                <DialogTitle>Review Decision</DialogTitle>
              </DialogHeader>
              <div className="p-6 space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="review-decision" className="text-xs font-medium text-foreground">
                    Decision
                  </Label>
                  <Select
                    value={decision}
                    onValueChange={(val) =>
                      setDecision(val as "approve" | "escalate" | "request_info")
                    }
                  >
                    <SelectTrigger id="review-decision" className="min-h-[44px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="approve">Approve &amp; Resolve</SelectItem>
                      <SelectItem value="request_info">Request Info (Keep Open)</SelectItem>
                      <SelectItem value="escalate">Escalate for Further Action</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="review-notes" className="text-xs font-medium text-foreground">
                    Reviewer Notes
                  </Label>
                  <Textarea
                    id="review-notes"
                    rows={4}
                    maxLength={BLUEPRINT_LIMITS.notesMax}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Document verification findings and next steps..."
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setActiveItem(null)}
                    className="min-h-[44px] sm:min-h-[36px]"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    disabled={completeMutation.isPending}
                    onClick={() =>
                      completeMutation.mutate({
                        incidentId: activeItem.incidentId,
                        action: decision,
                        reviewNotes:
                          notes.trim() || `Updated with decision: ${decision.replace("_", " ")}`,
                      })
                    }
                    className="min-h-[44px] sm:min-h-[36px]"
                  >
                    {completeMutation.isPending ? "Saving..." : "Save Decision"}
                  </Button>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
