import { useCallback, useEffect, useState } from "react";
import { EmailAuthProvider, reauthenticateWithCredential } from "firebase/auth";
import { toast } from "sonner";
import {
  AlertTriangle,
  Database,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { getAdminAuth } from "@/lib/firebase/client";
import { fetchAdminCollectionCounts } from "@/lib/firebase/incidentRepository";
import { PageCard, StatusBadge } from "@/components/shared/DashboardPrimitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatUserFriendlyError } from "@/lib/utils/cn";

const CONFIRMATION_PHRASE = "DELETE ALL COMPLAINTS";

interface CollectionSummary {
  incidents: number;
  reviewQueue: number;
  auditLogs: number;
  sampleIncidents: number;
}

interface PurgePreviewResponse {
  totalComplaints: number;
  totalReviewRecords: number;
  orphanedReviewRecords: number;
  totalNestedReporterRecords: number;
  otherNestedRecords: number;
  totalRecordsToDelete: number;
  preservedAuditLogsCount: number;
}

interface DataManagementSectionProps {
  adminEmail: string | null | undefined;
  onPurgeComplete: () => void;
}

export function DataManagementSection({
  adminEmail,
  onPurgeComplete,
}: DataManagementSectionProps) {
  const [counts, setCounts] = useState<CollectionSummary | null>(null);
  const [countsLoading, setCountsLoading] = useState(true);
  const [countsError, setCountsError] = useState<string | null>(null);

  const [preview, setPreview] = useState<PurgePreviewResponse | null>(null);
  const [backendStatusError, setBackendStatusError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [reauthOpen, setReauthOpen] = useState(false);
  const [reauthPassword, setReauthPassword] = useState("");
  const [reauthBusy, setReauthBusy] = useState(false);
  const [reauthError, setReauthError] = useState<string | null>(null);
  const [reauthenticatedAt, setReauthenticatedAt] = useState<number | null>(null);

  const [confirmText, setConfirmText] = useState("");
  const [purgeBusy, setPurgeBusy] = useState(false);
  const [purgeMessage, setPurgeMessage] = useState<string | null>(null);

  const loadCounts = useCallback(async () => {
    setCountsLoading(true);
    setCountsError(null);
    try {
      const next = await fetchAdminCollectionCounts();
      setCounts(next);
    } catch (err) {
      setCountsError(
        formatUserFriendlyError(err, "Unable to read live collection counts from Firestore.")
      );
    } finally {
      setCountsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCounts();
  }, [loadCounts]);

  const getFreshAdminToken = async (forceRefresh = false): Promise<string> => {
    const adminUser = getAdminAuth().currentUser;
    if (!adminUser) {
      throw new Error("Administrator session expired. Please sign in again.");
    }
    return adminUser.getIdToken(forceRefresh);
  };

  const handleFetchServerPreview = async () => {
    setPreviewLoading(true);
    setBackendStatusError(null);
    setPurgeMessage(null);
    setPreview(null);
    try {
      const token = await getFreshAdminToken(false);
      const res = await fetch("/api/v1/admin/complaints/purge-preview", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      });
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        const msg =
          typeof body.error === "string"
            ? body.error
            : `Preview endpoint returned HTTP ${res.status}.`;
        const upgradeNote =
          typeof body.upgradeInstructions === "string" ? ` ${body.upgradeInstructions}` : "";
        setBackendStatusError(`${msg}${upgradeNote}`);
        return;
      }
      setPreview(body as unknown as PurgePreviewResponse);
      toast.success("Server-side deletion preview verified.");
    } catch (err) {
      setBackendStatusError(
        formatUserFriendlyError(err, "Unable to reach the administrator purge backend.")
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleReauthenticate = async (e: React.FormEvent) => {
    e.preventDefault();
    const adminUser = getAdminAuth().currentUser;
    if (!adminUser || !adminUser.email) {
      setReauthError("No active administrator session found.");
      return;
    }
    setReauthBusy(true);
    setReauthError(null);
    try {
      const credential = EmailAuthProvider.credential(adminUser.email, reauthPassword);
      await reauthenticateWithCredential(adminUser, credential);
      await adminUser.getIdToken(true);
      setReauthenticatedAt(Date.now());
      setReauthPassword("");
      setReauthOpen(false);
      toast.success("Administrator identity reauthenticated.");
    } catch (err) {
      setReauthError(formatUserFriendlyError(err, "Password verification failed."));
    } finally {
      setReauthBusy(false);
    }
  };

  const handleExecutePurge = async () => {
    if (confirmText.trim() !== CONFIRMATION_PHRASE) {
      toast.error(`Type ${CONFIRMATION_PHRASE} exactly to confirm.`);
      return;
    }
    setPurgeBusy(true);
    setBackendStatusError(null);
    setPurgeMessage(null);
    try {
      const token = await getFreshAdminToken(true);
      const idempotencyKey = `purge-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const res = await fetch("/api/v1/admin/complaints/purge", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          confirmation: confirmText.trim(),
          expectedTotal: preview?.totalRecordsToDelete,
          idempotencyKey,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        const msg =
          typeof body.error === "string"
            ? body.error
            : `Purge request rejected (HTTP ${res.status}).`;
        const upgradeNote =
          typeof body.upgradeInstructions === "string" ? ` ${body.upgradeInstructions}` : "";
        setBackendStatusError(`${msg}${upgradeNote}`);
        toast.error(msg);
        return;
      }
      setPurgeMessage(
        `Operation completed (${String(body.operationId || body.jobId || "")}).`
      );
      setConfirmText("");
      setPreview(null);
      await loadCounts();
      onPurgeComplete();
      toast.success("All complaint records permanently deleted.");
    } catch (err) {
      setBackendStatusError(
        formatUserFriendlyError(err, "Purge request failed before completion.")
      );
    } finally {
      setPurgeBusy(false);
    }
  };

  const isReauthFresh =
    reauthenticatedAt !== null && Date.now() - reauthenticatedAt < 5 * 60 * 1000;
  const canConfirmPurge =
    Boolean(preview) &&
    isReauthFresh &&
    confirmText.trim() === CONFIRMATION_PHRASE &&
    !purgeBusy;

  return (
    <div className="space-y-6">
      <PageCard className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-foreground flex items-center gap-2">
              <Database className="h-4 w-4 text-primary" />
              Live Firestore Collection Summary
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Exact counts read directly from the connected Firestore database.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={countsLoading}
            onClick={() => void loadCounts()}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${countsLoading ? "animate-spin" : ""}`} />
            Refresh Counts
          </Button>
        </div>

        {countsError && (
          <div className="p-3 rounded-lg border border-destructive/30 bg-destructive/10 text-xs text-foreground">
            {countsError}
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-xl border border-border bg-muted/30">
            <div className="text-xs text-muted-foreground">Complaints (`incidents`)</div>
            <div className="text-2xl font-bold tabular-nums text-foreground mt-1">
              {counts ? counts.incidents.toLocaleString("en-IN") : "—"}
            </div>
          </div>
          <div className="p-4 rounded-xl border border-border bg-muted/30">
            <div className="text-xs text-muted-foreground">Review Queue (`reviewQueue`)</div>
            <div className="text-2xl font-bold tabular-nums text-foreground mt-1">
              {counts ? counts.reviewQueue.toLocaleString("en-IN") : "—"}
            </div>
          </div>
          <div className="p-4 rounded-xl border border-border bg-muted/30">
            <div className="text-xs text-muted-foreground">Tagged Sample Records</div>
            <div className="text-2xl font-bold tabular-nums text-foreground mt-1">
              {counts ? counts.sampleIncidents.toLocaleString("en-IN") : "—"}
            </div>
          </div>
          <div className="p-4 rounded-xl border border-success/30 bg-success/8">
            <div className="text-xs text-muted-foreground">Audit Logs (Preserved)</div>
            <div className="text-2xl font-bold tabular-nums text-foreground mt-1">
              {counts ? counts.auditLogs.toLocaleString("en-IN") : "—"}
            </div>
          </div>
        </div>
      </PageCard>

      <PageCard className="p-5 sm:p-6 border-destructive/35 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-destructive shrink-0" />
              <h3 className="text-base font-semibold text-foreground">
                Delete All Complaint Records
              </h3>
            </div>
            <p className="text-xs text-muted-foreground max-w-2xl leading-relaxed">
              Permanent recursive purge handled strictly by the protected Express backend using
              Firebase Admin SDK. Bulk deletion is never executed directly from the browser.
            </p>
          </div>
          <StatusBadge
            label="Backend Protected"
            className="bg-beige text-beige-foreground border-border shrink-0"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="p-3.5 rounded-lg border border-destructive/25 bg-destructive/6 space-y-1">
            <div className="font-semibold text-foreground">Deletion Scope (When Enabled)</div>
            <ul className="list-disc pl-4 text-muted-foreground space-y-0.5">
              <li>All documents in <code>incidents</code></li>
              <li>Nested <code>private/reporter</code> &amp; complaint-owned records</li>
              <li>Linked &amp; orphaned <code>reviewQueue</code> records</li>
            </ul>
          </div>
          <div className="p-3.5 rounded-lg border border-success/25 bg-success/8 space-y-1">
            <div className="font-semibold text-foreground">Always Preserved</div>
            <ul className="list-disc pl-4 text-muted-foreground space-y-0.5">
              <li>Administrator &amp; user authentication accounts</li>
              <li>Unrelated Firestore collections &amp; settings</li>
              <li>Existing <code>auditLogs</code> (plus new purge audit record)</li>
            </ul>
          </div>
        </div>

        {backendStatusError && (
          <div className="p-4 rounded-xl border border-warning/40 bg-warning/10 flex items-start gap-3 text-xs leading-relaxed text-foreground">
            <AlertTriangle className="h-4 w-4 text-[#8C5B12] dark:text-[#F2C882] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-semibold">Server-Side Purge Unavailable</div>
              <p>{backendStatusError}</p>
            </div>
          </div>
        )}

        {purgeMessage && (
          <div className="p-3.5 rounded-xl border border-success/35 bg-success/10 text-xs text-foreground">
            <ShieldCheck className="h-4 w-4 text-success inline mr-1.5" />
            {purgeMessage}
          </div>
        )}

        {/* Step-by-step confirmation workflow */}
        <div className="space-y-4 pt-2 border-t border-border">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs">
              <span className="font-semibold text-foreground">Step 1:</span>{" "}
              <span className="text-muted-foreground">
                Reauthenticate as <span className="font-mono text-foreground">{adminEmail}</span> (valid for 5 minutes)
              </span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setReauthError(null);
                setReauthPassword("");
                setReauthOpen(true);
              }}
            >
              <Lock className="h-3.5 w-3.5" />
              {isReauthFresh ? "Reauthenticated" : "Reauthenticate"}
            </Button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs">
              <span className="font-semibold text-foreground">Step 2:</span>{" "}
              <span className="text-muted-foreground">
                Request exact recursive purge preview from the Express backend
              </span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={previewLoading}
              onClick={() => void handleFetchServerPreview()}
            >
              <Database className="h-3.5 w-3.5" />
              {previewLoading ? "Checking Backend..." : "Load Server Preview"}
            </Button>
          </div>

          {preview && (
            <div className="p-4 rounded-xl border border-border bg-muted/40 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <div className="text-muted-foreground">Complaints</div>
                <div className="font-bold text-foreground tabular-nums">
                  {preview.totalComplaints.toLocaleString("en-IN")}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">Review Records (incl. orphan)</div>
                <div className="font-bold text-foreground tabular-nums">
                  {preview.totalReviewRecords.toLocaleString("en-IN")} ({preview.orphanedReviewRecords} orphan)
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">Nested Reporter Docs</div>
                <div className="font-bold text-foreground tabular-nums">
                  {preview.totalNestedReporterRecords.toLocaleString("en-IN")}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">Total to Delete</div>
                <div className="font-bold text-destructive tabular-nums">
                  {preview.totalRecordsToDelete.toLocaleString("en-IN")}
                </div>
              </div>
              <div className="col-span-2">
                <div className="text-muted-foreground">Audit Logs Preserved</div>
                <div className="font-bold text-success tabular-nums">
                  {preview.preservedAuditLogsCount.toLocaleString("en-IN")} existing records preserved
                </div>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="purge-confirm-input" className="text-xs text-foreground">
              <span className="font-semibold">Step 3:</span> Type{" "}
              <code className="px-1.5 py-0.5 rounded bg-muted font-mono text-destructive">
                {CONFIRMATION_PHRASE}
              </code>{" "}
              to confirm permanent deletion
            </Label>
            <Input
              id="purge-confirm-input"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={CONFIRMATION_PHRASE}
              autoComplete="off"
              className="max-w-md font-mono"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <p className="text-[11px] text-muted-foreground">
              Step 4: Requires fresh reauthentication, verified backend preview, and exact confirmation text.
            </p>
            <Button
              type="button"
              variant="destructive"
              disabled={!canConfirmPurge}
              onClick={() => void handleExecutePurge()}
            >
              <Trash2 className="h-4 w-4" />
              {purgeBusy ? "Deleting..." : "Confirm Permanent Deletion"}
            </Button>
          </div>
        </div>
      </PageCard>

      <Dialog open={reauthOpen} onOpenChange={(open) => !reauthBusy && setReauthOpen(open)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reauthenticate Administrator</DialogTitle>
            <DialogDescription>
              Confirm your password to mint a fresh sign-in timestamp before sensitive data operations.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleReauthenticate(e)} className="p-6 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="reauth-password" className="text-xs">
                Administrator Password
              </Label>
              <Input
                id="reauth-password"
                type="password"
                value={reauthPassword}
                onChange={(e) => setReauthPassword(e.target.value)}
                required
                autoFocus
              />
            </div>
            {reauthError && (
              <div className="p-2.5 rounded-lg border border-destructive/30 bg-destructive/10 text-xs text-destructive">
                {reauthError}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={reauthBusy}
                onClick={() => setReauthOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={reauthBusy || !reauthPassword}>
                {reauthBusy ? "Verifying..." : "Verify Password"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
