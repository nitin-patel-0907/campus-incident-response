import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  UserCheck,
  Play,
  CheckCircle2,
  AlertTriangle,
  X,
} from "lucide-react";
import apiClient from "@/lib/api";
import {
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

export default function HumanReviewPage() {
  const queryClient = useQueryClient();
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [activeItem, setActiveItem] = useState<any | null>(null);
  const [decision, setDecision] = useState("approve");
  const [notes, setNotes] = useState("");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["review-queue", priorityFilter, statusFilter],
    queryFn: () =>
      apiClient.getReviewQueue(
        priorityFilter === "all" ? undefined : priorityFilter,
        statusFilter === "all" ? undefined : statusFilter
      ),
  });

  const startMutation = useMutation({
    mutationFn: (incidentId: string) =>
      apiClient.startReview(incidentId, "Campus Safety Reviewer"),
    onSuccess: (res) => {
      toast.success(`Review started for ${res.review_entry.incident_id}.`);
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
      action: string;
      reviewNotes: string;
    }) => apiClient.completeReview(incidentId, action, reviewNotes, []),
    onSuccess: () => {
      toast.success("Review decision saved.");
      setActiveItem(null);
      setNotes("");
      queryClient.invalidateQueries({ queryKey: ["review-queue"] });
      queryClient.invalidateQueries({ queryKey: ["incident-history"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-analytics"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to complete review.");
    },
  });

  if (isLoading) return <LoadingState message="Loading human review queue..." />;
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
      <div>
        <h2 className="text-2xl font-bold">Human-in-the-Loop Review Queue</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Verify elevated severity, sensitive harassment, and flagged media reports before closure.
        </p>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <PageCard className="p-4">
          <div className="text-xs text-muted-foreground uppercase tracking-wide">Total Items</div>
          <div className="text-2xl font-bold font-sora mt-1">{summary?.total ?? 0}</div>
        </PageCard>
        <PageCard className="p-4">
          <div className="text-xs text-muted-foreground uppercase tracking-wide">Urgent / High</div>
          <div className="text-2xl font-bold font-sora text-destructive mt-1">
            {(summary?.urgent ?? 0) + (summary?.high ?? 0)}
          </div>
        </PageCard>
        <PageCard className="p-4">
          <div className="text-xs text-muted-foreground uppercase tracking-wide">Pending</div>
          <div className="text-2xl font-bold font-sora text-amber-600 dark:text-amber-400 mt-1">
            {summary?.pending ?? 0}
          </div>
        </PageCard>
        <PageCard className="p-4">
          <div className="text-xs text-muted-foreground uppercase tracking-wide">Completed</div>
          <div className="text-2xl font-bold font-sora text-emerald-600 dark:text-emerald-400 mt-1">
            {summary?.completed ?? 0}
          </div>
        </PageCard>
      </div>

      {/* Filters */}
      <PageCard className="p-4 flex flex-wrap gap-3">
        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="all">All Priorities</option>
          <option value="urgent">Urgent</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="all">All Statuses</option>
          <option value="pending">Pending</option>
          <option value="in_review">In Review</option>
          <option value="completed">Completed</option>
          <option value="escalated">Escalated</option>
        </select>
      </PageCard>

      {/* Queue list */}
      <div className="space-y-4">
        {queue.map((item) => (
          <PageCard key={item.incident_id} className="p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-muted-foreground">
                    {item.incident_id}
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
                <h3 className="text-base font-semibold">
                  {formatLabel(item.incident_data?.incident_type)} at{" "}
                  {item.incident_data?.location || "Campus"}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {item.incident_data?.description}
                </p>
              </div>
              <div className="text-xs text-muted-foreground whitespace-nowrap">
                {formatDateTime(item.created_at)}
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-muted/40 border border-border space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
                Escalation Reasons
              </div>
              <p className="text-xs text-muted-foreground">{item.explanation}</p>
              {Array.isArray(item.reasons) && item.reasons.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {item.reasons.map((r: string, i: number) => (
                    <span
                      key={i}
                      className="px-2 py-0.5 rounded bg-background border border-border text-[11px]"
                    >
                      {r}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-muted-foreground">
                {item.reviewer_id
                  ? `Assigned to: ${item.reviewer_id}`
                  : "Unassigned"}
                {item.notes ? ` • Notes: ${item.notes}` : ""}
              </div>

              <div className="flex gap-2">
                {item.status === "pending" && (
                  <button
                    type="button"
                    disabled={startMutation.isPending}
                    onClick={() => startMutation.mutate(item.incident_id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Start Review
                  </button>
                )}
                {(item.status === "pending" || item.status === "in_review") && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveItem(item);
                      setDecision("approve");
                      setNotes("");
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:opacity-90"
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    Complete Review
                  </button>
                )}
              </div>
            </div>
          </PageCard>
        ))}

        {queue.length === 0 && (
          <PageCard className="p-10 text-center text-muted-foreground">
            <CheckCircle2 className="h-10 w-10 mx-auto mb-2 text-emerald-500/70" />
            <p className="text-sm">No incidents match the current review queue filter.</p>
          </PageCard>
        )}
      </div>

      {/* Complete Review Modal */}
      {activeItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60">
          <div className="bg-card text-card-foreground border border-border rounded-xl shadow-2xl max-w-lg w-full overflow-hidden">
            <div className="px-6 py-4 border-b border-border flex items-center justify-between">
              <h3 className="text-base font-semibold">
                Complete Review: {activeItem.incident_id}
              </h3>
              <button
                type="button"
                onClick={() => setActiveItem(null)}
                className="p-1 rounded hover:bg-muted text-muted-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                  Review Decision
                </label>
                <select
                  value={decision}
                  onChange={(e) => setDecision(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="approve">Approve & Resolve</option>
                  <option value="escalate">Escalate to Administration</option>
                  <option value="request_info">Request Additional Details</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                  Reviewer Notes
                </label>
                <textarea
                  rows={4}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Document verification findings and justification..."
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActiveItem(null)}
                  className="px-3.5 py-2 rounded-lg border border-border text-sm hover:bg-muted"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={completeMutation.isPending}
                  onClick={() =>
                    completeMutation.mutate({
                      incidentId: activeItem.incident_id,
                      action: decision,
                      reviewNotes: notes.trim() || `Completed with decision: ${decision}`,
                    })
                  }
                  className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90"
                >
                  {completeMutation.isPending ? "Saving..." : "Save Decision"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
