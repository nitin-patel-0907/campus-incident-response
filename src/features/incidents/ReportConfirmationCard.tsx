import { useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { toast } from "sonner";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  History,
  Loader2,
  MapPin,
} from "lucide-react";
import { type AnalyzedIncidentPayload } from "@/lib/validation/incidentEngine";
import { EmergencyBar } from "@/components/shared/EmergencyBar";
import { PageCard, StatusBadge } from "@/components/shared/DashboardPrimitives";
import { Button } from "@/components/ui/button";
import { formatLabel, severityBadgeClass, statusBadgeClass } from "@/lib/utils/cn";
import { PIPELINE_STEPS } from "@/features/incidents/reportSchema";

interface ReportConfirmationCardProps {
  isPending: boolean;
  activeStep: number;
  analyzedResult: AnalyzedIncidentPayload | null;
}

export function ReportConfirmationCard({
  isPending,
  activeStep,
  analyzedResult,
}: ReportConfirmationCardProps) {
  const [copiedRef, setCopiedRef] = useState(false);

  const handleCopyRef = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedRef(true);
      toast.success("Reference number copied.");
      window.setTimeout(() => setCopiedRef(false), 2000);
    } catch {
      toast.error("Copy unavailable. Please select and copy the reference number manually.");
    }
  };

  return (
    <div className="xl:col-span-5 space-y-4 xl:sticky xl:top-24">
      <AnimatePresence mode="wait">
        {isPending && (
          <motion.div
            key="processing-steps"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
          >
            <PageCard className="p-6 space-y-4">
              <div>
                <h3 className="text-base font-semibold text-foreground">Saving Your Report</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Please wait until you see confirmation before closing this page.
                </p>
              </div>
              <div className="space-y-2.5">
                {PIPELINE_STEPS.map((step, index) => {
                  const done = activeStep > index;
                  const current = activeStep === index;
                  return (
                    <div
                      key={step.key}
                      className={`flex items-center gap-3 p-3 rounded-lg border transition-colors ${
                        done
                          ? "border-success/30 bg-success/8"
                          : current
                          ? "border-primary/35 bg-primary/8"
                          : "border-border bg-muted/25 opacity-60"
                      }`}
                    >
                      {done ? (
                        <CheckCircle2 className="h-4 w-4 text-success shrink-0" />
                      ) : current ? (
                        <Loader2 className="h-4 w-4 text-primary animate-spin shrink-0" />
                      ) : (
                        <div className="h-4 w-4 rounded-full border border-muted-foreground/40 shrink-0" />
                      )}
                      <span className="text-sm font-medium text-foreground">{step.label}</span>
                    </div>
                  );
                })}
              </div>
            </PageCard>
          </motion.div>
        )}

        {!isPending && !analyzedResult && (
          <motion.div
            key="empty-state"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
          >
            <PageCard className="p-6 sm:p-7 space-y-5">
              <div className="flex flex-col items-center text-center space-y-2 py-2">
                <div className="h-11 w-11 rounded-xl bg-beige border border-border flex items-center justify-center text-foreground">
                  <ClipboardList className="h-5 w-5" />
                </div>
                <h3 className="text-base font-semibold text-foreground">What Happens Next</h3>
                <p className="text-xs text-muted-foreground max-w-sm leading-relaxed">
                  Once your report is saved, you will get a reference number and suggested safety
                  steps right here.
                </p>
              </div>

              <div className="divide-y divide-border text-xs">
                <div className="py-3 flex items-start gap-3">
                  <span className="font-mono font-semibold text-primary shrink-0">01</span>
                  <div>
                    <div className="font-semibold text-foreground">Always saved as open</div>
                    <div className="text-muted-foreground mt-0.5">
                      Every new report is saved as unresolved until a campus safety administrator
                      reviews it.
                    </div>
                  </div>
                </div>
                <div className="py-3 flex items-start gap-3">
                  <span className="font-mono font-semibold text-primary shrink-0">02</span>
                  <div>
                    <div className="font-semibold text-foreground">Urgent reports get priority</div>
                    <div className="text-muted-foreground mt-0.5">
                      High-urgency, safety, medical, and harassment reports go straight to the admin
                      review queue.
                    </div>
                  </div>
                </div>
                <div className="py-3 flex items-start gap-3 pb-0">
                  <span className="font-mono font-semibold text-primary shrink-0">03</span>
                  <div>
                    <div className="font-semibold text-foreground">Track in this browser</div>
                    <div className="text-muted-foreground mt-0.5">
                      Open My Reports in this same browser anytime to check status updates.
                    </div>
                  </div>
                </div>
              </div>
            </PageCard>
          </motion.div>
        )}

        {!isPending && analyzedResult && (
          <motion.div
            key="result-state"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="space-y-4"
          >
            {(analyzedResult.severity === "high" || analyzedResult.severity === "critical") && (
              <EmergencyBar variant="high-severity" />
            )}

            <PageCard className="p-6 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-[#3A5D46] dark:text-[#B4D8BF]">
                    Report Saved
                  </div>
                  <h3 className="text-lg font-bold text-foreground">
                    {formatLabel(analyzedResult.incidentType)}
                  </h3>
                  <div className="text-xs text-muted-foreground flex items-center gap-1">
                    <MapPin className="h-3 w-3 shrink-0" />
                    {analyzedResult.location}
                  </div>
                </div>
                <CheckCircle2 className="h-6 w-6 text-success shrink-0 mt-0.5" />
              </div>

              <div className="space-y-2 rounded-xl border border-border bg-muted/35 p-4">
                <div className="text-[11px] font-medium text-muted-foreground">
                  Reference Number
                </div>
                <div className="flex items-center justify-between gap-2">
                  <code className="font-mono text-xs sm:text-sm font-semibold text-foreground break-all">
                    {analyzedResult.incidentId}
                  </code>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleCopyRef(analyzedResult.incidentId)}
                    className="shrink-0 min-h-[36px]"
                  >
                    {copiedRef ? (
                      <Check className="h-3.5 w-3.5 text-success" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedRef ? "Copied" : "Copy"}
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground leading-relaxed pt-1">
                  You can return to My Reports in this same browser to see status updates.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <StatusBadge
                  label={formatLabel(analyzedResult.severity)}
                  className={severityBadgeClass(analyzedResult.severity)}
                />
                <StatusBadge
                  label={formatLabel(analyzedResult.status)}
                  className={statusBadgeClass(analyzedResult.status)}
                />
                <StatusBadge
                  label={analyzedResult.anonymous ? "Anonymous" : "Identified"}
                  className="bg-muted text-foreground border-border"
                />
              </div>

              {analyzedResult.reasoningSummary && (
                <p className="p-3.5 rounded-lg bg-muted/40 border border-border text-xs text-foreground/85 leading-relaxed">
                  {analyzedResult.reasoningSummary}
                </p>
              )}

              {analyzedResult.humanReviewRequired && (
                <div className="flex items-start gap-2.5 p-3.5 rounded-lg border border-warning/35 bg-warning/10 text-xs">
                  <AlertTriangle className="h-4 w-4 text-[#8C5B12] dark:text-[#F2C882] shrink-0 mt-0.5" />
                  <div className="leading-relaxed">
                    <span className="font-semibold text-foreground">Queued for review: </span>
                    <span className="text-muted-foreground">
                      An administrator has been queued to check this report.
                    </span>
                  </div>
                </div>
              )}

              {analyzedResult.userSelectedSeverity &&
                analyzedResult.userSelectedSeverity !== analyzedResult.aiSuggestedSeverity && (
                  <p className="text-[11px] text-muted-foreground">
                    Kept higher priority ({formatLabel(analyzedResult.severity)}) — your choice:{" "}
                    {formatLabel(analyzedResult.userSelectedSeverity)}, automatic check:{" "}
                    {formatLabel(analyzedResult.aiSuggestedSeverity)}.
                  </p>
                )}

              <Button asChild size="sm" className="w-full min-h-[44px]">
                <Link to={`/history?open=${encodeURIComponent(analyzedResult.incidentId)}`}>
                  <History className="h-3.5 w-3.5" />
                  View My Report
                </Link>
              </Button>
            </PageCard>

            <PageCard className="p-6 space-y-3">
              <h4 className="text-sm font-semibold text-foreground">Suggested Actions</h4>
              <ul className="divide-y divide-border text-sm">
                {analyzedResult.immediateActions.map((act, i) => (
                  <li key={i} className="py-2.5 first:pt-0 last:pb-0 flex items-start gap-2.5">
                    <span className="font-mono text-xs font-semibold text-primary mt-0.5 shrink-0">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span className="text-foreground/90 leading-relaxed">{act}</span>
                  </li>
                ))}
              </ul>
            </PageCard>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
