import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Activity,
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Database,
  Download,
  Eye,
  FilterX,
  ImageIcon,
  Lock,
  MapPin,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Timer,
  UserCheck,
} from "lucide-react";
import { DataManagementSection } from "@/features/admin/DataManagementSection";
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
import type {
  AdminKpiCounts,
  FirestoreIncidentRecord,
  IncidentQueryFilters,
} from "@/lib/firebase/types";
import { CAMPUS_LOCATIONS } from "@/lib/config/campusConfig";
import { buildIncidentsCsv } from "@/lib/utils/csvExport";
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
  formatShortDate,
  formatUserFriendlyError,
  severityBadgeClass,
  statusBadgeClass,
} from "@/lib/utils/cn";

type PendingActionType = "resolve" | "reopen" | "escalate" | "spam";

type PendingActionState = {
  type: PendingActionType;
  incident: FirestoreIncidentRecord;
};

type SortOption = "newest" | "oldest" | "priority_desc" | "category_asc" | "status_asc";

const PRIORITY_RANK: Record<string, number> = {
  critical: 5,
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

function formatSourceDisplay(source?: string): string {
  if (source === "gemini") return "Gemini AI";
  if (source === "heuristic_fallback") return "Heuristic Fallback";
  return "Unspecified";
}

export default function AdminPanelPage() {
  const { user, authReady, isAdmin } = useAuth();
  const queryClient = useQueryClient();

  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [locationFilter, setLocationFilter] = useState("all");
  const [reporterTypeFilter, setReporterTypeFilter] = useState<"all" | "identified" | "anonymous">("all");
  const [sourceFilter, setSourceFilter] = useState<"all" | "gemini" | "heuristic_fallback">("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [includeSampleData, setIncludeSampleData] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>("newest");
  const [pageSize, setPageSize] = useState(25);
  const [currentPage, setCurrentPage] = useState(1);

  const [records, setRecords] = useState<FirestoreIncidentRecord[]>([]);
  const [totalDatabaseCount, setTotalDatabaseCount] = useState<number | null>(null);
  const [sampleExcludedCount, setSampleExcludedCount] = useState(0);
  const [isTruncated, setIsTruncated] = useState(false);
  const [indexFallbackUsed, setIndexFallbackUsed] = useState(false);
  const [kpiCounts, setKpiCounts] = useState<AdminKpiCounts | null>(null);
  const [kpiError, setKpiError] = useState<string | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const [activeTab, setActiveTab] = useState<"register" | "data">("register");
  const [selectedIncident, setSelectedIncident] = useState<FirestoreIncidentRecord | null>(null);
  const [revealedReporter, setRevealedReporter] = useState<Record<string, unknown> | null>(null);
  const [reporterChecked, setReporterChecked] = useState(false);
  const [revealingReporter, setRevealingReporter] = useState(false);

  const [pendingAction, setPendingAction] = useState<PendingActionState | null>(null);
  const [actionNotes, setActionNotes] = useState("");

  const activeFilters: IncidentQueryFilters = useMemo(
    () => ({
      status: statusFilter,
      incidentType: categoryFilter,
      severity: severityFilter,
      location: locationFilter,
      reporterType: reporterTypeFilter,
      source: sourceFilter,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      search: searchTerm.trim() || undefined,
      includeSampleData,
    }),
    [
      statusFilter,
      categoryFilter,
      severityFilter,
      locationFilter,
      reporterTypeFilter,
      sourceFilter,
      dateFrom,
      dateTo,
      searchTerm,
      includeSampleData,
    ]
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
          filters: activeFilters,
          maxRecords: null,
        }),
        fetchAdminKpiCounts({ includeSampleData }),
      ]);

      if (listResult.status === "fulfilled") {
        setRecords(listResult.value.rows);
        setTotalDatabaseCount(listResult.value.totalDatabaseCount);
        setSampleExcludedCount(listResult.value.sampleExcludedCount);
        setIsTruncated(listResult.value.truncated);
        setIndexFallbackUsed(listResult.value.indexFallbackUsed);
      } else {
        throw listResult.reason;
      }

      if (kpiResult.status === "fulfilled") {
        setKpiCounts(kpiResult.value);
      } else {
        setKpiCounts(null);
        setKpiError(
          formatUserFriendlyError(
            kpiResult.reason,
            "Unable to fetch exact KPI counts from the database."
          )
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setIsLoading(false);
    }
  }, [authReady, isAdmin, user?.uid, activeFilters, includeSampleData]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshTick]);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    searchTerm,
    statusFilter,
    categoryFilter,
    severityFilter,
    locationFilter,
    reporterTypeFilter,
    sourceFilter,
    dateFrom,
    dateTo,
    includeSampleData,
    pageSize,
    sortBy,
  ]);

  const locationOptions = useMemo(() => {
    const merged = new Set<string>(CAMPUS_LOCATIONS);
    records.forEach((r) => {
      if (r.location) merged.add(r.location);
    });
    return Array.from(merged).sort((a, b) => a.localeCompare(b));
  }, [records]);

  const sortedRecords = useMemo(() => {
    const copy = [...records];
    switch (sortBy) {
      case "oldest":
        copy.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
        break;
      case "priority_desc":
        copy.sort(
          (a, b) =>
            (PRIORITY_RANK[b.priority || b.severity] || 0) -
              (PRIORITY_RANK[a.priority || a.severity] || 0) ||
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
        break;
      case "category_asc":
        copy.sort((a, b) => a.incidentType.localeCompare(b.incidentType));
        break;
      case "status_asc":
        copy.sort((a, b) => a.status.localeCompare(b.status));
        break;
      case "newest":
      default:
        copy.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        break;
    }
    return copy;
  }, [records, sortBy]);

  const totalPages = Math.max(1, Math.ceil(sortedRecords.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pageStartIdx = (safePage - 1) * pageSize;
  const pagedRecords = sortedRecords.slice(pageStartIdx, pageStartIdx + pageSize);

  const medianResolutionMinutes = useMemo(() => {
    const durations = records
      .filter((r) => r.status === "resolved" && r.resolvedAt)
      .map((r) => (new Date(r.resolvedAt!).getTime() - new Date(r.createdAt).getTime()) / 60000)
      .filter((m) => Number.isFinite(m) && m >= 0);
    return computeMedian(durations);
  }, [records]);

  const resolvedWithTimestampCount = useMemo(
    () => records.filter((r) => r.status === "resolved" && r.resolvedAt).length,
    [records]
  );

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

  const openActionModal = (type: PendingActionType, incident: FirestoreIncidentRecord) => {
    setPendingAction({ type, incident });
    setActionNotes("");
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

  const handleClearFilters = () => {
    setSearchTerm("");
    setStatusFilter("all");
    setCategoryFilter("all");
    setSeverityFilter("all");
    setLocationFilter("all");
    setReporterTypeFilter("all");
    setSourceFilter("all");
    setDateFrom("");
    setDateTo("");
    setIncludeSampleData(false);
    setSortBy("newest");
  };

  const handleExportAllMatchingCsv = async () => {
    if (!user?.uid) return;
    setIsExporting(true);
    try {
      const result = await fetchAllMatchingIncidents({
        uid: user.uid,
        isAdmin: true,
        filters: activeFilters,
        maxRecords: null,
      });
      if (result.rows.length === 0) {
        toast.info("No complaints match the current filters to export.");
        return;
      }
      const csv = buildIncidentsCsv(result.rows);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const dateStamp = new Date().toISOString().slice(0, 10);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `campus-complaints-${statusFilter}-${dateStamp}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);

      if (result.truncated) {
        toast.warning(
          `Exported first ${result.rows.length} matching records (safety cap reached of ${result.totalDatabaseCount} total).`
        );
      } else {
        toast.success(
          `Exported all ${result.rows.length} matching database record${result.rows.length === 1 ? "" : "s"}.`
        );
      }
    } catch (err) {
      toast.error(formatUserFriendlyError(err, "Unable to export complaints CSV."));
    } finally {
      setIsExporting(false);
    }
  };

  const invalidateRelated = () => {
    setRefreshTick((t) => t + 1);
    queryClient.invalidateQueries({ queryKey: ["incident-history"] });
    queryClient.invalidateQueries({ queryKey: ["dashboard-analytics"] });
    queryClient.invalidateQueries({ queryKey: ["review-queue"] });
    queryClient.invalidateQueries({ queryKey: ["insights-data"] });
  };

  const adminActorName = user?.displayName || user?.email || "Campus Safety Administrator";

  const resolveMutation = useMutation({
    mutationFn: (vars: { incidentId: string; notes: string }) =>
      resolveIncidentInFirestore({
        incidentId: vars.incidentId,
        uid: user!.uid,
        resolvedBy: adminActorName,
        feedback: vars.notes.trim() || "Verified and resolved from Administrator Panel.",
      }),
    onSuccess: (_res, vars) => {
      toast.success("Complaint marked as resolved.");
      setSelectedIncident((prev) =>
        prev && prev.id === vars.incidentId ? { ...prev, status: "resolved" } : prev
      );
      setPendingAction(null);
      setActionNotes("");
      invalidateRelated();
    },
    onError: (err) => {
      toast.error(formatUserFriendlyError(err, "Failed to resolve complaint."));
    },
  });

  const reopenMutation = useMutation({
    mutationFn: (incidentId: string) =>
      reopenIncidentInFirestore({
        incidentId,
        reopenedBy: adminActorName,
      }),
    onSuccess: (_res, incidentId) => {
      toast.success("Complaint reopened.");
      setSelectedIncident((prev) =>
        prev && prev.id === incidentId ? { ...prev, status: "unresolved" } : prev
      );
      setPendingAction(null);
      setActionNotes("");
      invalidateRelated();
    },
    onError: (err) => {
      toast.error(formatUserFriendlyError(err, "Failed to reopen complaint."));
    },
  });

  const escalateMutation = useMutation({
    mutationFn: (vars: { incidentId: string; notes: string }) =>
      escalateIncidentInFirestore({
        incidentId: vars.incidentId,
        uid: user!.uid,
        escalatedBy: adminActorName,
        notes: vars.notes.trim() || "Escalated from Administrator Panel for urgent verification.",
      }),
    onSuccess: (_res, vars) => {
      toast.success("Complaint escalated to Complaint Review.");
      setSelectedIncident((prev) =>
        prev && prev.id === vars.incidentId
          ? { ...prev, status: "in_progress", humanReviewRequired: true }
          : prev
      );
      setPendingAction(null);
      setActionNotes("");
      invalidateRelated();
    },
    onError: (err) => {
      toast.error(formatUserFriendlyError(err, "Failed to escalate complaint."));
    },
  });

  const spamMutation = useMutation({
    mutationFn: (vars: { incidentId: string; notes: string }) =>
      markIncidentSpamInFirestore({
        incidentId: vars.incidentId,
        uid: user!.uid,
        reason: vars.notes.trim() || "Marked as spam from Administrator Panel.",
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
    onError: (err) => {
      toast.error(formatUserFriendlyError(err, "Failed to mark complaint as spam."));
    },
  });

  const handleConfirmPendingAction = () => {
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

  if (!authReady) {
    return <DashboardSkeleton cards={6} />;
  }

  if (!isAdmin) {
    return <Navigate to="/" replace />;
  }

  if (isLoading && records.length === 0 && !error) {
    return <DashboardSkeleton cards={6} />;
  }

  if (error) {
    return (
      <ErrorState
        message={formatUserFriendlyError(
          error,
          "Unable to load complaints from the database."
        )}
        onRetry={() => setRefreshTick((n) => n + 1)}
      />
    );
  }

  const isAnyMutating =
    resolveMutation.isPending ||
    reopenMutation.isPending ||
    escalateMutation.isPending ||
    spamMutation.isPending;

  const statCards = [
    {
      label: "Total Complaints",
      value: kpiCounts ? kpiCounts.totalComplaints.toLocaleString("en-IN") : "Unavailable",
      subtitle: kpiCounts
        ? kpiCounts.includeSampleData
          ? `Includes ${kpiCounts.sampleComplaintsCount} sample record${kpiCounts.sampleComplaintsCount === 1 ? "" : "s"}`
          : kpiCounts.sampleComplaintsCount > 0
          ? `Excludes ${kpiCounts.sampleComplaintsCount} sample record${kpiCounts.sampleComplaintsCount === 1 ? "" : "s"}`
          : "Exact production count"
        : kpiError || "Aggregation query failed",
      icon: Activity,
      accent: "text-foreground bg-beige border-border",
    },
    {
      label: "Pending Complaints",
      value: kpiCounts ? kpiCounts.pendingComplaints.toLocaleString("en-IN") : "Unavailable",
      subtitle: "Unresolved & in-progress",
      icon: Clock,
      accent: "text-[#8C5B12] dark:text-[#F2C882] bg-[#B87A1E]/12 border-[#B87A1E]/25",
    },
    {
      label: "High / Critical",
      value: kpiCounts ? kpiCounts.highCriticalComplaints.toLocaleString("en-IN") : "Unavailable",
      subtitle: "Urgent safety priority",
      icon: AlertTriangle,
      accent: "text-[#8F2822] dark:text-[#F09A94] bg-[#A6322B]/12 border-[#A6322B]/25",
    },
    {
      label: "Under Complaint Review",
      value: kpiCounts ? kpiCounts.underHumanReview.toLocaleString("en-IN") : "Unavailable",
      subtitle: "Open verification queue items",
      icon: UserCheck,
      accent: "text-[#9E4320] dark:text-[#F2AE8F] bg-[#C65D35]/12 border-[#C65D35]/28",
    },
    {
      label: "Resolved Complaints",
      value: kpiCounts ? kpiCounts.resolvedComplaints.toLocaleString("en-IN") : "Unavailable",
      subtitle: "Closed by administrator",
      icon: CheckCircle2,
      accent: "text-[#3A5D46] dark:text-[#B4D8BF] bg-[#4F7A5D]/12 border-[#4F7A5D]/25",
    },
    {
      label: "Median Resolution Time",
      value: formatDurationMinutes(medianResolutionMinutes),
      subtitle:
        resolvedWithTimestampCount > 0
          ? `From ${resolvedWithTimestampCount} matching resolved record${resolvedWithTimestampCount === 1 ? "" : "s"}`
          : "No resolved timestamps in filter",
      icon: Timer,
      accent: "text-[#5A5C45] dark:text-[#D5D6C3] bg-[#85876A]/14 border-[#85876A]/30",
    },
  ];

  const renderActionButtons = (inc: FirestoreIncidentRecord, stopPropagation = false) => (
    <>
      {(inc.status === "unresolved" || inc.status === "in_progress") && (
        <Button
          type="button"
          size="sm"
          className="min-h-[40px] sm:min-h-[34px]"
          disabled={isAnyMutating}
          onClick={(e) => {
            if (stopPropagation) e.stopPropagation();
            openActionModal("resolve", inc);
          }}
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          Resolve
        </Button>
      )}
      {inc.status !== "spam" && inc.status !== "resolved" && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-[40px] sm:min-h-[34px]"
          disabled={isAnyMutating}
          onClick={(e) => {
            if (stopPropagation) e.stopPropagation();
            openActionModal("escalate", inc);
          }}
        >
          <ArrowUpCircle className="h-3.5 w-3.5" />
          Escalate
        </Button>
      )}
      {(inc.status === "resolved" || inc.status === "spam") && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-[40px] sm:min-h-[34px]"
          disabled={isAnyMutating}
          onClick={(e) => {
            if (stopPropagation) e.stopPropagation();
            openActionModal("reopen", inc);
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
          className="min-h-[40px] sm:min-h-[34px]"
          disabled={isAnyMutating}
          onClick={(e) => {
            if (stopPropagation) e.stopPropagation();
            openActionModal("spam", inc);
          }}
        >
          <ShieldAlert className="h-3.5 w-3.5" />
          Spam
        </Button>
      )}
    </>
  );

  const actionDialogMeta = pendingAction
    ? {
        resolve: {
          title: "Resolve complaint?",
          desc: `Mark ${pendingAction.incident.id} (${formatLabel(
            pendingAction.incident.incidentType
          )} at ${pendingAction.incident.location}) as resolved. Any open Complaint Review item will be completed.`,
          label: "Confirm Resolution",
          notesLabel: "Resolution remarks (optional)",
          placeholder: "Describe the action taken by campus authorities...",
          showNotes: true,
          destructive: false,
        },
        reopen: {
          title: "Reopen complaint?",
          desc: `Return ${pendingAction.incident.id} to unresolved status so it can be reviewed again.`,
          label: "Reopen Complaint",
          notesLabel: "",
          placeholder: "",
          showNotes: false,
          destructive: false,
        },
        escalate: {
          title: "Escalate complaint for Complaint Review?",
          desc: `Set ${pendingAction.incident.id} to in-progress and place it in the Escalated queue for senior administrative review.`,
          label: "Escalate Complaint",
          notesLabel: "Escalation note (optional)",
          placeholder: "Specify why this complaint needs senior review or security follow-up...",
          showNotes: true,
          destructive: false,
        },
        spam: {
          title: "Mark complaint as spam?",
          desc: `Flag ${pendingAction.incident.id} as spam and exclude it from active operational counts. You can reopen it later if needed.`,
          label: "Mark as Spam",
          notesLabel: "Reason (optional)",
          placeholder: "State why this submission is invalid or spam...",
          showNotes: true,
          destructive: true,
        },
      }[pendingAction.type]
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-2xl sm:text-[26px] font-bold tracking-tight text-foreground">
            Administrator Panel
          </h2>
          <p className="text-sm text-muted-foreground">
            Institutional complaint register for review, escalation, resolution, and full-database export (IST).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-[40px] sm:min-h-[36px]"
            disabled={isLoading}
            onClick={() => setRefreshTick((t) => t + 1)}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          {activeTab === "register" && (
            <Button
              type="button"
              size="sm"
              className="min-h-[40px] sm:min-h-[36px]"
              disabled={isExporting || records.length === 0}
              onClick={() => void handleExportAllMatchingCsv()}
            >
              <Download className="h-3.5 w-3.5" />
              {isExporting ? "Exporting All..." : "Export All Matching CSV"}
            </Button>
          )}
        </div>
      </div>

      <div className="inline-flex rounded-lg border border-border bg-muted/40 p-1 gap-1">
        <button
          type="button"
          onClick={() => setActiveTab("register")}
          className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
            activeTab === "register"
              ? "bg-card text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Complaint Register
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("data")}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
            activeTab === "data"
              ? "bg-card text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Database className="h-3.5 w-3.5" />
          Data Management
        </button>
      </div>

      {activeTab === "data" ? (
        <DataManagementSection
          adminEmail={user?.email}
          onPurgeComplete={invalidateRelated}
        />
      ) : (
        <>
          {kpiError && (
            <div className="p-3 rounded-lg border border-warning/35 bg-warning/10 text-xs text-foreground">
              <strong>KPI Count Warning:</strong> {kpiError}
            </div>
          )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <PageCard key={card.label} className="p-5 flex flex-col justify-between gap-3">
              <div className="flex items-start justify-between gap-3">
                <span className="text-xs font-medium text-muted-foreground">{card.label}</span>
                <div className={`p-2 rounded-lg border shrink-0 ${card.accent}`}>
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <div>
                <div className="text-[26px] font-bold tabular-nums text-foreground">
                  {card.value}
                </div>
                <div className="text-xs text-muted-foreground mt-1">{card.subtitle}</div>
              </div>
            </PageCard>
          );
        })}
      </div>

      <PageCard className="p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative lg:col-span-2">
            <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search Complaint ID, location, category, or description..."
              className="pl-9"
              aria-label="Search complaints"
            />
          </div>

          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger aria-label="Filter by status">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="unresolved">Unresolved</SelectItem>
              <SelectItem value="in_progress">In Progress</SelectItem>
              <SelectItem value="resolved">Resolved</SelectItem>
              <SelectItem value="spam">Spam / Invalid</SelectItem>
            </SelectContent>
          </Select>

          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger aria-label="Filter by category">
              <SelectValue placeholder="Category" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              <SelectItem value="safety">Safety Hazard</SelectItem>
              <SelectItem value="medical">Medical</SelectItem>
              <SelectItem value="harassment">Harassment</SelectItem>
              <SelectItem value="theft">Theft</SelectItem>
              <SelectItem value="vandalism">Vandalism</SelectItem>
              <SelectItem value="maintenance">Maintenance</SelectItem>
              <SelectItem value="other">Other</SelectItem>
            </SelectContent>
          </Select>

          <Select value={severityFilter} onValueChange={setSeverityFilter}>
            <SelectTrigger aria-label="Filter by priority">
              <SelectValue placeholder="Priority / Severity" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Priorities</SelectItem>
              <SelectItem value="critical">Critical</SelectItem>
              <SelectItem value="high">High</SelectItem>
              <SelectItem value="medium">Medium</SelectItem>
              <SelectItem value="low">Low</SelectItem>
            </SelectContent>
          </Select>

          <Select value={locationFilter} onValueChange={setLocationFilter}>
            <SelectTrigger aria-label="Filter by campus location">
              <SelectValue placeholder="Campus Location" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Locations</SelectItem>
              {locationOptions.map((loc) => (
                <SelectItem key={loc} value={loc}>
                  {loc}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={reporterTypeFilter}
            onValueChange={(v) => setReporterTypeFilter(v as "all" | "identified" | "anonymous")}
          >
            <SelectTrigger aria-label="Filter by reporter type">
              <SelectValue placeholder="Reporter Type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Reporters</SelectItem>
              <SelectItem value="identified">Identified</SelectItem>
              <SelectItem value="anonymous">Anonymous</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={sourceFilter}
            onValueChange={(v) => setSourceFilter(v as "all" | "gemini" | "heuristic_fallback")}
          >
            <SelectTrigger aria-label="Filter by AI classification source">
              <SelectValue placeholder="Classification Source" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Sources</SelectItem>
              <SelectItem value="gemini">Gemini AI</SelectItem>
              <SelectItem value="heuristic_fallback">Heuristic Fallback</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3 pt-2 border-t border-border">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                From Date (IST)
              </label>
              <Input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-40"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                To Date (IST)
              </label>
              <Input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-40"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                Sort By
              </label>
              <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortOption)}>
                <SelectTrigger className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="newest">Newest First</SelectItem>
                  <SelectItem value="oldest">Oldest First</SelectItem>
                  <SelectItem value="priority_desc">Highest Priority</SelectItem>
                  <SelectItem value="category_asc">Category (A–Z)</SelectItem>
                  <SelectItem value="status_asc">Status (A–Z)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer pb-2">
              <input
                type="checkbox"
                checked={includeSampleData}
                onChange={(e) => setIncludeSampleData(e.target.checked)}
                className="rounded border-border accent-primary h-4 w-4"
              />
              Include sample data
            </label>
          </div>

          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={handleClearFilters}>
              <FilterX className="h-3.5 w-3.5" />
              Reset Filters
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground pt-2 border-t border-border">
          <span>
            Showing{" "}
            <span className="font-semibold text-foreground tabular-nums">
              {sortedRecords.length === 0 ? 0 : pageStartIdx + 1}–
              {Math.min(pageStartIdx + pageSize, sortedRecords.length)}
            </span>{" "}
            of{" "}
            <span className="font-semibold text-foreground tabular-nums">
              {sortedRecords.length}
            </span>{" "}
            matching complaint{sortedRecords.length === 1 ? "" : "s"}
            {totalDatabaseCount !== null && (
              <>
                {" "}
                ({totalDatabaseCount} total stored in database
                {!includeSampleData && sampleExcludedCount > 0
                  ? `; ${sampleExcludedCount} sample record${sampleExcludedCount === 1 ? "" : "s"} excluded`
                  : ""}
                )
              </>
            )}
          </span>
          <div className="flex items-center gap-2">
            {isTruncated && (
              <span className="text-[#8C5B12] dark:text-[#F2C882] font-medium">
                Partial scan returned
              </span>
            )}
            {indexFallbackUsed && (
              <span className="text-muted-foreground">
                Client-side filter fallback active
              </span>
            )}
          </div>
        </div>
      </PageCard>

      <PageCard className="overflow-hidden">
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                <th className="py-3 px-4">Complaint ID</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Priority</th>
                <th className="py-3 px-4">Campus Location</th>
                <th className="py-3 px-4">Submission Date</th>
                <th className="py-3 px-4">Reporter Type</th>
                <th className="py-3 px-4">AI Source</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {pagedRecords.map((inc) => (
                <tr
                  key={inc.id}
                  onClick={() => openDetail(inc)}
                  className="hover:bg-muted/35 transition-colors cursor-pointer"
                >
                  <td className="py-3 px-4 whitespace-nowrap">
                    <div className="font-mono text-xs font-medium text-foreground">{inc.id}</div>
                    {inc.isSampleData && (
                      <StatusBadge
                        label="Sample"
                        className="mt-1 bg-beige text-beige-foreground border-border"
                      />
                    )}
                  </td>
                  <td className="py-3 px-4 font-medium text-foreground whitespace-nowrap">
                    {formatLabel(inc.incidentType)}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <StatusBadge
                      label={formatLabel(inc.priority || inc.severity)}
                      className={severityBadgeClass(inc.priority || inc.severity)}
                    />
                  </td>
                  <td className="py-3 px-4 text-muted-foreground max-w-[180px] truncate">
                    {inc.location}
                  </td>
                  <td
                    className="py-3 px-4 text-xs text-muted-foreground tabular-nums whitespace-nowrap"
                    title={formatDateTime(inc.createdAt)}
                  >
                    {formatShortDate(inc.createdAt)}
                  </td>
                  <td className="py-3 px-4 text-xs text-muted-foreground whitespace-nowrap">
                    {inc.anonymous ? "Anonymous" : "Identified"}
                  </td>
                  <td className="py-3 px-4 text-xs whitespace-nowrap">
                    <span
                      className={
                        inc.source === "gemini"
                          ? "text-primary font-medium"
                          : "text-muted-foreground"
                      }
                    >
                      {formatSourceDisplay(inc.source)}
                    </span>
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <StatusBadge
                      label={formatLabel(inc.status)}
                      className={statusBadgeClass(inc.status)}
                    />
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1.5">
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
                        Details
                      </Button>
                      {renderActionButtons(inc, true)}
                    </div>
                  </td>
                </tr>
              ))}
              {pagedRecords.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-sm text-muted-foreground">
                    No complaints match the selected filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="lg:hidden divide-y divide-border">
          {pagedRecords.map((inc) => (
            <div
              key={inc.id}
              onClick={() => openDetail(inc)}
              className="p-4 space-y-2.5 hover:bg-muted/35 transition-colors cursor-pointer"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-foreground">
                    {formatLabel(inc.incidentType)}
                  </div>
                  <div className="font-mono text-[11px] text-muted-foreground truncate">
                    {inc.id}
                  </div>
                </div>
                <StatusBadge
                  label={formatLabel(inc.priority || inc.severity)}
                  className={severityBadgeClass(inc.priority || inc.severity)}
                />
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
              <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
                <span>{inc.anonymous ? "Anonymous" : "Identified"}</span>
                <span>Source: {formatSourceDisplay(inc.source)}</span>
                {inc.isSampleData && <span className="font-medium">Sample Data</span>}
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-[40px]"
                  onClick={(e) => {
                    e.stopPropagation();
                    openDetail(inc);
                  }}
                >
                  <Eye className="h-3.5 w-3.5" />
                  Details
                </Button>
                {renderActionButtons(inc, true)}
              </div>
            </div>
          ))}
          {pagedRecords.length === 0 && (
            <div className="p-10 text-center text-xs text-muted-foreground">
              No complaints match the selected filters.
            </div>
          )}
        </div>

        <div className="p-4 border-t border-border bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>Rows per page:</span>
            <Select value={String(pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
              <SelectTrigger className="w-20 h-8">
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
              Previous
            </Button>
            <span className="text-xs text-muted-foreground tabular-nums px-2">
              Page {safePage} of {totalPages}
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
        </>
      )}

      {/* Full Complaint Details Modal */}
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
                    label={`Priority: ${formatLabel(selectedIncident.priority || selectedIncident.severity)}`}
                    className={severityBadgeClass(selectedIncident.priority || selectedIncident.severity)}
                  />
                  <StatusBadge
                    label={`Severity: ${formatLabel(selectedIncident.severity)}`}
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
                  {selectedIncident.isSampleData && (
                    <StatusBadge
                      label="Sample Data"
                      className="bg-beige text-beige-foreground border-border"
                    />
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-muted/40 border border-border">
                    <div className="text-muted-foreground">Submitted</div>
                    <div className="font-medium text-foreground mt-0.5 tabular-nums">
                      {formatDateTime(selectedIncident.createdAt)}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-muted/40 border border-border">
                    <div className="text-muted-foreground">Last Updated</div>
                    <div className="font-medium text-foreground mt-0.5 tabular-nums">
                      {formatDateTime(selectedIncident.updatedAt)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-lg border border-border bg-muted/30 space-y-1 text-xs">
                    <div className="font-semibold text-foreground">AI Recommendation</div>
                    <p className="text-muted-foreground">
                      Source: <span className="text-foreground font-medium">{formatSourceDisplay(selectedIncident.source)}</span>
                    </p>
                    {selectedIncident.aiSuggestedSeverity && (
                      <p className="text-muted-foreground">
                        Suggested Severity:{" "}
                        <span className="text-foreground font-medium">
                          {formatLabel(selectedIncident.aiSuggestedSeverity)}
                        </span>
                      </p>
                    )}
                    {selectedIncident.source === "gemini" &&
                      typeof selectedIncident.confidenceScore === "number" && (
                        <p className="text-muted-foreground">
                          Confidence:{" "}
                          <span className="text-foreground font-medium tabular-nums">
                            {Math.round(selectedIncident.confidenceScore)}%
                          </span>
                        </p>
                      )}
                  </div>
                  <div className="p-3.5 rounded-lg border border-primary/25 bg-primary/5 space-y-1 text-xs">
                    <div className="font-semibold text-foreground">Human Administrative Decision</div>
                    <p className="text-muted-foreground">
                      Status:{" "}
                      <span className="text-foreground font-medium">
                        {formatLabel(selectedIncident.status)}
                      </span>
                    </p>
                    {selectedIncident.resolvedBy ? (
                      <p className="text-muted-foreground">
                        Resolved By:{" "}
                        <span className="text-foreground font-medium">
                          {selectedIncident.resolvedBy}
                        </span>
                      </p>
                    ) : (
                      <p className="text-muted-foreground">
                        Awaiting final administrative action.
                      </p>
                    )}
                    {selectedIncident.resolvedAt && (
                      <p className="text-muted-foreground">
                        Resolved At: {formatDateTime(selectedIncident.resolvedAt)}
                      </p>
                    )}
                  </div>
                </div>

                {selectedIncident.userSelectedSeverity &&
                  selectedIncident.aiSuggestedSeverity &&
                  selectedIncident.userSelectedSeverity !== selectedIncident.aiSuggestedSeverity && (
                    <div className="p-3 rounded-lg border border-warning/35 bg-warning/10 text-xs text-foreground leading-relaxed">
                      <strong>Severity Disagreement:</strong> Reporter selected{" "}
                      <span className="font-semibold">
                        {formatLabel(selectedIncident.userSelectedSeverity)}
                      </span>
                      , while the automated check suggested{" "}
                      <span className="font-semibold">
                        {formatLabel(selectedIncident.aiSuggestedSeverity)}
                      </span>
                      . Triaged at the higher level ({formatLabel(selectedIncident.severity)}).
                    </div>
                  )}

                <div>
                  <div className="text-xs font-semibold text-muted-foreground mb-1.5">
                    Complaint Description
                  </div>
                  <p className="p-3.5 rounded-lg bg-muted/40 border border-border leading-relaxed whitespace-pre-wrap">
                    {selectedIncident.description}
                  </p>
                </div>

                {(selectedIncident.reviewExplanation || selectedIncident.resolutionFeedback) && (
                  <div className="space-y-3">
                    {selectedIncident.reviewExplanation && (
                      <div>
                        <div className="text-xs font-semibold text-muted-foreground mb-1.5">
                          Classification & Review Notes
                        </div>
                        <p className="p-3.5 rounded-lg bg-muted/40 border border-border leading-relaxed">
                          {selectedIncident.reviewExplanation}
                        </p>
                      </div>
                    )}
                    {selectedIncident.resolutionFeedback && (
                      <div>
                        <div className="text-xs font-semibold text-muted-foreground mb-1.5">
                          Administrative Remarks
                        </div>
                        <p className="p-3.5 rounded-lg bg-beige/40 border border-border leading-relaxed">
                          {selectedIncident.resolutionFeedback}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {selectedIncident.spamReason && (
                  <div className="p-3 rounded-lg border border-destructive/30 bg-destructive/10 text-xs text-foreground">
                    <strong>Moderation / Invalid Reason:</strong> {selectedIncident.spamReason}
                  </div>
                )}

                {selectedIncident.mediaAttachments.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                      <ImageIcon className="h-3.5 w-3.5" />
                      Evidence Metadata
                    </div>
                    <div className="space-y-2">
                      {selectedIncident.mediaAttachments.map((media, idx) => (
                        <div
                          key={`${media.filename}-${idx}`}
                          className="p-3 rounded-lg bg-muted/35 border border-border text-xs space-y-1.5"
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
                              className={
                                media.analyzed
                                  ? "bg-muted text-foreground border-border"
                                  : "bg-[#B87A1E]/12 text-[#8C5B12] dark:text-[#F2C882] border-[#B87A1E]/28"
                              }
                            />
                          </div>
                          {media.summary && (
                            <p className="text-muted-foreground leading-relaxed">{media.summary}</p>
                          )}
                          {media.objectsDetected.length > 0 && (
                            <p className="text-muted-foreground">
                              <strong>Detected:</strong> {media.objectsDetected.join(", ")}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {!selectedIncident.anonymous && (
                  <div className="space-y-2">
                    {!reporterChecked ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-[40px] sm:min-h-[36px]"
                        disabled={revealingReporter}
                        onClick={() => void handleRevealReporter(selectedIncident.id)}
                      >
                        <Lock className="h-3.5 w-3.5 text-primary" />
                        {revealingReporter
                          ? "Loading Reporter Record..."
                          : "Reveal Protected Reporter Details"}
                      </Button>
                    ) : revealedReporter ? (
                      <div className="p-3.5 rounded-lg bg-beige/45 border border-border space-y-1 text-xs">
                        <div className="flex items-center gap-1.5 font-semibold text-foreground">
                          <Lock className="h-3.5 w-3.5 text-primary" />
                          Protected Reporter Details
                        </div>
                        <p>
                          <strong>Name:</strong> {String(revealedReporter.reporterName || "")} ·{" "}
                          <strong>Role:</strong>{" "}
                          {formatLabel(String(revealedReporter.reporterRole || ""))}
                        </p>
                        {Boolean(revealedReporter.universityId) && (
                          <p>
                            <strong>Roll Number / University ID:</strong>{" "}
                            {String(revealedReporter.universityId)}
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
                        No private reporter record found for this complaint.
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

      {/* Action Confirmation & Remarks Modal */}
      <Dialog
        open={Boolean(pendingAction)}
        onOpenChange={(open) => {
          if (!open && !isAnyMutating) {
            setPendingAction(null);
            setActionNotes("");
          }
        }}
      >
        <DialogContent className="max-w-md">
          {pendingAction && actionDialogMeta && (
            <>
              <DialogHeader>
                <DialogTitle>{actionDialogMeta.title}</DialogTitle>
                <DialogDescription>{actionDialogMeta.desc}</DialogDescription>
              </DialogHeader>
              <div className="p-6 space-y-4">
                {actionDialogMeta.showNotes && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">
                      {actionDialogMeta.notesLabel}
                    </label>
                    <Textarea
                      value={actionNotes}
                      onChange={(e) => setActionNotes(e.target.value)}
                      rows={3}
                      placeholder={actionDialogMeta.placeholder}
                    />
                  </div>
                )}
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isAnyMutating}
                    onClick={() => {
                      setPendingAction(null);
                      setActionNotes("");
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant={actionDialogMeta.destructive ? "destructive" : "default"}
                    disabled={isAnyMutating}
                    onClick={handleConfirmPendingAction}
                  >
                    {isAnyMutating ? "Saving..." : actionDialogMeta.label}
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
