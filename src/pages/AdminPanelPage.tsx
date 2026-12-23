import { useState } from "react";
import { Navigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Activity,
  CheckCircle2,
  Clock,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import { useAuth } from "@/components/FirebaseProvider";
import {
  fetchIncidents,
  markIncidentSpamInFirestore,
  reopenIncidentInFirestore,
  resolveIncidentInFirestore,
} from "@/lib/firestoreStore";
import {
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
import {
  formatDateTime,
  formatLabel,
  severityBadgeClass,
  statusBadgeClass,
} from "@/lib/utils";

export default function AdminPanelPage() {
  const { user, authReady, isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("all");

  const { data = [], isLoading, error, refetch } = useQuery({
    queryKey: ["admin-panel", statusFilter],
    enabled: Boolean(authReady && isAdmin && user?.uid),
    queryFn: () =>
      fetchIncidents({
        uid: user!.uid,
        isAdmin: true,
        statusFilter,
        limitCount: 100,
      }),
  });

  const invalidateAdminQueries = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-panel"] });
    queryClient.invalidateQueries({ queryKey: ["incident-history"] });
    queryClient.invalidateQueries({ queryKey: ["dashboard-analytics"] });
    queryClient.invalidateQueries({ queryKey: ["review-queue"] });
    queryClient.invalidateQueries({ queryKey: ["insights-data"] });
  };

  const resolveMutation = useMutation({
    mutationFn: (incidentId: string) =>
      resolveIncidentInFirestore({
        incidentId,
        uid: user!.uid,
        resolvedBy: user!.displayName || user!.email || "Campus Safety Admin",
        feedback: "Marked resolved from Admin Panel.",
      }),
    onSuccess: () => {
      toast.success("Incident marked as resolved and logged in Firestore.");
      invalidateAdminQueries();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to resolve incident.");
    },
  });

  const reopenMutation = useMutation({
    mutationFn: (incidentId: string) =>
      reopenIncidentInFirestore({
        incidentId,
        reopenedBy: user!.displayName || user!.email || "Campus Safety Admin",
      }),
    onSuccess: () => {
      toast.success("Incident reopened and logged in Firestore.");
      invalidateAdminQueries();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to reopen incident.");
    },
  });

  const spamMutation = useMutation({
    mutationFn: (incidentId: string) =>
      markIncidentSpamInFirestore({
        incidentId,
        uid: user!.uid,
        reason: "Marked as spam from Admin Panel",
      }),
    onSuccess: () => {
      toast.success("Incident flagged as spam.");
      invalidateAdminQueries();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to mark as spam.");
    },
  });

  if (!authReady) {
    return <DashboardSkeleton cards={4} />;
  }

  if (!isAdmin) {
    return <Navigate to="/" replace />;
  }

  if (isLoading) {
    return <DashboardSkeleton cards={4} />;
  }

  if (error) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : "Unable to load admin complaints list."}
        onRetry={() => refetch()}
      />
    );
  }

  const totalCount = data.length;
  const unresolvedCount = data.filter((inc) => inc.status === "unresolved").length;
  const resolvedCount = data.filter((inc) => inc.status === "resolved").length;

  const isAnyMutating =
    resolveMutation.isPending || reopenMutation.isPending || spamMutation.isPending;

  const statCards = [
    {
      label: "Total",
      value: totalCount,
      change: "Matching current filter",
      icon: Activity,
      accent: "text-primary bg-primary/10 border-primary/20",
    },
    {
      label: "Unresolved",
      value: unresolvedCount,
      change: "Awaiting resolution",
      icon: Clock,
      accent: "text-amber-600 dark:text-amber-400 bg-warning/10 border-warning/20",
    },
    {
      label: "Resolved",
      value: resolvedCount,
      change: "Closed complaints",
      icon: CheckCircle2,
      accent: "text-emerald-600 dark:text-emerald-400 bg-success/10 border-success/20",
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold">Admin Panel</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Centralized admin view to resolve, reopen, or moderate campus incident complaints.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <PageCard key={card.label} className="p-5 flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-3">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  {card.label}
                </span>
                <div className={`p-2 rounded-lg border ${card.accent}`}>
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <div>
                <div className="text-2xl font-bold font-sora">{card.value}</div>
                <div className="text-xs text-muted-foreground mt-1">{card.change}</div>
              </div>
            </PageCard>
          );
        })}
      </div>

      <PageCard className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <span className="text-xs text-muted-foreground">
          Showing <span className="font-semibold text-foreground">{data.length}</span> incident
          {data.length === 1 ? "" : "s"}
        </span>
        <div className="w-full sm:w-52">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger aria-label="Filter incidents by status">
              <SelectValue placeholder="All" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              <SelectItem value="unresolved">Unresolved</SelectItem>
              <SelectItem value="resolved">Resolved</SelectItem>
              <SelectItem value="spam">Spam</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </PageCard>

      <PageCard className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-left text-xs uppercase tracking-wider text-muted-foreground">
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Severity</th>
                <th className="py-3 px-4">Location</th>
                <th className="py-3 px-4">Reported</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.map((inc) => (
                <tr key={inc.id} className="hover:bg-muted/30 transition-colors">
                  <td className="py-3 px-4 max-w-xs">
                    <div className="font-medium">{formatLabel(inc.incidentType)}</div>
                    <div className="text-xs font-mono text-muted-foreground truncate">{inc.id}</div>
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge
                      label={formatLabel(inc.severity)}
                      className={severityBadgeClass(inc.severity)}
                    />
                  </td>
                  <td className="py-3 px-4 text-muted-foreground whitespace-nowrap">
                    {inc.location}
                  </td>
                  <td className="py-3 px-4 text-xs text-muted-foreground whitespace-nowrap">
                    {formatDateTime(inc.createdAt)}
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge
                      label={formatLabel(inc.status)}
                      className={statusBadgeClass(inc.status)}
                    />
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-2">
                      {inc.status === "unresolved" && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={isAnyMutating}
                          onClick={() => resolveMutation.mutate(inc.id)}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Mark Resolved
                        </Button>
                      )}
                      {inc.status === "resolved" && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isAnyMutating}
                          onClick={() => reopenMutation.mutate(inc.id)}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Reopen
                        </Button>
                      )}
                      {inc.status !== "spam" && (
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          disabled={isAnyMutating}
                          onClick={() => spamMutation.mutate(inc.id)}
                        >
                          <ShieldAlert className="h-3.5 w-3.5" />
                          Mark as Spam
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {data.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-muted-foreground">
                    No incidents match the selected status filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </PageCard>
    </div>
  );
}
