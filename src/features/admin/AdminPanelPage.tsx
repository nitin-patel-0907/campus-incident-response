import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Filter,
  FilterX,
  LineChart,
  RefreshCw,
  Search,
  ShieldAlert,
  Timer,
  UserCheck,
} from "lucide-react";
import { useAuth } from "@/features/auth/FirebaseProvider";
import {
  escalateIncidentInFirestore,
  fetchAdminKpiCounts,
  fetchAllMatchingIncidents,
  fetchIncidentReporterPrivate,
  markIncidentSpamInFirestore,
  reopenIncidentInFirestore,
  resolveIncidentInFirestore,
} from "@/lib/firebase/incidentRepository";
import { deleteSingleComplaintInFirestore } from "@/lib/firebase/adminMaintenance";
import type {
  AdminKpiCounts,
  FirestoreIncidentRecord,
  IncidentQueryFilters,
} from "@/lib/firebase/types";
import { CAMPUS_LOCATIONS } from "@/lib/config/campusConfig";
import { FILTER_CATEGORY_OPTIONS } from "@/lib/validation/incidentEngine";
import { buildIncidentsCsv } from "@/lib/utils/csvExport";
import {
  AdminComplaintDrawer,
  type DrawerActionType,
} from "@/features/admin/AdminComplaintDrawer";
import { DangerZoneSection } from "@/features/admin/DangerZoneSection";
import {
  DashboardSkeleton,
  ErrorState,
  PageCard,
  StatusBadge,
} from "@/components/shared/DashboardPrimitives";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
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
  computeMedian,
  formatDateTime,
  formatDurationMinutes,
  formatLabel,
  formatUserFriendlyError,
  severityBadgeClass,
} from "@/lib/utils/cn";

const InsightsPage = lazy(() => import("@/features/analytics/InsightsPage"));

type AdminTab = "urgent" | "new" | "in_review" | "resolved" | "spam" | "insights" | "danger";
type SortOption = "newest" | "oldest" | "priority_desc";

