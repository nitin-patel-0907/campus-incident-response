import { useState } from "react";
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

export default function IncidentHistoryPage() {
  const { user, isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("all");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "severity" | "confidence">("newest");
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
      toast.success("Incident resolved and logged.");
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
          : "Awaiting Resolution",
      detail:
        inc.status === "resolved"
          ? `${inc.resolvedBy || "Administrator"}${inc.resolvedAt ? ` · ${formatDateTime(inc.resolvedAt)}` : ""}`
          : inc.status === "spam"
          ? inc.spamReason || "Moderated during review"
          : "Active in campus safety tracking",
      done: inc.status === "resolved" || inc.status === "spam",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-2xl sm:text-[26px] font-bold tracking-tight text-foreground">
          Incident History & Tracking
        </h2>
        <p className="text-sm text-muted-foreground">
          {isAdmin
            ? "Administrator view: search, filter, inspect, and resolve all campus safety records."
            : "Member view: search and monitor the status of your submitted incident reports."}
        </p>
      </div>

      {/* Filters & Search Toolbar */}
      <PageCard className="p-4 space-y-3">
        <div className="relative">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by incident ID, location, category, or description..."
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
              <SelectItem value="spam">Spam</SelectItem>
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
              <SelectItem value="confidence">Sort: Lowest Confidence</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </PageCard>

      <PageCard className="overflow-hidden">
        <div className="px-5 py-3.5 border-b border-border flex items-center justify-between text-xs text-muted-foreground">
          <span>
            Showing <span className="font-semibold text-foreground tabular-nums">{filtered.length}</span>{" "}
            of <span className="tabular-nums">{data.length}</span> stored records
          </span>
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                <th className="py-3 px-4">ID</th>
                <th className="py-3 px-4">Summary</th>
                <th className="py-3 px-4">Location</th>
                <th className="py-3 px-4">Severity</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Confidence</th>
                <th className="py-3 px-4 text-right">Reported</th>
                <th className="py-3 px-4 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((inc) => (
                <tr
                  key={inc.id}
                  onClick={() => void openInspect(inc)}
                  className="hover:bg-muted/35 transition-colors cursor-pointer"
                >
                  <td className="py-3.5 px-4 font-mono text-xs text-muted-foreground whitespace-nowrap">
                    {inc.id}
                  </td>
                  <td className="py-3.5 px-4 max-w-xs">
                    <div className="font-semibold text-foreground">
                      {formatLabel(inc.incidentType)}
                    </div>
                    <div className="text-xs text-muted-foreground truncate mt-0.5">
                      {inc.description}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-muted-foreground whitespace-nowrap">
                    {inc.location}
                  </td>
                  <td className="py-3.5 px-4">
                    <StatusBadge
                      label={formatLabel(inc.severity)}
                      className={severityBadgeClass(inc.severity)}
                    />
                  </td>
                  <td className="py-3.5 px-4">
                    <StatusBadge
                      label={formatLabel(inc.status)}
                      className={statusBadgeClass(inc.status)}
                    />
                  </td>
                  <td className="py-3.5 px-4 text-right font-medium tabular-nums">
                    {Math.round(inc.confidenceScore)}%
                  </td>
                  <td className="py-3.5 px-4 text-right text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                    {formatDateTime(inc.createdAt)}
                  </td>
                  <td className="py-3.5 px-4 text-right">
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
                      Inspect
                    </Button>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-12 text-center">
                    <FileText className="h-8 w-8 mx-auto text-muted-foreground/50 mb-2" />
                    <p className="text-sm font-medium text-foreground">No matching incidents</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Try adjusting your search query or filters.
                    </p>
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
            <div className="p-10 text-center text-xs text-muted-foreground">
              No matching incidents found.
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
                  {selected.source && (
                    <StatusBadge
                      label={selected.source === "gemini" ? "Gemini AI" : "Heuristic Fallback"}
                      className={
                        selected.source === "gemini"
                          ? "bg-primary/12 text-primary border-primary/28"
                          : "bg-beige text-beige-foreground border-border"
                      }
                    />
                  )}
                  <StatusBadge
                    label={`Confidence: ${Math.round(selected.confidenceScore)}%`}
                    className="bg-muted text-foreground border-border tabular-nums"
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
                      Resolved by <strong>{selected.resolvedBy || "Admin"}</strong>{" "}
                      {selected.resolvedAt ? `on ${formatDateTime(selected.resolvedAt)}` : ""}
                    </p>
                    <p className="mt-1">{selected.resolutionFeedback}</p>
                  </div>
                )}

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
    </div>
  );
}
