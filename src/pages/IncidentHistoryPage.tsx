import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Search, CheckCircle2, ShieldAlert, Eye, X, Lock } from "lucide-react";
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

export default function IncidentHistoryPage() {
  const { user, isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("all");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<FirestoreIncidentRecord | null>(null);
  const [privateReporter, setPrivateReporter] = useState<Record<string, any> | null>(null);
  const [resolutionFeedback, setResolutionFeedback] = useState("");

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

  const openInspect = async (inc: FirestoreIncidentRecord) => {
    setSelected(inc);
    setResolutionFeedback("");
    setPrivateReporter(null);
    if (!inc.anonymous) {
      const pii = await fetchIncidentReporterPrivate(inc.id).catch(() => null);
      setPrivateReporter(pii);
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
      toast.success("Incident resolved and logged in Firestore.");
      setSelected(null);
      setResolutionFeedback("");
      queryClient.invalidateQueries({ queryKey: ["incident-history"] });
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
      queryClient.invalidateQueries({ queryKey: ["dashboard-analytics"] });
      queryClient.invalidateQueries({ queryKey: ["insights-data"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to mark as spam.");
    },
  });

  if (isLoading) return <LoadingState message="Loading incident history..." />;
  if (error) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : "Unable to load history."}
        onRetry={() => refetch()}
      />
    );
  }

  const term = search.trim().toLowerCase();
  const filtered = data.filter((inc) => {
    if (!term) return true;
    return (
      inc.id.toLowerCase().includes(term) ||
      inc.description.toLowerCase().includes(term) ||
      inc.location.toLowerCase().includes(term) ||
      inc.incidentType.toLowerCase().includes(term)
    );
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold">Incident History</h2>
        <p className="text-sm text-muted-foreground mt-1">
          {isAdmin
            ? "Admin view: inspect, resolve, or moderate all stored campus incident reports."
            : "Member view: inspect your own submitted incident reports."}
        </p>
      </div>

      <PageCard className="p-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6 relative">
            <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by ID, location, type, or description..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <div className="md:col-span-3">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="all">All Statuses</option>
              <option value="resolved">Resolved</option>
              <option value="unresolved">Unresolved</option>
              <option value="spam">Spam</option>
            </select>
          </div>
          <div className="md:col-span-3">
            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="all">All Severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>
        </div>
      </PageCard>

      <PageCard className="overflow-hidden">
        <div className="px-5 py-3.5 border-b border-border text-xs text-muted-foreground">
          Showing <span className="font-semibold text-foreground">{filtered.length}</span> of{" "}
          {data.length} stored records
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-left text-xs uppercase tracking-wider text-muted-foreground">
                <th className="py-3 px-4">ID</th>
                <th className="py-3 px-4">Summary</th>
                <th className="py-3 px-4">Location</th>
                <th className="py-3 px-4">Severity</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Score</th>
                <th className="py-3 px-4">Reported</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((inc) => (
                <tr key={inc.id} className="hover:bg-muted/30 transition-colors">
                  <td className="py-3 px-4 font-mono text-xs whitespace-nowrap">{inc.id}</td>
                  <td className="py-3 px-4 max-w-xs">
                    <div className="font-medium">{formatLabel(inc.incidentType)}</div>
                    <div className="text-xs text-muted-foreground truncate">{inc.description}</div>
                  </td>
                  <td className="py-3 px-4 text-muted-foreground whitespace-nowrap">
                    {inc.location}
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge
                      label={formatLabel(inc.severity)}
                      className={severityBadgeClass(inc.severity)}
                    />
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge
                      label={formatLabel(inc.status)}
                      className={statusBadgeClass(inc.status)}
                    />
                  </td>
                  <td className="py-3 px-4 font-medium">{Math.round(inc.confidenceScore)}%</td>
                  <td className="py-3 px-4 text-xs text-muted-foreground whitespace-nowrap">
                    {formatDateTime(inc.createdAt)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => void openInspect(inc)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border hover:bg-muted text-xs font-medium"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Inspect
                    </button>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-muted-foreground">
                    No matching incidents found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </PageCard>

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60">
          <div className="bg-card text-card-foreground border border-border rounded-xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-border flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-mono text-muted-foreground">{selected.id}</div>
                <h3 className="text-lg font-semibold mt-0.5">
                  {formatLabel(selected.incidentType)} — {selected.location}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="p-1.5 rounded-md hover:bg-muted text-muted-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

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
                <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">
                  Report Description
                </div>
                <p className="p-3.5 rounded-lg bg-muted/40 border border-border leading-relaxed">
                  {selected.description}
                </p>
              </div>

              {privateReporter && (
                <div className="p-3.5 rounded-lg bg-primary/5 border border-primary/25 space-y-1 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-primary">
                    <Lock className="h-3.5 w-3.5" />
                    Protected Reporter Details (/private subcollection)
                  </div>
                  <p>
                    <strong>Name:</strong> {privateReporter.reporterName} • <strong>Role:</strong>{" "}
                    {formatLabel(privateReporter.reporterRole)}
                  </p>
                  {privateReporter.universityId && (
                    <p>
                      <strong>University ID:</strong> {privateReporter.universityId}
                    </p>
                  )}
                  {privateReporter.contact && (
                    <p>
                      <strong>Contact:</strong> {privateReporter.contact}
                    </p>
                  )}
                </div>
              )}

              {selected.resolutionFeedback && (
                <div className="p-3.5 rounded-lg bg-success/10 border border-success/30 text-xs">
                  <div className="font-semibold text-emerald-700 dark:text-emerald-400 mb-1">
                    Resolution Record
                  </div>
                  <p>
                    Resolved by <strong>{selected.resolvedBy || "Admin"}</strong>{" "}
                    {selected.resolvedAt ? `on ${formatDateTime(selected.resolvedAt)}` : ""}
                  </p>
                  <p className="mt-1">{selected.resolutionFeedback}</p>
                </div>
              )}

              {isAdmin && selected.status !== "resolved" && selected.status !== "spam" && (
                <div className="pt-2 border-t border-border space-y-3">
                  <label className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Administrative Resolution Feedback
                  </label>
                  <textarea
                    rows={3}
                    maxLength={BLUEPRINT_LIMITS.resolutionFeedbackMax}
                    value={resolutionFeedback}
                    onChange={(e) => setResolutionFeedback(e.target.value)}
                    placeholder="Enter verification notes or closure actions..."
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                  <div className="flex flex-wrap gap-2 justify-end">
                    <button
                      type="button"
                      disabled={spamMutation.isPending}
                      onClick={() => spamMutation.mutate(selected.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-destructive/40 text-destructive hover:bg-destructive/10 text-xs font-medium"
                    >
                      <ShieldAlert className="h-4 w-4" />
                      Mark as Spam
                    </button>
                    <button
                      type="button"
                      disabled={resolveMutation.isPending}
                      onClick={() =>
                        resolveMutation.mutate({
                          id: selected.id,
                          feedback:
                            resolutionFeedback.trim() ||
                            "Incident resolved after administrative verification.",
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:opacity-90"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {resolveMutation.isPending ? "Saving..." : "Resolve Incident"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
