import { useEffect, useState } from "react";
import { EmailAuthProvider, reauthenticateWithCredential } from "firebase/auth";
import { toast } from "sonner";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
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
  resetAllAndLoadTenSamplesInFirestore,
  type ResetAndSeedProgress,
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

const CONFIRM_PHRASE = "DELETE ALL COMPLAINTS";
const RESET_PHRASE = "RESET DEMO DATA";

export function DangerZoneSection({ onExportAllCsv, onDataChanged }: DangerZoneSectionProps) {
  const { user } = useAuth();
  const [preview, setPreview] = useState<PurgePreviewCounts | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Reset & Load 10 Sample Complaints state
  const [resetPassword, setResetPassword] = useState("");
  const [resetPhrase, setResetPhrase] = useState("");
  const [resetting, setResetting] = useState(false);
  const [resetProgress, setResetProgress] = useState<ResetAndSeedProgress | null>(null);
  const [resetResult, setResetResult] = useState<{
    deletedIncidents: number;
    createdCount: number;
  } | null>(null);

  const [exportingCsv, setExportingCsv] = useState(false);
  const [csvExported, setCsvExported] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [purging, setPurging] = useState(false);
  const [purgeProgress, setPurgeProgress] = useState<PurgeProgress | null>(null);
  const [purgeDone, setPurgeDone] = useState<PurgeProgress | null>(null);

  // Retention delete state
  const [retentionDays, setRetentionDays] = useState("180");
  const [retentionPreview, setRetentionPreview] = useState<{
    count: number;
    sensitiveCount: number;
  } | null>(null);
  const [checkingRetention, setCheckingRetention] = useState(false);
  const [retentionAck, setRetentionAck] = useState(false);
  const [deletingRetention, setDeletingRetention] = useState(false);

  const loadPreview = async () => {
    setLoadingPreview(true);
    setPreviewError(null);
    try {
      const counts = await fetchPurgePreviewCounts();
      setPreview(counts);
    } catch (err) {
      setPreviewError(formatUserFriendlyError(err, "Could not load complaint counts."));
    } finally {
      setLoadingPreview(false);
    }
  };

  useEffect(() => {
    void loadPreview();
  }, []);

  const handleExportFirst = async () => {
    setExportingCsv(true);
    try {
      const ok = await onExportAllCsv();
      if (ok) {
        setCsvExported(true);
        toast.success("CSV backup exported. You may now proceed with clearing records.");
      }
    } finally {
      setExportingCsv(false);
    }
  };

  const handleResetAndLoadSamples = async () => {
    if (!user || !user.email) {
      toast.error("Admin email session is required.");
      return;
    }
    if (resetPhrase.trim() !== RESET_PHRASE) {
      toast.error(`Type "${RESET_PHRASE}" exactly to confirm.`);
      return;
    }
    if (!resetPassword) {
      toast.error("Enter your admin password to reauthenticate.");
      return;
    }

    setResetting(true);
    setResetResult(null);
    setResetProgress(null);

    try {
      const credential = EmailAuthProvider.credential(user.email, resetPassword);
      await reauthenticateWithCredential(user, credential);

      const res = await resetAllAndLoadTenSamplesInFirestore({
        adminUid: user.uid,
        adminLabel: user.displayName || user.email,
        onProgress: (next) => setResetProgress({ ...next }),
      });

      setResetResult({
        deletedIncidents: res.deletedIncidents,
        createdCount: res.createdIds.length,
      });
      setResetPassword("");
      setResetPhrase("");
      toast.success(
        `Deleted ${res.deletedIncidents} old complaints and loaded ${res.createdIds.length} Indian campus sample complaints.`
      );
      await loadPreview();
      onDataChanged();
    } catch (err) {
      toast.error(
        formatUserFriendlyError(err, "Could not reset complaints. Check your admin password.")
      );
    } finally {
      setResetting(false);
    }
  };

  const handlePurgeAll = async () => {
    if (!user || !user.email) {
      toast.error("Admin email session is required.");
      return;
    }
    if (!csvExported) {
      toast.error("Export the full CSV backup first.");
      return;
    }
    if (confirmText.trim() !== CONFIRM_PHRASE) {
      toast.error(`Type "${CONFIRM_PHRASE}" exactly to confirm.`);
      return;
    }
    if (!password) {
      toast.error("Enter your admin password to reauthenticate.");
      return;
    }

    setPurging(true);
    setPurgeDone(null);
    setPurgeProgress(null);

    try {
      const credential = EmailAuthProvider.credential(user.email, password);
      await reauthenticateWithCredential(user, credential);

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
      toast.error(formatUserFriendlyError(err, "Could not clear complaints. Check your password."));
    } finally {
      setPurging(false);
    }
  };

  const handlePreviewRetention = async () => {
    setCheckingRetention(true);
    setRetentionAck(false);
    try {
      const result = await previewResolvedOlderThan(Number(retentionDays));
      setRetentionPreview(result);
    } catch (err) {
      toast.error(formatUserFriendlyError(err, "Failed to preview old resolved complaints."));
    } finally {
      setCheckingRetention(false);
    }
  };

  const handleDeleteRetention = async () => {
    if (!user || !retentionPreview || retentionPreview.count === 0 || !retentionAck) return;
    setDeletingRetention(true);
    try {
      const result = await deleteResolvedOlderThanInFirestore({
        days: Number(retentionDays),
        adminUid: user.uid,
        adminLabel: user.displayName || user.email || "Admin",
      });
      toast.success(`Deleted ${result.deletedIncidents} old resolved complaints.`);
      setRetentionPreview(null);
      setRetentionAck(false);
      await loadPreview();
      onDataChanged();
    } catch (err) {
      toast.error(formatUserFriendlyError(err, "Failed to delete old resolved complaints."));
    } finally {
      setDeletingRetention(false);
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

  return (
    <div className="space-y-6">
      {/* One-action Reset & Load 10 Sample Indian Campus Complaints */}
      <PageCard className="p-5 sm:p-6 border-primary/40 bg-primary/5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="h-9 w-9 rounded-lg bg-primary/15 border border-primary/35 flex items-center justify-center text-primary shrink-0">
              <RefreshCw className={`h-4 w-4 ${resetting ? "animate-spin" : ""}`} />
            </div>
            <div className="space-y-0.5">
              <h3 className="text-base font-bold text-foreground">
                Delete all previous complaints &amp; load 10 sample complaints
              </h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Permanently deletes every existing complaint (including private reporter records,
                review items, and tracking statuses), then automatically loads 10 fresh Indian
                campus complaints across categories (2 new, 3 in review, 3 resolved, 2 spam).
              </p>
            </div>
          </div>
          {preview && (
            <div className="text-xs font-medium text-muted-foreground shrink-0">
              Current complaints:{" "}
              <span className="font-bold text-foreground tabular-nums">{preview.incidents}</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="reset-password" className="text-xs font-medium text-foreground">
              Admin password (reauthenticate)
            </Label>
            <Input
              id="reset-password"
              type="password"
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
              placeholder="Enter your admin password"
              disabled={resetting || purging}
              autoComplete="current-password"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="reset-phrase" className="text-xs font-medium text-foreground">
              Type <code className="font-mono font-bold">{RESET_PHRASE}</code>
            </Label>
            <Input
              id="reset-phrase"
              value={resetPhrase}
              onChange={(e) => setResetPhrase(e.target.value)}
              placeholder={RESET_PHRASE}
              disabled={resetting || purging}
              className="font-mono uppercase"
              autoComplete="off"
            />
          </div>
        </div>

        {resetProgress && (
          <div className="rounded-xl border border-border bg-card p-3.5 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-foreground">{resetProgress.stage}</span>
              <span className="font-mono tabular-nums text-muted-foreground">
                {resetProgress.current}/{resetProgress.total}
              </span>
            </div>
            <div className="h-2 rounded-full bg-muted overflow-hidden">
              <div
                className="h-full bg-primary transition-all duration-200"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round((resetProgress.current / Math.max(1, resetProgress.total)) * 100)
                  )}%`,
                }}
              />
            </div>
          </div>
        )}

        {resetResult && !resetting && (
          <div className="rounded-xl border border-success/35 bg-success/10 p-3.5 text-xs text-foreground">
            Done. Deleted <strong>{resetResult.deletedIncidents}</strong> old complaints and
            loaded <strong>{resetResult.createdCount}</strong> fresh Indian campus complaints.
          </div>
        )}

        <div className="flex justify-end">
          <Button
            type="button"
            disabled={
              resetting ||
              purging ||
              !resetPassword ||
              resetPhrase.trim() !== RESET_PHRASE
            }
            onClick={() => void handleResetAndLoadSamples()}
            className="min-h-[42px]"
          >
            {resetting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            {resetting ? "Resetting & loading samples..." : "Reset & Load 10 Samples"}
          </Button>
        </div>
      </PageCard>

      {/* Retention cleanup */}
      <PageCard className="p-5 sm:p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="h-9 w-9 rounded-lg bg-beige border border-border flex items-center justify-center text-foreground shrink-0">
            <CalendarClock className="h-4 w-4" />
          </div>
          <div className="space-y-0.5">
            <h3 className="text-base font-semibold text-foreground">
              Delete resolved complaints older than
            </h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Removes only resolved complaints (plus linked private, review, and tracking records)
              older than your chosen window. Audit logs and counters stay intact.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Retention window</Label>
            <Select
              value={retentionDays}
              onValueChange={(val) => {
                setRetentionDays(val);
                setRetentionPreview(null);
                setRetentionAck(false);
              }}
            >
              <SelectTrigger className="w-44">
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
            disabled={checkingRetention || deletingRetention}
            onClick={() => void handlePreviewRetention()}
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
              <p className="text-warning-foreground bg-warning/15 border border-warning/40 rounded-lg p-2.5 text-foreground leading-relaxed">
                <strong>Retention warning:</strong> {retentionPreview.sensitiveCount} of these are
                sensitive (ragging, sexual harassment, or harassment). Confirm your college policy
                allows removing them.
              </p>
            )}
            {retentionPreview.count > 0 && (
              <>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={retentionAck}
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
                  disabled={!retentionAck || deletingRetention}
                  onClick={() => void handleDeleteRetention()}
                >
                  {deletingRetention ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  {deletingRetention
                    ? "Deleting..."
                    : `Delete ${retentionPreview.count} old complaints`}
                </Button>
              </>
            )}
          </div>
        )}
      </PageCard>

      {/* Clear all complaints */}
      <PageCard className="p-5 sm:p-6 border-destructive/40 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="h-9 w-9 rounded-lg bg-destructive/15 border border-destructive/35 flex items-center justify-center text-destructive shrink-0">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div className="space-y-0.5">
              <h3 className="text-base font-bold text-destructive">Clear all complaints</h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Permanently deletes all complaints, linked private reporter records, review queue
                items (including orphans), and public tracking statuses. Accounts, counters, and
                audit logs are preserved.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loadingPreview || purging}
            onClick={() => void loadPreview()}
            className="shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingPreview ? "animate-spin" : ""}`} />
            Refresh counts
          </Button>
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
          {/* Step 1: CSV Export */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-border bg-muted/25 p-3.5">
            <div className="text-xs space-y-0.5">
              <div className="font-semibold text-foreground flex items-center gap-1.5">
                {csvExported && <CheckCircle2 className="h-4 w-4 text-success" />}
                Step 1: Export CSV backup first
              </div>
              <p className="text-muted-foreground">
                Required before the delete button unlocks.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={exportingCsv || purging}
              onClick={() => void handleExportFirst()}
              className="shrink-0"
            >
              {exportingCsv ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              {csvExported ? "Export again" : "Export CSV backup"}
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
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                disabled={purging || !csvExported}
                autoComplete="current-password"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="purge-phrase" className="text-xs font-medium text-foreground">
                Step 3: Type <code className="font-mono font-bold">{CONFIRM_PHRASE}</code>
              </Label>
              <Input
                id="purge-phrase"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder={CONFIRM_PHRASE}
                disabled={purging || !csvExported}
                className="font-mono uppercase"
                autoComplete="off"
              />
            </div>
          </div>

          {purgeProgress && (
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

          {purgeDone && !purging && (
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
                purging ||
                !csvExported ||
                confirmText.trim() !== CONFIRM_PHRASE ||
                !password ||
                totalToDelete === 0
              }
              onClick={() => void handlePurgeAll()}
              className="min-h-[42px] shrink-0"
            >
              {purging ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              {purging ? "Clearing records..." : "Delete all complaints"}
            </Button>
          </div>
        </div>
      </PageCard>
    </div>
  );
}