const PRIORITY_RANK: Record<string, number> = {
  critical: 5,
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

function formatAgeShort(isoString: string): string {
  const diffMs = Math.max(0, Date.now() - new Date(isoString).getTime());
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return `${Math.floor(days / 30)}mo ago`;
}

export default function AdminPanelPage() {
  const { user, authReady, isAdmin } = useAuth();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<AdminTab>("urgent");
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [locationFilter, setLocationFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("newest");
  const [pageSize, setPageSize] = useState(25);
  const [currentPage, setCurrentPage] = useState(1);

  const [allRecords, setAllRecords] = useState<FirestoreIncidentRecord[]>([]);
  const [kpiCounts, setKpiCounts] = useState<AdminKpiCounts | null>(null);
  const [kpiError, setKpiError] = useState<string | null>(null);
  const [hideSamples, setHideSamples] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const [selectedIncident, setSelectedIncident] = useState<FirestoreIncidentRecord | null>(null);
  const [revealedReporter, setRevealedReporter] = useState<Record<string, unknown> | null>(null);
  const [reporterChecked, setReporterChecked] = useState(false);
  const [revealingReporter, setRevealingReporter] = useState(false);
  const [deletingSingle, setDeletingSingle] = useState(false);

  const [pendingAction, setPendingAction] = useState<{
    type: DrawerActionType;
    incident: FirestoreIncidentRecord;
  } | null>(null);
  const [actionNotes, setActionNotes] = useState("");

  const baseFilters: IncidentQueryFilters = useMemo(
    () => ({
      incidentType: categoryFilter,
      severity: severityFilter,
      location: locationFilter,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      search: searchTerm.trim() || undefined,
      includeSampleData: !hideSamples,
    }),
    [categoryFilter, severityFilter, locationFilter, dateFrom, dateTo, searchTerm, hideSamples]
  );

  const loadData = useCallback(async () => {
    if (!authReady || !isAdmin || !user?.uid) return;
    setIsLoading(true);
    setError(null);
    setKpiError(null);

    try {
      const [listResult, kpiResult] = await Promise.allSettled([
        fetchAllMatchingIncidents({
          uid: user.uid,
          isAdmin: true,
          filters: baseFilters,
          maxRecords: null,
        }),
        fetchAdminKpiCounts({ includeSampleData: !hideSamples }),
      ]);

      if (listResult.status === "fulfilled") {
        setAllRecords(listResult.value.rows);
      } else {
        throw listResult.reason;
      }

      if (kpiResult.status === "fulfilled") {
        setKpiCounts(kpiResult.value);
      } else {
        setKpiCounts(null);
        setKpiError(
          formatUserFriendlyError(kpiResult.reason, "Could not load exact KPI counts.")
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setIsLoading(false);
    }
  }, [authReady, isAdmin, user?.uid, baseFilters, hideSamples]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshTick]);

  useEffect(() => {
    setCurrentPage(1);
  }, [activeTab, searchTerm, categoryFilter, severityFilter, locationFilter, dateFrom, dateTo, sortBy, pageSize]);

  const tabBuckets = useMemo(() => {
    const urgent: FirestoreIncidentRecord[] = [];
    const fresh: FirestoreIncidentRecord[] = [];
    const inReview: FirestoreIncidentRecord[] = [];
    const resolved: FirestoreIncidentRecord[] = [];
    const spam: FirestoreIncidentRecord[] = [];

    for (const inc of allRecords) {
      if (inc.status === "resolved") {
        resolved.push(inc);
      } else if (inc.status === "spam") {
        spam.push(inc);
      } else {
        const isUrgent =
          inc.severity === "critical" ||
          inc.severity === "high" ||
          inc.priority === "critical" ||
          inc.priority === "high" ||
          inc.priority === "urgent";
        if (isUrgent) urgent.push(inc);
        if (inc.status === "in_progress" || inc.humanReviewRequired) {
          inReview.push(inc);
        } else {
          fresh.push(inc);
        }
      }
    }

    return { urgent, new: fresh, in_review: inReview, resolved, spam };
  }, [allRecords]);

  const visibleRecords = useMemo(() => {
    const base =
      activeTab === "urgent"
        ? tabBuckets.urgent
        : activeTab === "new"
        ? tabBuckets.new
        : activeTab === "in_review"
        ? tabBuckets.in_review
        : activeTab === "resolved"
        ? tabBuckets.resolved
        : activeTab === "spam"
        ? tabBuckets.spam
        : [];
    const copy = [...base];
    if (sortBy === "oldest") {
      copy.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    } else if (sortBy === "priority_desc") {
      copy.sort(
        (a, b) =>
          (PRIORITY_RANK[b.priority || b.severity] || 0) -
            (PRIORITY_RANK[a.priority || a.severity] || 0) ||
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    } else {
      copy.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }
    return copy;
  }, [activeTab, tabBuckets, sortBy]);

  const totalPages = Math.max(1, Math.ceil(visibleRecords.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pageStartIdx = (safePage - 1) * pageSize;
  const pagedRecords = visibleRecords.slice(pageStartIdx, pageStartIdx + pageSize);

  const locationOptions = useMemo(() => {
    const merged = new Set<string>(CAMPUS_LOCATIONS);
    allRecords.forEach((r) => {
      if (r.location) merged.add(r.location);
    });
    return Array.from(merged).sort((a, b) => a.localeCompare(b));
  }, [allRecords]);

  const medianResolutionMinutes = useMemo(() => {
    const durations = allRecords
      .filter((r) => r.status === "resolved" && r.resolvedAt)
      .map((r) => (new Date(r.resolvedAt!).getTime() - new Date(r.createdAt).getTime()) / 60000)
      .filter((m) => Number.isFinite(m) && m >= 0);
    return computeMedian(durations);
  }, [allRecords]);

  const activeFilterCount = [
    searchTerm.trim(),
    categoryFilter !== "all" ? categoryFilter : "",
    severityFilter !== "all" ? severityFilter : "",
    locationFilter !== "all" ? locationFilter : "",
    dateFrom,
    dateTo,
  ].filter(Boolean).length;

  const invalidateRelated = () => {
    setRefreshTick((t) => t + 1);
    queryClient.invalidateQueries({ queryKey: ["incident-history"] });
    queryClient.invalidateQueries({ queryKey: ["dashboard-analytics"] });
    queryClient.invalidateQueries({ queryKey: ["review-queue"] });
    queryClient.invalidateQueries({ queryKey: ["insights-data"] });
  };

  const handleExportAllCsv = async (forceIncludeSamples = false): Promise<boolean> => {
    if (!user?.uid) return false;
    setIsExporting(true);
    try {
      const result = await fetchAllMatchingIncidents({
        uid: user.uid,
        isAdmin: true,
        filters: { includeSampleData: forceIncludeSamples || !hideSamples },
        maxRecords: null,
      });
      const csv = buildIncidentsCsv(result.rows);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const dateStamp = new Date().toISOString().slice(0, 10);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `campus-complaints-backup-${dateStamp}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      toast.success(`Exported ${result.rows.length} complaint records to CSV.`);
      return true;
    } catch (err) {
      toast.error(formatUserFriendlyError(err, "Unable to export complaints CSV."));
      return false;
    } finally {
      setIsExporting(false);
    }
  };

  const openDetail = (inc: FirestoreIncidentRecord) => {
    setSelectedIncident(inc);
    setRevealedReporter(null);
    setReporterChecked(false);
    setRevealingReporter(false);
  };

  const closeDetail = () => {
    setSelectedIncident(null);
    setRevealedReporter(null);
    setReporterChecked(false);
    setRevealingReporter(false);
  };

  const handleRevealReporter = async (incidentId: string) => {
    setRevealingReporter(true);
    try {
      const pii = await fetchIncidentReporterPrivate(incidentId, { isAdmin: true });
      setRevealedReporter(pii);
      setReporterChecked(true);
    } catch (err) {
      toast.error(formatUserFriendlyError(err, "Failed to load reporter details."));
    } finally {
      setRevealingReporter(false);
    }
  };

  const adminActorName = user?.displayName || user?.email || "Campus Safety Admin";

  const resolveMutation = useMutation({
    mutationFn: (vars: { incidentId: string; notes: string }) =>
      resolveIncidentInFirestore({
        incidentId: vars.incidentId,
        uid: user!.uid,
        resolvedBy: adminActorName,
        feedback: vars.notes.trim() || "Verified and resolved by admin.",
      }),
    onSuccess: (_res, vars) => {
      toast.success("Complaint resolved.");
      setSelectedIncident((prev) =>
        prev && prev.id === vars.incidentId ? { ...prev, status: "resolved" } : prev
      );
      setPendingAction(null);
      setActionNotes("");
      invalidateRelated();
    },
    onError: (err) => toast.error(formatUserFriendlyError(err, "Failed to resolve complaint.")),
  });

  const reopenMutation = useMutation({
    mutationFn: (incidentId: string) =>
      reopenIncidentInFirestore({ incidentId, reopenedBy: adminActorName }),
    onSuccess: (_res, incidentId) => {
      toast.success("Complaint reopened.");
      setSelectedIncident((prev) =>
        prev && prev.id === incidentId ? { ...prev, status: "unresolved" } : prev
      );
      setPendingAction(null);
      setActionNotes("");
      invalidateRelated();
    },
    onError: (err) => toast.error(formatUserFriendlyError(err, "Failed to reopen complaint.")),
  });

  const escalateMutation = useMutation({
    mutationFn: (vars: { incidentId: string; notes: string }) =>
      escalateIncidentInFirestore({
        incidentId: vars.incidentId,
        uid: user!.uid,
        escalatedBy: adminActorName,
        notes: vars.notes.trim() || "Escalated for urgent admin review.",
      }),
    onSuccess: (_res, vars) => {
      toast.success("Complaint moved to In review.");
      setSelectedIncident((prev) =>
        prev && prev.id === vars.incidentId
          ? { ...prev, status: "in_progress", humanReviewRequired: true }
          : prev
      );
      setPendingAction(null);
      setActionNotes("");
      invalidateRelated();
    },
    onError: (err) => toast.error(formatUserFriendlyError(err, "Failed to escalate complaint.")),
  });

  const spamMutation = useMutation({
    mutationFn: (vars: { incidentId: string; notes: string }) =>
      markIncidentSpamInFirestore({
        incidentId: vars.incidentId,
        uid: user!.uid,
        reason: vars.notes.trim() || "Marked as spam by admin.",
      }),
    onSuccess: (_res, vars) => {
      toast.success("Complaint marked as spam.");
      setSelectedIncident((prev) =>
        prev && prev.id === vars.incidentId ? { ...prev, status: "spam" } : prev
      );
      setPendingAction(null);
      setActionNotes("");
      invalidateRelated();
    },
    onError: (err) => toast.error(formatUserFriendlyError(err, "Failed to mark as spam.")),
  });

  const handleDeleteSingle = async (incident: FirestoreIncidentRecord) => {
    if (!user?.uid) return;
    setDeletingSingle(true);
    try {
      await deleteSingleComplaintInFirestore({
        incidentId: incident.id,
        adminUid: user.uid,
        adminLabel: adminActorName,
      });
      toast.success(`Deleted ${incident.id}.`);
      closeDetail();
      invalidateRelated();
    } catch (err) {
      toast.error(formatUserFriendlyError(err, "Failed to delete complaint."));
    } finally {
      setDeletingSingle(false);
    }
  };

  const handleConfirmAction = () => {
    if (!pendingAction) return;
    if (pendingAction.type === "resolve") {
      resolveMutation.mutate({ incidentId: pendingAction.incident.id, notes: actionNotes });
    } else if (pendingAction.type === "reopen") {
      reopenMutation.mutate(pendingAction.incident.id);
    } else if (pendingAction.type === "escalate") {
      escalateMutation.mutate({ incidentId: pendingAction.incident.id, notes: actionNotes });
    } else {
      spamMutation.mutate({ incidentId: pendingAction.incident.id, notes: actionNotes });
    }
  };

  const handleClearFilters = () => {
    setSearchTerm("");
    setCategoryFilter("all");
    setSeverityFilter("all");
    setLocationFilter("all");
    setDateFrom("");
    setDateTo("");
    setSortBy("newest");
  };

  if (!authReady) return <DashboardSkeleton cards={6} />;
  if (!isAdmin) return <Navigate to="/" replace />;
  if (isLoading && allRecords.length === 0 && !error) return <DashboardSkeleton cards={6} />;
  if (error) {
    return (
      <ErrorState
        message={formatUserFriendlyError(error, "Unable to load complaints.")}
        onRetry={() => setRefreshTick((n) => n + 1)}
      />
    );
  }

  const isAnyMutating =
    resolveMutation.isPending ||
    reopenMutation.isPending ||
    escalateMutation.isPending ||
    spamMutation.isPending;

  const kpiCards = [
    {
      label: "Total Complaints",
      value: kpiCounts ? kpiCounts.totalComplaints.toLocaleString("en-IN") : "—",
      icon: Activity,
    },
    {
      label: "Pending",
      value: kpiCounts ? kpiCounts.pendingComplaints.toLocaleString("en-IN") : "—",
      icon: Clock,
    },
    {
      label: "High / Critical",
      value: kpiCounts ? kpiCounts.highCriticalComplaints.toLocaleString("en-IN") : "—",
      icon: AlertTriangle,
    },
    {
      label: "Needs Review",
      value: kpiCounts ? kpiCounts.underHumanReview.toLocaleString("en-IN") : "—",
      icon: UserCheck,
    },
    {
      label: "Resolved",
      value: kpiCounts ? kpiCounts.resolvedComplaints.toLocaleString("en-IN") : "—",
      icon: CheckCircle2,
    },
    {
      label: "Median Time",
      value: formatDurationMinutes(medianResolutionMinutes),
      icon: Timer,
    },
  ];

  const tabs: Array<{ key: AdminTab; label: string; count?: number; icon?: typeof LineChart }> = [
    { key: "urgent", label: "Urgent", count: tabBuckets.urgent.length },
    { key: "new", label: "New", count: tabBuckets.new.length },
    { key: "in_review", label: "In review", count: tabBuckets.in_review.length },
    { key: "resolved", label: "Resolved", count: tabBuckets.resolved.length },
    { key: "spam", label: "Spam", count: tabBuckets.spam.length },
    { key: "insights", label: "Insights", icon: LineChart },
    { key: "danger", label: "Danger Zone", icon: ShieldAlert },
  ];

  const isListTab =
    activeTab === "urgent" ||
    activeTab === "new" ||
    activeTab === "in_review" ||
    activeTab === "resolved" ||
    activeTab === "spam";

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-2xl font-bold tracking-tight text-foreground">Admin</h2>
          <p className="text-sm text-muted-foreground">
            Manage complaints, view insights, and run safe data cleanup (IST).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isLoading}
            onClick={() => setRefreshTick((t) => t + 1)}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={isExporting}
            onClick={() => void handleExportAllCsv()}
          >
            <Download className="h-3.5 w-3.5" />
            {isExporting ? "Exporting..." : "Export CSV"}
          </Button>
        </div>
      </div>

      {kpiCounts && kpiCounts.sampleComplaintsCount > 0 && (
        <div className="p-3 rounded-xl border border-warning/40 bg-warning/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-foreground">
          <span>
            {hideSamples ? (
              <>
                <strong>Sample data hidden:</strong> {kpiCounts.sampleComplaintsCount} sample
                complaint{kpiCounts.sampleComplaintsCount === 1 ? "" : "s"} excluded from KPIs and
                lists.
              </>
            ) : (
              <>
                <strong>Includes sample data:</strong> {kpiCounts.sampleComplaintsCount} sample
                complaint{kpiCounts.sampleComplaintsCount === 1 ? "" : "s"} are included in KPIs
                and lists.
              </>
            )}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setHideSamples((prev) => !prev)}
            className="shrink-0 min-h-[34px]"
          >
            {hideSamples ? "Show sample data" : "Hide sample data"}
          </Button>
        </div>
      )}

      {kpiError && (
        <div className="p-3 rounded-lg border border-warning/35 bg-warning/10 text-xs text-foreground">
          {kpiError}
        </div>
      )}

      {/* Compact KPI strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <PageCard key={card.label} className="p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-muted-foreground">
                <span className="truncate">{card.label}</span>
                <Icon className="h-3.5 w-3.5 shrink-0" />
              </div>
              <div className="text-xl font-bold tabular-nums text-foreground">{card.value}</div>
            </PageCard>
          );
        })}
      </div>

      {/* Unified Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-border">
        {tabs.map((tab) => {
          const active = activeTab === tab.key;
          const TabIcon = tab.icon;
          const isDanger = tab.key === "danger";
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-t-lg text-xs font-semibold whitespace-nowrap border-b-2 transition-colors ${
                active
                  ? isDanger
                    ? "border-destructive text-destructive bg-destructive/5"
                    : "border-primary text-primary bg-primary/5"
                  : isDanger
                  ? "border-transparent text-destructive/80 hover:text-destructive hover:bg-destructive/5"
                  : "border-transparent text-muted-foreground hover:text-foreground hover:bg-muted/50"
              }`}
            >
              {TabIcon && <TabIcon className="h-3.5 w-3.5" />}
              <span>{tab.label}</span>
              {typeof tab.count === "number" && (
                <span className="font-mono text-[11px] opacity-80 tabular-nums">{tab.count}</span>
              )}
            </button>
          );
        })}
      </div>

      {activeTab === "insights" && (
        <Suspense fallback={<DashboardSkeleton cards={4} />}>
          <InsightsPage />
        </Suspense>
      )}

      {activeTab === "danger" && (
        <DangerZoneSection
          onExportAllCsv={() => handleExportAllCsv(true)}
          onDataChanged={invalidateRelated}
        />
      )}

      {isListTab && (
        <div className="space-y-3">
          {/* Collapsed filter bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[200px] max-w-md">
              <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search ID, category, or place..."
                className="pl-9 min-h-[40px]"
              />
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setFiltersOpen((prev) => !prev)}
                className="min-h-[40px]"
              >
                <Filter className="h-3.5 w-3.5" />
                Filter
                {activeFilterCount > 0 && (
                  <span className="font-mono text-[11px] font-bold text-primary">
                    ({activeFilterCount})
                  </span>
                )}
              </Button>
              {activeFilterCount > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClearFilters}
                  className="min-h-[40px]"
                >
                  <FilterX className="h-3.5 w-3.5" />
                  Clear
                </Button>
              )}
            </div>
          </div>

          {filtersOpen && (
            <PageCard className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                <SelectTrigger aria-label="Category">
                  <SelectValue placeholder="Category" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All categories</SelectItem>
                  {FILTER_CATEGORY_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={severityFilter} onValueChange={setSeverityFilter}>
                <SelectTrigger aria-label="Priority">
                  <SelectValue placeholder="Priority" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All priorities</SelectItem>
                  <SelectItem value="critical">Critical</SelectItem>
                  <SelectItem value="high">High</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="low">Low</SelectItem>
                </SelectContent>
              </Select>

              <Select value={locationFilter} onValueChange={setLocationFilter}>
                <SelectTrigger aria-label="Campus area">
                  <SelectValue placeholder="Campus area" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All areas</SelectItem>
                  {locationOptions.map((loc) => (
                    <SelectItem key={loc} value={loc}>
                      {loc}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                aria-label="From date"
              />

              <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortOption)}>
                <SelectTrigger aria-label="Sort">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="newest">Newest first</SelectItem>
                  <SelectItem value="oldest">Oldest first</SelectItem>
                  <SelectItem value="priority_desc">Highest priority</SelectItem>
                </SelectContent>
              </Select>

              <div className="sm:col-span-2 lg:col-span-5 flex items-center gap-2 text-xs text-muted-foreground">
                <span>To date (IST):</span>
                <Input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="w-40"
                  aria-label="To date"
                />
              </div>
            </PageCard>
          )}

          {/* Compact scannable table (ID, category, place, age) */}
          <PageCard className="overflow-hidden">
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                    <th className="py-3 px-4">ID</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Place</th>
                    <th className="py-3 px-4 text-right">Age</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {pagedRecords.map((inc) => (
                    <tr
                      key={inc.id}
                      onClick={() => openDetail(inc)}
                      className="hover:bg-muted/40 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-foreground whitespace-nowrap">
                        {inc.id}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-foreground">
                            {formatLabel(inc.incidentType)}
                          </span>
                          <StatusBadge
                            label={formatLabel(inc.priority || inc.severity)}
                            className={severityBadgeClass(inc.priority || inc.severity)}
                          />
                          {inc.isSampleData && (
                            <StatusBadge
                              label="Sample"
                              className="bg-beige text-beige-foreground border-border"
                            />
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-muted-foreground truncate max-w-[260px]">
                        {inc.location}
                      </td>
                      <td
                        className="py-3 px-4 text-right text-xs text-muted-foreground tabular-nums whitespace-nowrap"
                        title={formatDateTime(inc.createdAt)}
                      >
                        {formatAgeShort(inc.createdAt)}
                      </td>
                    </tr>
                  ))}
                  {pagedRecords.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-12 text-center text-sm text-muted-foreground">
                        No complaints in this tab.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Compact mobile cards */}
            <div className="sm:hidden divide-y divide-border">
              {pagedRecords.map((inc) => (
                <button
                  key={inc.id}
                  type="button"
                  onClick={() => openDetail(inc)}
                  className="w-full text-left p-4 space-y-1.5 hover:bg-muted/40 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-foreground">
                      {inc.id}
                    </span>
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {formatAgeShort(inc.createdAt)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-foreground truncate">
                      {formatLabel(inc.incidentType)}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {inc.isSampleData && (
                        <StatusBadge
                          label="Sample"
                          className="bg-beige text-beige-foreground border-border"
                        />
                      )}
                      <StatusBadge
                        label={formatLabel(inc.priority || inc.severity)}
                        className={severityBadgeClass(inc.priority || inc.severity)}
                      />
                    </div>
                  </div>
                  <div className="text-xs text-muted-foreground truncate">{inc.location}</div>
                </button>
              ))}
              {pagedRecords.length === 0 && (
                <div className="p-10 text-center text-xs text-muted-foreground">
                  No complaints in this tab.
                </div>
              )}
            </div>

            <div className="p-3.5 border-t border-border bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-muted-foreground">
              <div className="flex items-center gap-2">
                <span>Rows:</span>
                <Select value={String(pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
                  <SelectTrigger className="w-18 h-8">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="10">10</SelectItem>
                    <SelectItem value="25">25</SelectItem>
                    <SelectItem value="50">50</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-4 w-4" />
                  Prev
                </Button>
                <span className="tabular-nums px-1">
                  {safePage} / {totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </PageCard>
        </div>
      )}

      {/* Slide-over detail drawer */}
      <AdminComplaintDrawer
        incident={selectedIncident}
        revealedReporter={revealedReporter}
        reporterChecked={reporterChecked}
        revealingReporter={revealingReporter}
        isBusy={isAnyMutating}
        deletingSingle={deletingSingle}
        onClose={closeDetail}
        onRevealReporter={(id) => void handleRevealReporter(id)}
        onAction={(type, inc) => {
          setPendingAction({ type, incident: inc });
          setActionNotes("");
        }}
        onDeleteSingle={(inc) => void handleDeleteSingle(inc)}
      />

      {/* Action confirmation dialog */}
      <Dialog open={Boolean(pendingAction)} onOpenChange={(open) => !open && setPendingAction(null)}>
        <DialogContent className="max-w-md">
          {pendingAction && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {pendingAction.type === "resolve"
                    ? "Resolve complaint?"
                    : pendingAction.type === "reopen"
                    ? "Reopen complaint?"
                    : pendingAction.type === "escalate"
                    ? "Escalate complaint?"
                    : "Mark as spam?"}
                </DialogTitle>
                <DialogDescription className="font-mono text-xs">
                  {pendingAction.incident.id}
                </DialogDescription>
              </DialogHeader>
              {pendingAction.type !== "reopen" && (
                <div className="px-6 py-2 space-y-1.5">
                  <label className="text-xs font-medium text-foreground">
                    Note for status update (optional)
                  </label>
                  <Textarea
                    rows={3}
                    value={actionNotes}
                    onChange={(e) => setActionNotes(e.target.value)}
                    placeholder="Short status update visible on Track Complaint..."
                  />
                </div>
              )}
              <div className="px-6 py-4 border-t border-border flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isAnyMutating}
                  onClick={() => setPendingAction(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant={pendingAction.type === "spam" ? "destructive" : "default"}
                  disabled={isAnyMutating}
                  onClick={handleConfirmAction}
                >
                  {pendingAction.type === "resolve"
                    ? "Resolve"
                    : pendingAction.type === "reopen"
                    ? "Reopen"
                    : pendingAction.type === "escalate"
                    ? "Escalate"
                    : "Mark spam"}
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
