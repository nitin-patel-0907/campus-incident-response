import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { UserCheck, Play, CheckCircle2, AlertTriangle, MapPin } from "lucide-react";
import { useAuth } from "@/components/FirebaseProvider";
import {
  FirestoreReviewItem,
  completeReviewInFirestore,
  fetchReviewQueue,
  startReviewInFirestore,
} from "@/lib/firestoreStore";
import { BLUEPRINT_LIMITS } from "@/lib/incidentEngine";
import {
  ErrorState,
  PageCard,
  StatusBadge,
  TableSkeleton,
} from "@/components/DashboardPrimitives";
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
  severityBadgeClass,
  statusBadgeClass,
} from "@/lib/utils";

export default function HumanReviewPage() {
  const { user, isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [activeItem, setActiveItem] = useState<FirestoreReviewItem | null>(null);
  const [decision, setDecision] = useState<"approve" | "escalate" | "request_info">("approve");
  const [notes, setNotes] = useState("");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["review-queue", user?.uid, isAdmin, priorityFilter, statusFilter],
    enabled: Boolean(user?.uid),
    queryFn: () =>
      fetchReviewQueue({
        uid: user!.uid,
        isAdmin,
        priorityFilter,
        statusFilter,
      }),
  });

  const startMutation = useMutation({
    mutationFn: (incidentId: string) =>
      startReviewInFirestore({
        incidentId,
        reviewerUid: user!.uid,
        reviewerId: user!.displayName || user!.email || "Staff Reviewer",
      }),
    onSuccess: () => {
      toast.success("Review marked in progress.");
      queryClient.invalidateQueries({ queryKey: ["review-queue"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to start review.");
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
    onSuccess: () => {
      toast.success("Review decision saved.");
      setActiveItem(null);
      setNotes("");
      queryClient.invalidateQueries({ queryKey: ["review-queue"] });
      queryClient.invalidateQueries({ queryKey: ["incident-history"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-analytics"] });
      queryClient.invalidateQueries({ queryKey: ["insights-data"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to complete review.");
    },
  });

  if (isLoading) return <TableSkeleton rows={4} />;
  if (error || !data) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : "Review queue unavailable."}
        onRetry={() => refetch()}
      />
    );
  }

  const { queue, summary } = data;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-2xl sm:text-[26px] font-bold tracking-tight text-foreground">
          Human Review Queue
        </h2>
        <p className="text-sm text-muted-foreground">
          Verify high-severity, sensitive, or flagged reports before final resolution.
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <PageCard className="p-5">
          <div className="text-xs font-medium text-muted-foreground">Total in Queue</div>
          <div className="text-[28px] font-bold tabular-nums text-foreground mt-1">
            {summary?.total ?? 0}
          </div>
        </PageCard>
        <PageCard className="p-5">
          <div className="text-xs font-medium text-muted-foreground">Urgent / High</div>
          <div className="text-[28px] font-bold tabular-nums text-[#8F2822] dark:text-[#F09A94] mt-1">
            {(summary?.urgent ?? 0) + (summary?.high ?? 0)}
          </div>
        </PageCard>
        <PageCard className="p-5">
          <div className="text-xs font-medium text-muted-foreground">Pending Review</div>
          <div className="text-[28px] font-bold tabular-nums text-[#8C5B12] dark:text-[#F2C882] mt-1">
            {summary?.pending ?? 0}
          </div>
        </PageCard>
        <PageCard className="p-5">
          <div className="text-xs font-medium text-muted-foreground">Completed</div>
          <div className="text-[28px] font-bold tabular-nums text-[#3A5D46] dark:text-[#B4D8BF] mt-1">
            {summary?.completed ?? 0}
          </div>
        </PageCard>
      </div>

      <PageCard className="p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="w-full sm:w-52">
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

        <div className="w-full sm:w-52">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger aria-label="Filter by status">
              <SelectValue placeholder="All Statuses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="in_review">In Review</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="escalated">Escalated</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </PageCard>

      <div className="space-y-4">
        {queue.map((item) => (
          <PageCard
            key={item.incidentId}
            className="p-5 sm:p-6 space-y-4 hover:shadow-card-hover transition-shadow"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-muted-foreground">{item.incidentId}</span>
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
                <p className="text-sm text-muted-foreground leading-relaxed">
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
                Escalation Summary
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
                    <span>Notes: {item.notes}</span>
                  </>
                )}
              </div>

              {isAdmin && (
                <div className="flex flex-wrap gap-2">
                  {item.status === "pending" && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={startMutation.isPending}
                      onClick={() => startMutation.mutate(item.incidentId)}
                    >
                      <Play className="h-3.5 w-3.5" />
                      Start Review
                    </Button>
                  )}
                  {(item.status === "pending" || item.status === "in_review") && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setActiveItem(item);
                        setDecision("approve");
                        setNotes("");
                      }}
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      Complete Review
                    </Button>
                  )}
                </div>
              )}
            </div>
          </PageCard>
        ))}

        {queue.length === 0 && (
          <PageCard className="p-12 text-center space-y-2">
            <CheckCircle2 className="h-9 w-9 mx-auto text-success" />
            <p className="text-sm font-semibold text-foreground">Review queue is clear</p>
            <p className="text-xs text-muted-foreground">
              No incidents match the selected priority or status filters.
            </p>
          </PageCard>
        )}
      </div>

      <Dialog open={Boolean(activeItem)} onOpenChange={(open) => !open && setActiveItem(null)}>
        <DialogContent>
          {activeItem && (
            <>
              <DialogHeader>
                <DialogDescription className="font-mono">{activeItem.incidentId}</DialogDescription>
                <DialogTitle>Complete Review Decision</DialogTitle>
              </DialogHeader>
              <div className="p-6 space-y-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Review Decision</Label>
                  <Select
                    value={decision}
                    onValueChange={(val) =>
                      setDecision(val as "approve" | "escalate" | "request_info")
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="approve">Approve & Resolve</SelectItem>
                      <SelectItem value="escalate">Escalate to Administration</SelectItem>
                      <SelectItem value="request_info">Request Additional Details</SelectItem>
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
                    placeholder="Document verification findings and justification..."
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setActiveItem(null)}>
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    disabled={completeMutation.isPending}
                    onClick={() =>
                      completeMutation.mutate({
                        incidentId: activeItem.incidentId,
                        action: decision,
                        reviewNotes: notes.trim() || `Completed with decision: ${decision}`,
                      })
                    }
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
