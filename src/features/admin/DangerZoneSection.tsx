import { useEffect, useState, type FormEvent } from "react";
import { EmailAuthProvider, reauthenticateWithCredential } from "firebase/auth";
import { toast } from "sonner";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Database,
  Download,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/features/auth/FirebaseProvider";
import {
  deleteResolvedOlderThanInFirestore,
  fetchPurgePreviewCounts,
  previewResolvedOlderThan,
  purgeAllComplaintsInFirestore,
  type PurgePreviewCounts,
  type PurgeProgress,
} from "@/lib/firebase/adminMaintenance";
import {
  countExistingSampleRecords,
  loadTwentySampleComplaintsInFirestore,
  removeSampleDataInFirestore,
  type SampleOperationProgress,
} from "@/lib/firebase/sampleReset";
import { PageCard } from "@/components/shared/DashboardPrimitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatUserFriendlyError } from "@/lib/utils/cn";

interface DangerZoneSectionProps {
  onExportAllCsv: () => Promise<boolean>;
  onDataChanged: () => void;
}

type ActiveAction = null | "load_samples" | "remove_samples" | "retention" | "purge" | "export";

const CONFIRM_PHRASE = "DELETE ALL COMPLAINTS";

export function DangerZoneSection({ onExportAllCsv, onDataChanged }: DangerZoneSectionProps) {
  const { user } = useAuth();
  const [activeAction, setActiveAction] = useState<ActiveAction>(null);

  const [preview, setPreview] = useState<PurgePreviewCounts | null>(null);
  const [sampleCount, setSampleCount] = useState<number>(0);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Sample data (non-destructive card outside red destructive area)
  const [samplePassword, setSamplePassword] = useState("");
  const [sampleProgress, setSampleProgress] = useState<SampleOperationProgress | null>(null);
  const [sampleSuccess, setSampleSuccess] = useState<string | null>(null);
  const [sampleError, setSampleError] = useState<string | null>(null);

  // Retention delete state
  const [retentionDays, setRetentionDays] = useState("180");
  const [retentionPreview, setRetentionPreview] = useState<{
    count: number;
    sensitiveCount: number;
  } | null>(null);
  const [checkingRetention, setCheckingRetention] = useState(false);
  const [retentionAck, setRetentionAck] = useState(false);
  const [retentionPassword, setRetentionPassword] = useState("");
  const [retentionSuccess, setRetentionSuccess] = useState<string | null>(null);
  const [retentionError, setRetentionError] = useState<string | null>(null);

  // Clear all complaints state
  const [csvExported, setCsvExported] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [purgeProgress, setPurgeProgress] = useState<PurgeProgress | null>(null);
  const [purgeDone, setPurgeDone] = useState<PurgeProgress | null>(null);
  const [purgeError, setPurgeError] = useState<string | null>(null);

  const isAnyRunning = activeAction !== null;

  const loadPreview = async () => {
    setLoadingPreview(true);
    setPreviewError(null);
    try {
      const [counts, samples] = await Promise.all([
        fetchPurgePreviewCounts(),
        countExistingSampleRecords(),
      ]);
      setPreview(counts);
      setSampleCount(samples);
    } catch (err) {
      setPreviewError(formatUserFriendlyError(err, "Could not load complaint counts."));
    } finally {
      setLoadingPreview(false);
    }
  };

  useEffect(() => {
    void loadPreview();
  }, []);

  const reauthenticateAdmin = async (rawPassword: string) => {
    if (!user || !user.email) {
      throw new Error("Admin email session is required.");
    }
    const credential = EmailAuthProvider.credential(user.email, rawPassword);
    await reauthenticateWithCredential(user, credential);
  };

  const handleSampleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isAnyRunning) return;
    setSampleError(null);
    setSampleSuccess(null);

    if (!user || !user.email) {
      setSampleError("Admin email session is required.");
      return;
    }
    if (!samplePassword) {
      setSampleError("Enter your admin password to continue.");
      return;
    }

    const removing = sampleCount > 0;
    setActiveAction(removing ? "remove_samples" : "load_samples");
    setSampleProgress(null);

    try {
      await reauthenticateAdmin(samplePassword);

      if (removing) {
        const res = await removeSampleDataInFirestore({
          adminUid: user.uid,
          adminLabel: user.displayName || user.email,
          onProgress: (next) => setSampleProgress({ ...next }),
        });
        setSampleSuccess(
          `Removed ${res.deletedIncidents} sample complaint${
            res.deletedIncidents === 1 ? "" : "s"
          } and linked records. Real complaints were not touched.`
        );
        toast.success(`Removed ${res.deletedIncidents} sample complaints.`);
      } else {
        const res = await loadTwentySampleComplaintsInFirestore({
          adminUid: user.uid,
          adminLabel: user.displayName || user.email,
          onProgress: (next) => setSampleProgress({ ...next }),
        });
        setSampleSuccess(
          `Added ${res.createdIds.length} fictional Indian campus sample complaints across the last 45 days. No existing records were deleted.`
        );
        toast.success(`Loaded ${res.createdIds.length} sample complaints.`);
      }

      setSamplePassword("");
      await loadPreview();
      onDataChanged();
    } catch (err) {
      const msg = formatUserFriendlyError(
        err,
        removing
          ? "Could not remove sample data. Check your admin password."
          : "Could not load sample data. Check your admin password."
      );
      setSampleError(msg);
      toast.error(msg);
    } finally {
      setActiveAction(null);
    }
  };

  const handleExportFirst = async () => {
    if (isAnyRunning) return;
    setPurgeError(null);
    setActiveAction("export");
    try {
      const ok = await onExportAllCsv();
      if (ok) {
        setCsvExported(true);
        toast.success("CSV backup exported (including sample records).");
      }
    } finally {
      setActiveAction(null);
    }
  };

  const handlePurgeAll = async () => {
    if (isAnyRunning) return;
    setPurgeError(null);
    setPurgeDone(null);

    if (!user || !user.email) {
      setPurgeError("Admin email session is required.");
      return;
    }
    if (!csvExported) {
      setPurgeError("Export the full CSV backup first.");
      return;
    }
    if (confirmText.trim() !== CONFIRM_PHRASE) {
      setPurgeError(`Type "${CONFIRM_PHRASE}" exactly to confirm.`);
      return;
    }
    if (!password) {
      setPurgeError("Enter your admin password to reauthenticate.");
      return;
    }

    setActiveAction("purge");
    setPurgeProgress(null);

    try {
      await reauthenticateAdmin(password);

      const finalProgress = await purgeAllComplaintsInFirestore({
        adminUid: user.uid,
        adminLabel: user.displayName || user.email,
        onProgress: (next) => setPurgeProgress({ ...next }),
      });

      setPurgeDone(finalProgress);
      setPassword("");
      setConfirmText("");
      setCsvExported(false);
      toast.success(`Cleared ${finalProgress.deletedIncidents} complaints. Audit log saved.`);
      await loadPreview();
      onDataChanged();
    } catch (err) {
      const msg = formatUserFriendlyError(
        err,
        "Could not clear complaints. Check your password."
      );
      setPurgeError(msg);
      toast.error(msg);
    } finally {
      setActiveAction(null);
    }
  };

  const handlePreviewRetention = async () => {
    if (isAnyRunning) return;
    setCheckingRetention(true);
    setRetentionAck(false);
    setRetentionError(null);
    setRetentionSuccess(null);
    try {
      const result = await previewResolvedOlderThan(Number(retentionDays));
      setRetentionPreview(result);
    } catch (err) {
      const msg = formatUserFriendlyError(err, "Failed to preview old resolved complaints.");
      setRetentionError(msg);
      toast.error(msg);
    } finally {
      setCheckingRetention(false);
    }
  };

  const handleDeleteRetention = async () => {
    if (isAnyRunning || !user || !user.email || !retentionPreview || retentionPreview.count === 0) {
      return;
    }
    setRetentionError(null);
    setRetentionSuccess(null);

    if (!retentionAck) {
      setRetentionError("Tick the confirmation checkbox before deleting.");
      return;
    }
    if (!retentionPassword) {
      setRetentionError("Enter your admin password to reauthenticate.");
      return;
    }

    setActiveAction("retention");
    try {
      await reauthenticateAdmin(retentionPassword);

      const result = await deleteResolvedOlderThanInFirestore({
        days: Number(retentionDays),
        adminUid: user.uid,
        adminLabel: user.displayName || user.email,
      });
      setRetentionSuccess(
        `Deleted ${result.deletedIncidents} resolved complaint${
          result.deletedIncidents === 1 ? "" : "s"
        } older than ${retentionDays} days.`
      );
      toast.success(`Deleted ${result.deletedIncidents} old resolved complaints.`);
      setRetentionPreview(null);
      setRetentionAck(false);
      setRetentionPassword("");
      await loadPreview();
      onDataChanged();
    } catch (err) {
      const msg = formatUserFriendlyError(
        err,
        "Failed to delete old resolved complaints. Check your admin password."
      );
      setRetentionError(msg);
      toast.error(msg);
    } finally {
      setActiveAction(null);
    }
  };

  const totalToDelete = preview
    ? preview.incidents + preview.reviewQueue + preview.reporterPrivate + preview.publicStatus
    : 0;

  const progressDeleted = purgeProgress
    ? purgeProgress.deletedPrivate +
      purgeProgress.deletedReview +
      purgeProgress.deletedPublicStatus +
      purgeProgress.deletedIncidents
    : 0;

  const progressPct =
    purgeProgress && purgeProgress.totalEstimate > 0
      ? Math.min(100, Math.round((progressDeleted / purgeProgress.totalEstimate) * 100))
      : 0;

  const samplePct =
    sampleProgress && sampleProgress.total > 0
      ? Math.min(100, Math.round((sampleProgress.current / sampleProgress.total) * 100))
      : 0;

  return (
    <div className="space-y-6">
      {/* Non-destructive Sample Data Card (OUTSIDE red destructive Danger Zone) */}
      <PageCard className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="h-9 w-9 rounded-lg bg-primary/12 border border-primary/25 flex items-center justify-center text-primary shrink-0">
              <Database className="h-4 w-4" />
            </div>
            <div className="space-y-0.5">
              <h3 className="text-base font-semibold text-foreground">Load sample data</h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {sampleCount > 0
                  ? `${sampleCount} sample complaint${
                      sampleCount === 1 ? "" : "s"
                    } are currently loaded. Remove them below before loading a new set. Real complaints are never affected.`
                  : "Adds 20 fictional Indian campus complaints spread over the last 45 days. This never deletes existing complaints."}
              </p>
            </div>
          </div>
          <div className="text-xs font-medium text-muted-foreground shrink-0">
            Sample records:{" "}
            <span className="font-bold text-foreground tabular-nums">
              {loadingPreview && !preview ? "…" : sampleCount}
            </span>
          </div>
        </div>

        <form onSubmit={(e) => void handleSampleSubmit(e)} className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-end gap-3">
            <div className="space-y-1.5 flex-1 max-w-md">
              <Label htmlFor="sample-password" className="text-xs font-medium text-foreground">
                Admin password
              </Label>
              <Input
                id="sample-password"
                type="password"
                value={samplePassword}
                onChange={(e) => {
                  setSamplePassword(e.target.value);
                  if (sampleError) setSampleError(null);
                }}
                placeholder="Enter your admin password"
                disabled={isAnyRunning}
                autoComplete="current-password"
                className="min-h-[42px]"
              />
            </div>

            {sampleCount > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled
                  className="min-h-[42px] opacity-60"
                >
                  <Database className="h-4 w-4" />
                  Load sample data
                </Button>
                <Button
                  type="submit"
                  variant="outline"
                  disabled={isAnyRunning || !samplePassword}
                  className="min-h-[42px] border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                >
                  {activeAction === "remove_samples" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                  {activeAction === "remove_samples"
                    ? "Removing sample data..."
                    : "Remove sample data"}
                </Button>
              </div>
            ) : (
              <Button
                type="submit"
                disabled={isAnyRunning || !samplePassword}
                className="min-h-[42px] sm:shrink-0"
              >
                {activeAction === "load_samples" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Database className="h-4 w-4" />
                )}
                {activeAction === "load_samples" ? "Loading sample data..." : "Load sample data"}
              </Button>
            )}
          </div>
        </form>

        {sampleProgress && (activeAction === "load_samples" || activeAction === "remove_samples") && (
          <div className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-foreground">{sampleProgress.stage}</span>
              <span className="font-mono tabular-nums text-muted-foreground">{samplePct}%</span>
            </div>
            <div className="h-2 rounded-full bg-muted overflow-hidden">
              <div
                className="h-full bg-primary transition-all duration-200"
                style={{ width: `${samplePct}%` }}
              />
            </div>
          </div>
        )}

        {sampleError && (
          <div className="rounded-lg border border-destructive/35 bg-destructive/10 p-3 text-xs text-destructive">
            {sampleError}
          </div>
        )}

        {sampleSuccess && !isAnyRunning && (
          <div className="rounded-xl border border-success/35 bg-success/10 p-3.5 text-xs text-foreground">
            {sampleSuccess}
          </div>
        )}
      </PageCard>

      {/* Red Destructive Danger Zone Area */}
      <div className="rounded-2xl border border-destructive/35 bg-destructive/5 p-4 sm:p-5 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-destructive">
            <ShieldAlert className="h-5 w-5 shrink-0" />
            <h3 className="text-sm font-bold uppercase tracking-wide">Danger Zone</h3>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loadingPreview || isAnyRunning}
            onClick={() => void loadPreview()}
            className="shrink-0 min-h-[38px]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingPreview ? "animate-spin" : ""}`} />
            Refresh counts
          </Button>
        </div>

        {/* Retention cleanup */}
        <PageCard className="p-5 sm:p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="h-9 w-9 rounded-lg bg-beige border border-border flex items-center justify-center text-foreground shrink-0">
              <CalendarClock className="h-4 w-4" />
            </div>
            <div className="space-y-0.5">
              <h4 className="text-base font-semibold text-foreground">
                Delete resolved complaints older than
              </h4>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Removes only resolved complaints (plus linked private, review, and tracking records)
                older than your chosen window. Audit logs and counters stay intact.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end gap-3">
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Retention window</Label>
              <Select
                value={retentionDays}
                disabled={isAnyRunning}
                onValueChange={(val) => {
                  setRetentionDays(val);
                  setRetentionPreview(null);
                  setRetentionAck(false);
                  setRetentionPassword("");
                  setRetentionError(null);
                }}
              >
                <SelectTrigger className="w-full sm:w-44 min-h-[42px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="30">30 days</SelectItem>
                  <SelectItem value="90">90 days</SelectItem>
                  <SelectItem value="180">180 days</SelectItem>
                  <SelectItem value="365">365 days</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Button
              type="button"
              variant="outline"
              disabled={checkingRetention || isAnyRunning}
              onClick={() => void handlePreviewRetention()}
              className="min-h-[42px]"
            >
              {checkingRetention ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              Preview matching records
            </Button>
          </div>

          {retentionPreview && (
            <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-3 text-xs">
              <div className="font-semibold text-foreground">
                {retentionPreview.count} resolved complaint
                {retentionPreview.count === 1 ? "" : "s"} older than {retentionDays} days found.
              </div>
              {retentionPreview.sensitiveCount > 0 && (
                <p className="bg-warning/15 border border-warning/40 rounded-lg p-2.5 text-foreground leading-relaxed">
                  <strong>Retention warning:</strong> {retentionPreview.sensitiveCount} of these are
                  sensitive (ragging, sexual harassment, or harassment). Confirm your college policy
                  allows removing them.
                </p>
              )}
              {retentionPreview.count > 0 && (
                <div className="space-y-3">
                  <div className="space-y-1.5 max-w-sm">
                    <Label htmlFor="retention-password" className="text-xs font-medium text-foreground">
                      Admin password (reauthenticate)
                    </Label>
                    <Input
                      id="retention-password"
                      type="password"
                      value={retentionPassword}
                      onChange={(e) => {
                        setRetentionPassword(e.target.value);
                        if (retentionError) setRetentionError(null);
                      }}
                      placeholder="Enter your admin password"
                      disabled={isAnyRunning}
                      autoComplete="current-password"
                      className="min-h-[42px]"
                    />
                  </div>
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={retentionAck}
                      disabled={isAnyRunning}
                      onChange={(e) => setRetentionAck(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded accent-destructive shrink-0"
                    />
                    <span className="text-foreground">
                      I confirm these {retentionPreview.count} resolved complaints should be
                      permanently deleted.
                    </span>
                  </label>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={!retentionAck || !retentionPassword || isAnyRunning}
                    onClick={() => void handleDeleteRetention()}
                    className="min-h-[42px]"
                  >
                    {activeAction === "retention" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                    {activeAction === "retention"
                      ? "Deleting..."
                      : `Delete ${retentionPreview.count} old complaints`}
                  </Button>
                </div>
              )}
            </div>
          )}

          {retentionError && (
            <div className="rounded-lg border border-destructive/35 bg-destructive/10 p-3 text-xs text-destructive">
              {retentionError}
            </div>
          )}

          {retentionSuccess && activeAction !== "retention" && (
            <div className="rounded-xl border border-success/35 bg-success/10 p-3.5 text-xs text-foreground">
              {retentionSuccess}
            </div>
          )}
        </PageCard>

        {/* Clear all complaints */}
        <PageCard className="p-5 sm:p-6 border-destructive/40 space-y-5">
          <div className="flex items-start gap-3">
            <div className="h-9 w-9 rounded-lg bg-destructive/15 border border-destructive/35 flex items-center justify-center text-destructive shrink-0">
              <Trash2 className="h-4 w-4" />
            </div>
            <div className="space-y-0.5">
              <h4 className="text-base font-bold text-destructive">Clear all complaints</h4>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Permanently deletes all complaints (including sample records), linked private
                reporter records, review queue items (including orphans), and public tracking
                statuses. Accounts, counters, and audit logs are preserved.
              </p>
            </div>
          </div>

          {previewError && (
            <div className="rounded-lg border border-destructive/35 bg-destructive/10 p-3 text-xs text-destructive">
              {previewError}
            </div>
          )}

          {preview && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs">
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <div className="text-muted-foreground">Complaints</div>
                <div className="text-lg font-bold tabular-nums text-foreground">
                  {preview.incidents}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <div className="text-muted-foreground">Review items</div>
                <div className="text-lg font-bold tabular-nums text-foreground">
                  {preview.reviewQueue}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <div className="text-muted-foreground">Private reporter</div>
                <div className="text-lg font-bold tabular-nums text-foreground">
                  {preview.reporterPrivate}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <div className="text-muted-foreground">Tracking docs</div>
                <div className="text-lg font-bold tabular-nums text-foreground">
                  {preview.publicStatus}
                </div>
              </div>
              <div className="rounded-lg border border-success/30 bg-success/10 p-3">
                <div className="text-muted-foreground">Audit logs kept</div>
                <div className="text-lg font-bold tabular-nums text-foreground">
                  {preview.auditLogsPreserved}
                </div>
              </div>
            </div>
          )}

          {preview && preview.sensitiveCount > 0 && (
            <div className="rounded-xl border border-warning/45 bg-warning/10 p-3.5 flex items-start gap-2.5 text-xs text-foreground">
              <AlertTriangle className="h-4 w-4 text-[#8C5B12] dark:text-[#F2C882] shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <strong>Sensitive records present ({preview.sensitiveCount}):</strong> Includes
                ragging, sexual harassment, or harassment complaints. Under UGC / ICC record-keeping
                rules, keep an offline archive before clearing.
              </div>
            </div>
          )}

          <div className="space-y-4 border-t border-border pt-4">
            {/* Step 1: CSV Export (always includes sample records) */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-border bg-muted/25 p-3.5">
              <div className="text-xs space-y-0.5">
                <div className="font-semibold text-foreground flex items-center gap-1.5">
                  {csvExported && <CheckCircle2 className="h-4 w-4 text-success" />}
                  Step 1: Export CSV backup first
                </div>
                <p className="text-muted-foreground">
                  Includes sample records. Required before the delete button unlocks.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isAnyRunning}
                onClick={() => void handleExportFirst()}
                className="shrink-0 min-h-[42px]"
              >
                {activeAction === "export" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                {activeAction === "export"
                  ? "Exporting..."
                  : csvExported
                  ? "Export again"
                  : "Export CSV backup"}
              </Button>
            </div>

            {/* Step 2 & 3: Reauth + phrase */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="purge-password" className="text-xs font-medium text-foreground">
                  Step 2: Admin password (reauthenticate)
                </Label>
                <Input
                  id="purge-password"
                  type="password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (purgeError) setPurgeError(null);
                  }}
                  placeholder="Enter your password"
                  disabled={isAnyRunning || !csvExported}
                  autoComplete="current-password"
                  className="min-h-[42px]"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="purge-phrase" className="text-xs font-medium text-foreground">
                  Step 3: Type <code className="font-mono font-bold">{CONFIRM_PHRASE}</code>
                </Label>
                <Input
                  id="purge-phrase"
                  value={confirmText}
                  onChange={(e) => {
                    setConfirmText(e.target.value);
                    if (purgeError) setPurgeError(null);
                  }}
                  placeholder={CONFIRM_PHRASE}
                  disabled={isAnyRunning || !csvExported}
                  className="font-mono uppercase min-h-[42px]"
                  autoComplete="off"
                />
              </div>
            </div>

            {purgeProgress && activeAction === "purge" && (
              <div className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-foreground">{purgeProgress.phase}</span>
                  <span className="font-mono tabular-nums text-muted-foreground">{progressPct}%</span>
                </div>
                <div className="h-2 rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full bg-destructive transition-all duration-200"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <div className="text-[11px] text-muted-foreground tabular-nums">
                  Deleted: {purgeProgress.deletedIncidents} complaints ·{" "}
                  {purgeProgress.deletedReview} review · {purgeProgress.deletedPrivate} private ·{" "}
                  {purgeProgress.deletedPublicStatus} tracking
                </div>
              </div>
            )}

            {purgeError && (
              <div className="rounded-lg border border-destructive/35 bg-destructive/10 p-3 text-xs text-destructive">
                {purgeError}
              </div>
            )}

            {purgeDone && activeAction !== "purge" && (
              <div className="rounded-xl border border-success/35 bg-success/10 p-3.5 text-xs text-foreground">
                Operation <code className="font-mono font-semibold">{purgeDone.operationId}</code>{" "}
                finished. Deleted {purgeDone.deletedIncidents} complaints, {purgeDone.deletedReview}{" "}
                review items, {purgeDone.deletedPrivate} private records, and{" "}
                {purgeDone.deletedPublicStatus} tracking records. Audit log recorded.
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <span className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 shrink-0" />
                Will remove {totalToDelete} database document{totalToDelete === 1 ? "" : "s"}. Cannot
                be undone.
              </span>
              <Button
                type="button"
                variant="destructive"
                disabled={
                  isAnyRunning ||
                  !csvExported ||
                  confirmText.trim() !== CONFIRM_PHRASE ||
                  !password ||
                  totalToDelete === 0
                }
                onClick={() => void handlePurgeAll()}
                className="min-h-[42px] shrink-0"
              >
                {activeAction === "purge" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                {activeAction === "purge" ? "Clearing records..." : "Delete all complaints"}
              </Button>
            </div>
          </div>
        </PageCard>
      </div>
    </div>
  );
}
