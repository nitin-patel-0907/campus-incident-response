import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Search, CheckCircle2, ShieldAlert, Eye, Lock } from "lucide-react";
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
  const [privateReporter, setPrivateReporter] = useState<Record<string, unknown> | null>(null);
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

  if (isLoading) return <TableSkeleton rows={6} />;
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
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by ID, location, type, or description..."
              className="pl-9"
            />
          </div>
          <div className="md:col-span-3">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger>
                <SelectValue placeholder="All Statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="resolved">Resolved</SelectItem>
                <SelectItem value="unresolved">Unresolved</SelectItem>
                <SelectItem value="spam">Spam</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="md:col-span-3">
            <Select value={severityFilter} onValueChange={setSeverityFilter}>
              <SelectTrigger>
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
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void openInspect(inc)}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Inspect
                    </Button>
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
                  {selected.source && (
                    <StatusBadge
                      label={selected.source === "gemini" ? "Gemini AI" : "Heuristic Fallback"}
                      className={
                        selected.source === "gemini"
                          ? "bg-primary/15 text-primary border-primary/30"
                          : "bg-muted text-muted-foreground border-border"
                      }
                    />
                  )}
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
                      <strong>Name:</strong> {String(privateReporter.reporterName || "")} •{" "}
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
                  <div className="pt-3 border-t border-border space-y-3">
                    <Label
                      htmlFor="resolution-feedback"
                      className="uppercase tracking-wide text-muted-foreground"
                    >
                      Administrative Resolution Feedback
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
    </div>
  );
}
