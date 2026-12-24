import { useState } from "react";
import {
  ArrowUpCircle,
  CheckCircle2,
  Eye,
  ImageIcon,
  Loader2,
  Lock,
  MapPin,
  RotateCcw,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import type { FirestoreIncidentRecord } from "@/lib/firebase/types";
import { StatusBadge } from "@/components/shared/DashboardPrimitives";
import { Button } from "@/components/ui/button";
import {
  formatDateTime,
  formatLabel,
  severityBadgeClass,
  statusBadgeClass,
} from "@/lib/utils/cn";

export type DrawerActionType = "resolve" | "reopen" | "escalate" | "spam";

interface AdminComplaintDrawerProps {
  incident: FirestoreIncidentRecord | null;
  revealedReporter: Record<string, unknown> | null;
  reporterChecked: boolean;
  revealingReporter: boolean;
  isBusy: boolean;
  deletingSingle: boolean;
  onClose: () => void;
  onRevealReporter: (incidentId: string) => void;
  onAction: (type: DrawerActionType, incident: FirestoreIncidentRecord) => void;
  onDeleteSingle: (incident: FirestoreIncidentRecord) => void;
}

function formatSourceDisplay(source?: string): string {
  if (source === "gemini") return "Gemini AI";
  if (source === "heuristic_fallback") return "Rule-based check";
  return "Unspecified";
}

export function AdminComplaintDrawer({
  incident,
  revealedReporter,
  reporterChecked,
  revealingReporter,
  isBusy,
  deletingSingle,
  onClose,
  onRevealReporter,
  onAction,
  onDeleteSingle,
}: AdminComplaintDrawerProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (!incident) return null;

  const isOpenStatus = incident.status === "unresolved" || incident.status === "in_progress";

  const handleClose = () => {
    setConfirmDelete(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true">
      <div className="fixed inset-0 bg-black/45 backdrop-blur-[1px]" onClick={handleClose} />
      <aside className="relative z-10 w-full max-w-xl bg-card border-l border-border h-full flex flex-col shadow-elevated">
        <div className="px-5 py-4 border-b border-border flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <code className="font-mono text-xs text-muted-foreground">{incident.id}</code>
            <h3 className="text-lg font-bold text-foreground truncate">
              {formatLabel(incident.incidentType)}
            </h3>
            <div className="text-xs text-muted-foreground flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{incident.location}</span>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={handleClose}
            aria-label="Close complaint details"
            className="shrink-0"
          >
            <X className="h-5 w-5" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-sm">
          <div className="flex flex-wrap gap-2">
            <StatusBadge
              label={formatLabel(incident.priority || incident.severity)}
              className={severityBadgeClass(incident.priority || incident.severity)}
            />
            <StatusBadge
              label={formatLabel(incident.status)}
              className={statusBadgeClass(incident.status)}
            />
            <StatusBadge
              label={incident.anonymous ? "Anonymous" : "Identified"}
              className="bg-muted text-foreground border-border"
            />
            {incident.isSampleData && (
              <StatusBadge
                label="Sample"
                className="bg-beige text-beige-foreground border-border"
              />
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-muted/40 border border-border">
              <div className="text-muted-foreground">Submitted</div>
              <div className="font-medium text-foreground mt-0.5 tabular-nums">
                {formatDateTime(incident.createdAt)}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-muted/40 border border-border">
              <div className="text-muted-foreground">Last updated</div>
              <div className="font-medium text-foreground mt-0.5 tabular-nums">
                {formatDateTime(incident.updatedAt)}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-muted-foreground">Complaint description</div>
            <div className="p-3.5 rounded-lg border border-border bg-background text-sm text-foreground leading-relaxed whitespace-pre-wrap">
              {incident.description}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-lg border border-border bg-muted/30 space-y-1">
              <div className="font-semibold text-foreground">AI recommendation</div>
              <p className="text-muted-foreground">
                Source:{" "}
                <span className="text-foreground font-medium">
                  {formatSourceDisplay(incident.source)}
                </span>
              </p>
              {incident.aiSuggestedSeverity && (
                <p className="text-muted-foreground">
                  Suggested priority:{" "}
                  <span className="text-foreground font-medium">
                    {formatLabel(incident.aiSuggestedSeverity)}
                  </span>
                </p>
              )}
              {incident.source === "gemini" && typeof incident.confidenceScore === "number" && (
                <p className="text-muted-foreground">
                  Confidence:{" "}
                  <span className="text-foreground font-medium tabular-nums">
                    {Math.round(incident.confidenceScore)}%
                  </span>
                </p>
              )}
            </div>

            <div className="p-3.5 rounded-lg border border-primary/25 bg-primary/5 space-y-1">
              <div className="font-semibold text-foreground">Human decision</div>
              <p className="text-muted-foreground">
                Status:{" "}
                <span className="text-foreground font-medium">{formatLabel(incident.status)}</span>
              </p>
              {incident.resolvedBy ? (
                <p className="text-muted-foreground">
                  By: <span className="text-foreground font-medium">{incident.resolvedBy}</span>
                </p>
              ) : (
                <p className="text-muted-foreground">Waiting for admin action.</p>
              )}
              {incident.resolvedAt && (
                <p className="text-muted-foreground">{formatDateTime(incident.resolvedAt)}</p>
              )}
            </div>
          </div>

          {incident.reviewExplanation && (
            <div className="p-3.5 rounded-lg border border-border bg-muted/30 text-xs space-y-1">
              <div className="font-semibold text-foreground">Triage summary</div>
              <p className="text-muted-foreground leading-relaxed">{incident.reviewExplanation}</p>
            </div>
          )}

          {incident.resolutionFeedback && (
            <div className="p-3.5 rounded-lg border border-border bg-muted/30 text-xs space-y-1">
              <div className="font-semibold text-foreground">Admin note</div>
              <p className="text-foreground leading-relaxed">{incident.resolutionFeedback}</p>
            </div>
          )}

          {incident.mediaAttachments && incident.mediaAttachments.length > 0 && (
            <div className="space-y-2 text-xs">
              <div className="font-semibold text-foreground flex items-center gap-1.5">
                <ImageIcon className="h-3.5 w-3.5 text-primary" />
                Photo summary ({incident.mediaAttachments.length})
              </div>
              <div className="space-y-2">
                {incident.mediaAttachments.map((ev, i) => (
                  <div
                    key={`${ev.filename}-${i}`}
                    className="p-3 rounded-lg border border-border bg-muted/25 space-y-0.5"
                  >
                    <div className="font-medium text-foreground">{ev.filename}</div>
                    <div className="text-muted-foreground">
                      {ev.analyzed ? "Screened" : "Not analyzed"} ·{" "}
                      {ev.requiresHumanReview ? "Manual check needed" : "No flags"}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Private reporter reveal */}
          <div className="rounded-lg border border-border bg-muted/25 p-3.5 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-foreground flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-muted-foreground" />
                Reporter details
              </span>
              {!incident.anonymous && !reporterChecked && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={revealingReporter}
                  onClick={() => onRevealReporter(incident.id)}
                >
                  {revealingReporter ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                  View details
                </Button>
              )}
            </div>

            {incident.anonymous ? (
              <p className="text-muted-foreground">
                Anonymous complaint — no personal details were stored.
              </p>
            ) : revealedReporter ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <div>
                  <span className="text-muted-foreground">Name: </span>
                  <span className="font-medium text-foreground">
                    {String(revealedReporter.displayName || "—")}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">ID: </span>
                  <span className="font-medium text-foreground">
                    {String(revealedReporter.universityId || "—")}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">Role: </span>
                  <span className="font-medium text-foreground">
                    {formatLabel(String(revealedReporter.reporterRole || "student"))}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">Phone: </span>
                  <span className="font-medium text-foreground">
                    {String(revealedReporter.contact || "Not provided")}
                  </span>
                </div>
              </div>
            ) : reporterChecked ? (
              <p className="text-muted-foreground">No private reporter record found.</p>
            ) : (
              <p className="text-muted-foreground">
                Stored separately. Click &ldquo;View details&rdquo; when needed for follow-up.
              </p>
            )}
          </div>
        </div>

        {/* Footer with 1 primary action + secondary actions */}
        <div className="p-4 border-t border-border bg-muted/20 space-y-2.5">
          {confirmDelete ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs">
              <span className="font-medium text-destructive">
                Delete {incident.id} permanently?
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={deletingSingle}
                  onClick={() => setConfirmDelete(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={deletingSingle}
                  onClick={() => onDeleteSingle(incident)}
                >
                  {deletingSingle ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  Confirm delete
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {isOpenStatus ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => onAction("resolve", incident)}
                    className="min-h-[40px]"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Resolve
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => onAction("reopen", incident)}
                    className="min-h-[40px]"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Reopen
                  </Button>
                )}

                {isOpenStatus && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => onAction("escalate", incident)}
                    className="min-h-[40px]"
                  >
                    <ArrowUpCircle className="h-4 w-4" />
                    Escalate
                  </Button>
                )}

                {incident.status !== "spam" && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => onAction("spam", incident)}
                    className="min-h-[40px]"
                  >
                    <ShieldAlert className="h-4 w-4" />
                    Mark spam
                  </Button>
                )}
              </div>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isBusy || deletingSingle}
                onClick={() => setConfirmDelete(true)}
                className="text-destructive hover:text-destructive hover:bg-destructive/10 min-h-[40px]"
              >
                <Trash2 className="h-4 w-4" />
                Delete
              </Button>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
