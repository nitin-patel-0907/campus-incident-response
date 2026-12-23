import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Activity,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  Lock,
  RotateCcw,
  ShieldAlert,
  MapPin,
} from "lucide-react";
import { useAuth } from "@/components/FirebaseProvider";
import {
  FirestoreIncidentRecord,
  fetchIncidentReporterPrivate,
  markIncidentSpamInFirestore,
  reopenIncidentInFirestore,
  resolveIncidentInFirestore,
  subscribeToAllIncidents,
} from "@/lib/firestoreStore";
import { buildIncidentsCsv } from "@/lib/csvExport";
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

export default function AdminPanelPage() {
  const { user, authReady, isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("all");
  const [data, setData] = useState<FirestoreIncidentRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(null);
  const [selectedFallback, setSelectedFallback] = useState<FirestoreIncidentRecord | null>(null);
  const [revealedReporter, setRevealedReporter] = useState<Record<string, unknown> | null>(null);
  const [reporterChecked, setReporterChecked] = useState(false);
  const [revealingReporter, setRevealingReporter] = useState(false);

  useEffect(() => {
    if (!authReady || !isAdmin || !user?.uid) {
      return;
    }

    setIsLoading(true);
    setError(null);

    const unsubscribe = subscribeToAllIncidents(
      statusFilter,
      (rows) => {
        setData(rows);
        setIsLoading(false);
        setError(null);
      },
      (err) => {
        setError(err);
        setIsLoading(false);
      }
    );

    return () => unsubscribe();
  }, [authReady, isAdmin, user?.uid, statusFilter, retryCount]);

  const selectedIncident = selectedIncidentId
    ? data.find((inc) => inc.id === selectedIncidentId) ?? selectedFallback
    : null;

  const openDetail = (inc: FirestoreIncidentRecord) => {
    setSelectedIncidentId(inc.id);
    setSelectedFallback(inc);
    setRevealedReporter(null);
    setReporterChecked(false);
    setRevealingReporter(false);
  };

  const closeDetail = () => {
    setSelectedIncidentId(null);
    setSelectedFallback(null);
    setRevealedReporter(null);
    setReporterChecked(false);
    setRevealingReporter(false);
  };

  const handleRevealReporter = async (incidentId: string) => {
    setRevealingReporter(true);
    try {
      const pii = await fetchIncidentReporterPrivate(incidentId);
      setRevealedReporter(pii);
      setReporterChecked(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load reporter details.");
    } finally {
      setRevealingReporter(false);
    }
  };

  const handleExportCsv = () => {
    const csv = buildIncidentsCsv(data);
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `incidents-${statusFilter}-${dateStamp}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  };

  const invalidateOtherQueries = () => {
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
    onSuccess: (_result, incidentId) => {
      toast.success("Incident marked as resolved.");
      setSelectedFallback((prev) =>
        prev && prev.id === incidentId ? { ...prev, status: "resolved" } : prev
      );
      invalidateOtherQueries();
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
    onSuccess: (_result, incidentId) => {
      toast.success("Incident reopened.");
      setSelectedFallback((prev) =>
        prev && prev.id === incidentId ? { ...prev, status: "unresolved" } : prev
      );
      invalidateOtherQueries();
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
    onSuccess: (_result, incidentId) => {
      toast.success("Incident flagged as spam.");
      setSelectedFallback((prev) =>
        prev && prev.id === incidentId ? { ...prev, status: "spam" } : prev
      );
      invalidateOtherQueries();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to mark as spam.");
    },
  });

  if (!authReady) {
    return <DashboardSkeleton cards={3} />;
  }

  if (!isAdmin) {
    return <Navigate to="/" replace />;
  }

  if (isLoading) {
    return <DashboardSkeleton cards={3} />;
  }

  if (error) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : "Unable to load admin complaints list."}
        onRetry={() => setRetryCount((n) => n + 1)}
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
      label: "Total Records",
      value: totalCount,
      change: "Matching current filter",
      icon: Activity,
      accent: "text-foreground bg-beige border-border",
    },
    {
      label: "Unresolved",
      value: unresolvedCount,
      change: "Awaiting resolution",
      icon: Clock,
      accent:
        "text-[#8C5B12] dark:text-[#F2C882] bg-[#B87A1E]/12 border-[#B87A1E]/25",
    },
    {
      label: "Resolved",
      value: resolvedCount,
      change: "Closed complaints",
      icon: CheckCircle2,
      accent:
        "text-[#3A5D46] dark:text-[#B4D8BF] bg-[#4F7A5D]/12 border-[#4F7A5D]/25",
    },
  ];

  const renderActionButtons = (inc: FirestoreIncidentRecord, stopPropagation = false) => (
    <>
      {inc.status === "unresolved" && (
        <Button
          type="button"
          size="sm"
          disabled={isAnyMutating}
          onClick={(e) => {
            if (stopPropagation) e.stopPropagation();
            resolveMutation.mutate(inc.id);
          }}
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
          onClick={(e) => {
            if (stopPropagation) e.stopPropagation();
            reopenMutation.mutate(inc.id);
          }}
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
          onClick={(e) => {
            if (stopPropagation) e.stopPropagation();
            spamMutation.mutate(inc.id);
          }}
        >
          <ShieldAlert className="h-3.5 w-3.5" />
          Mark as Spam
        </Button>
      )}
    </>
  );

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-2xl sm:text-[26px] font-bold tracking-tight text-foreground">
          Admin Console
        </h2>
        <p className="text-sm text-muted-foreground">
          Real-time incident management console to inspect, export, resolve, reopen, or moderate reports.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <PageCard key={card.label} className="p-5 flex flex-col justify-between gap-3">
              <div className="flex items-start justify-between gap-3">
                <span className="text-xs font-medium text-muted-foreground">
                  {card.label}
                </span>
                <div className={`p-2 rounded-lg border shrink-0 ${card.accent}`}>
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <div>
                <div className="text-[28px] font-bold tabular-nums text-foreground">
                  {card.value}
                </div>
                <div className="text-xs text-muted-foreground mt-1">{card.change}</div>
              </div>
            </PageCard>
          );
        })}
      </div>

      <PageCard className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <span className="text-xs text-muted-foreground">
          Showing <span className="font-semibold text-foreground tabular-nums">{data.length}</span>{" "}
          incident{data.length === 1 ? "" : "s"}
        </span>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
          <div className="w-full sm:w-52">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger aria-label="Filter incidents by status">
                <SelectValue placeholder="All" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="unresolved">Unresolved</SelectItem>
                <SelectItem value="resolved">Resolved</SelectItem>
                <SelectItem value="spam">Spam</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={data.length === 0}
            onClick={handleExportCsv}
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </Button>
        </div>
      </PageCard>

      <PageCard className="overflow-hidden">
        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-left text-xs font-medium text-muted-foreground">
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
                <tr
                  key={inc.id}
                  onClick={() => openDetail(inc)}
                  className="hover:bg-muted/35 transition-colors cursor-pointer"
                >
                  <td className="py-3.5 px-4 max-w-xs">
                    <div className="font-semibold text-foreground">
                      {formatLabel(inc.incidentType)}
                    </div>
                    <div className="text-xs font-mono text-muted-foreground truncate mt-0.5">
                      {inc.id}
                    </div>
                  </td>
                  <td className="py-3.5 px-4">
                    <StatusBadge
                      label={formatLabel(inc.severity)}
                      className={severityBadgeClass(inc.severity)}
                    />
                  </td>
                  <td className="py-3.5 px-4 text-muted-foreground whitespace-nowrap">
                    {inc.location}
                  </td>
                  <td className="py-3.5 px-4 text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                    {formatDateTime(inc.createdAt)}
                  </td>
                  <td className="py-3.5 px-4">
                    <StatusBadge
                      label={formatLabel(inc.status)}
                      className={statusBadgeClass(inc.status)}
                    />
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          openDetail(inc);
                        }}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        View
                      </Button>
                      {renderActionButtons(inc, true)}
                    </div>
                  </td>
                </tr>
              ))}
              {data.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-sm text-muted-foreground">
                    No incidents match the selected status filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-border">
          {data.map((inc) => (
            <div
              key={inc.id}
              onClick={() => openDetail(inc)}
              className="p-4 space-y-3 hover:bg-muted/35 transition-colors cursor-pointer"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold text-sm text-foreground">
                    {formatLabel(inc.incidentType)}
                  </div>
                  <div className="font-mono text-[11px] text-muted-foreground">{inc.id}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  <StatusBadge
                    label={formatLabel(inc.severity)}
                    className={severityBadgeClass(inc.severity)}
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3 w-3 shrink-0" />
                  {inc.location} · {formatShortDate(inc.createdAt)}
                </span>
                <StatusBadge
                  label={formatLabel(inc.status)}
                  className={statusBadgeClass(inc.status)}
                />
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    openDetail(inc);
                  }}
                >
                  <Eye className="h-3.5 w-3.5" />
                  View
                </Button>
                {renderActionButtons(inc, true)}
              </div>
            </div>
          ))}
          {data.length === 0 && (
            <div className="p-10 text-center text-xs text-muted-foreground">
              No incidents match the selected status filter.
            </div>
          )}
        </div>
      </PageCard>

      <Dialog open={Boolean(selectedIncident)} onOpenChange={(open) => !open && closeDetail()}>
        <DialogContent className="max-w-2xl">
          {selectedIncident && (
            <>
              <DialogHeader>
                <DialogDescription className="font-mono">{selectedIncident.id}</DialogDescription>
                <DialogTitle className="text-lg">
                  {formatLabel(selectedIncident.incidentType)} — {selectedIncident.location}
                </DialogTitle>
              </DialogHeader>

              <div className="p-6 overflow-y-auto space-y-5 text-sm">
                <div className="flex flex-wrap gap-2">
                  <StatusBadge
                    label={formatLabel(selectedIncident.severity)}
                    className={severityBadgeClass(selectedIncident.severity)}
                  />
                  <StatusBadge
                    label={formatLabel(selectedIncident.status)}
                    className={statusBadgeClass(selectedIncident.status)}
                  />
                  <StatusBadge
                    label={selectedIncident.anonymous ? "Anonymous" : "Identified"}
                    className="bg-muted text-foreground border-border"
                  />
                  <StatusBadge
                    label={selectedIncident.source === "gemini" ? "Gemini AI" : "Heuristic Fallback"}
                    className={
                      selectedIncident.source === "gemini"
                        ? "bg-primary/12 text-primary border-primary/28"
                        : "bg-beige text-beige-foreground border-border"
                    }
                  />
                  {typeof selectedIncident.confidenceScore === "number" && (
                    <StatusBadge
                      label={`Confidence: ${Math.round(selectedIncident.confidenceScore)}%`}
                      className="bg-muted text-foreground border-border tabular-nums"
                    />
                  )}
                </div>

                <div>
                  <div className="text-xs font-semibold text-muted-foreground mb-1.5">
                    Report Description
                  </div>
                  <p className="p-3.5 rounded-lg bg-muted/40 border border-border leading-relaxed whitespace-pre-wrap">
                    {selectedIncident.description}
                  </p>
                </div>

                {selectedIncident.reviewExplanation && (
                  <div>
                    <div className="text-xs font-semibold text-muted-foreground mb-1.5">
                      Review Explanation
                    </div>
                    <p className="p-3.5 rounded-lg bg-muted/40 border border-border leading-relaxed">
                      {selectedIncident.reviewExplanation}
                    </p>
                  </div>
                )}

                {selectedIncident.immediateActions.length > 0 && (
                  <div>
                    <div className="text-xs font-semibold text-muted-foreground mb-1.5">
                      Immediate Actions
                    </div>
                    <ul className="divide-y divide-border rounded-lg bg-muted/35 border border-border px-3.5 text-xs">
                      {selectedIncident.immediateActions.map((action, idx) => (
                        <li key={idx} className="py-2 text-foreground/90">
                          {action}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {!selectedIncident.anonymous && (
                  <div className="space-y-2">
                    {!reporterChecked ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={revealingReporter}
                        onClick={() => void handleRevealReporter(selectedIncident.id)}
                      >
                        <Lock className="h-3.5 w-3.5 text-primary" />
                        {revealingReporter ? "Loading Reporter Info..." : "Reveal Reporter Info"}
                      </Button>
                    ) : revealedReporter ? (
                      <div className="p-3.5 rounded-lg bg-beige/45 border border-border space-y-1 text-xs">
                        <div className="flex items-center gap-1.5 font-semibold text-foreground">
                          <Lock className="h-3.5 w-3.5 text-primary" />
                          Protected Reporter Details
                        </div>
                        <p>
                          <strong>Name:</strong> {String(revealedReporter.reporterName || "")} ·{" "}
                          <strong>Role:</strong> {formatLabel(String(revealedReporter.reporterRole || ""))}
                        </p>
                        {Boolean(revealedReporter.universityId) && (
                          <p>
                            <strong>University ID:</strong> {String(revealedReporter.universityId)}
                          </p>
                        )}
                        {Boolean(revealedReporter.contact) && (
                          <p>
                            <strong>Contact:</strong> {String(revealedReporter.contact)}
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="p-3 rounded-lg bg-muted/40 border border-border text-xs text-muted-foreground">
                        No private reporter record found for this incident.
                      </div>
                    )}
                  </div>
                )}

                <div className="pt-4 border-t border-border flex flex-wrap justify-end gap-2">
                  {renderActionButtons(selectedIncident, false)}
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
