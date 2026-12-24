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
  Download,
  History,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
  Search,
  ShieldAlert,
} from "lucide-react";
import { getCategoryLabel, type AnalyzedIncidentPayload } from "@/lib/validation/incidentEngine";
import {
  buildWhatsAppShareUrl,
  downloadComplaintSlipPng,
  getContextualHelplines,
} from "@/lib/utils/publicTracking";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { EmergencyBar } from "@/components/shared/EmergencyBar";
import { PageCard, StatusBadge } from "@/components/shared/DashboardPrimitives";
import { Button } from "@/components/ui/button";
import { formatLabel, severityBadgeClass, statusBadgeClass } from "@/lib/utils/cn";
import { PIPELINE_STEPS } from "@/features/incidents/reportSchema";

interface ReportConfirmationCardProps {
  isPending: boolean;
  activeStep: number;
  analyzedResult: AnalyzedIncidentPayload | null;
  trackingCode?: string | null;
  submittedAtIso?: string | null;
  onStartNew?: () => void;
}

export function ReportConfirmationCard({
  isPending,
  activeStep,
  analyzedResult,
  trackingCode,
  submittedAtIso,
  onStartNew,
}: ReportConfirmationCardProps) {
  const { lang, t } = useLanguage();
  const [copiedRef, setCopiedRef] = useState(false);

  const handleCopyBoth = async () => {
    if (!analyzedResult) return;
    const text = trackingCode
      ? `Complaint ID: ${analyzedResult.incidentId}\nTracking Code: ${trackingCode}`
      : analyzedResult.incidentId;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedRef(true);
      toast.success(t.confirmation.copied);
      window.setTimeout(() => setCopiedRef(false), 2000);
    } catch {
      toast.error("Copy unavailable. Please select and copy the ID and code manually.");
    }
  };

  const handleDownloadSlip = () => {
    if (!analyzedResult || !trackingCode) return;
    const ok = downloadComplaintSlipPng({
      incidentId: analyzedResult.incidentId,
      trackingCode,
      incidentType: analyzedResult.incidentType,
      location: analyzedResult.location,
      status: analyzedResult.status,
      createdAtIso: submittedAtIso || new Date().toISOString(),
    });
    if (ok) {
      toast.success(t.confirmation.slipDownloaded);
    } else {
      toast.error("Could not generate slip image on this device.");
    }
  };

  const trackUrl =
    typeof window !== "undefined" ? `${window.location.origin}/track` : "/track";

  const whatsAppUrl =
    analyzedResult && trackingCode
      ? buildWhatsAppShareUrl({
          incidentId: analyzedResult.incidentId,
          trackingCode,
          trackUrl,
        })
      : null;

  const contextualHelplines = analyzedResult
    ? getContextualHelplines(analyzedResult.incidentType)
    : [];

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
                <h3 className="text-base font-semibold text-foreground">Saving your complaint</h3>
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
                <h3 className="text-base font-semibold text-foreground">What happens next</h3>
                <p className="text-xs text-muted-foreground max-w-sm leading-relaxed">
                  After submitting, you get a Complaint ID and a private Tracking Code to check
                  status from any phone.
                </p>
              </div>

              <div className="divide-y divide-border text-xs">
                <div className="py-3 flex items-start gap-3">
                  <span className="font-mono font-semibold text-primary shrink-0">01</span>
                  <div>
                    <div className="font-semibold text-foreground">Always saved as open</div>
                    <div className="text-muted-foreground mt-0.5">
                      Every new complaint stays open until a campus safety admin reviews it.
                    </div>
                  </div>
                </div>
                <div className="py-3 flex items-start gap-3">
                  <span className="font-mono font-semibold text-primary shrink-0">02</span>
                  <div>
                    <div className="font-semibold text-foreground">Urgent issues reviewed first</div>
                    <div className="text-muted-foreground mt-0.5">
                      Ragging, harassment, medical, and danger reports always go to human review.
                    </div>
                  </div>
                </div>
                <div className="py-3 flex items-start gap-3 pb-0">
                  <span className="font-mono font-semibold text-primary shrink-0">03</span>
                  <div>
                    <div className="font-semibold text-foreground">Track from any device</div>
                    <div className="text-muted-foreground mt-0.5">
                      Download the slip or copy your Tracking Code — no personal info appears on the
                      public status page.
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
                    {t.confirmation.savedHeading}
                  </div>
                  <h3 className="text-lg font-bold text-foreground">
                    {getCategoryLabel(analyzedResult.incidentType)}
                  </h3>
                  <div className="text-xs text-muted-foreground flex items-center gap-1">
                    <MapPin className="h-3 w-3 shrink-0" />
                    {analyzedResult.location}
                  </div>
                </div>
                <CheckCircle2 className="h-6 w-6 text-success shrink-0 mt-0.5" />
              </div>

              {/* Complaint ID + one-time Tracking Code */}
              <div className="space-y-3 rounded-xl border border-primary/35 bg-primary/5 p-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="text-[11px] font-medium text-muted-foreground">
                      {t.confirmation.complaintIdLabel}
                    </div>
                    <code className="font-mono text-sm sm:text-base font-bold text-foreground break-all">
                      {analyzedResult.incidentId}
                    </code>
                  </div>
                  {trackingCode && (
                    <div>
                      <div className="text-[11px] font-semibold text-primary">
                        {t.confirmation.trackingCodeLabel}
                      </div>
                      <code className="font-mono text-sm sm:text-base font-bold text-primary break-all">
                        {trackingCode}
                      </code>
                    </div>
                  )}
                </div>

                {trackingCode && (
                  <p className="text-[11px] text-foreground/85 bg-card border border-warning/40 rounded-lg px-3 py-2 leading-relaxed">
                    {t.confirmation.trackingOnceWarning}
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleCopyBoth()}
                    className="min-h-[40px] bg-card"
                  >
                    {copiedRef ? (
                      <Check className="h-3.5 w-3.5 text-success" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedRef ? t.confirmation.copied : t.confirmation.copyBoth}
                  </Button>

                  {trackingCode && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleDownloadSlip}
                      className="min-h-[40px] bg-card"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {t.confirmation.downloadSlip}
                    </Button>
                  )}

                  {whatsAppUrl && (
                    <Button asChild variant="outline" size="sm" className="min-h-[40px] bg-card">
                      <a href={whatsAppUrl} target="_blank" rel="noopener noreferrer">
                        <MessageCircle className="h-3.5 w-3.5" />
                        {t.confirmation.shareWhatsApp}
                      </a>
                    </Button>
                  )}
                </div>
              </div>

              {/* ICC / Anti-Ragging confidential review notices */}
              {analyzedResult.incidentType === "sexual_harassment" && (
                <div className="flex items-start gap-2.5 p-3.5 rounded-lg border border-warning/40 bg-warning/10 text-xs">
                  <ShieldAlert className="h-4 w-4 text-[#8C5B12] dark:text-[#F2C882] shrink-0 mt-0.5" />
                  <div className="space-y-0.5 leading-relaxed">
                    <div className="font-semibold text-foreground">
                      {t.confirmation.iccNoticeTitle}
                    </div>
                    <p className="text-foreground/85">{t.confirmation.iccNoticeBody}</p>
                  </div>
                </div>
              )}

              {analyzedResult.incidentType === "ragging" && (
                <div className="flex items-start gap-2.5 p-3.5 rounded-lg border border-warning/40 bg-warning/10 text-xs">
                  <ShieldAlert className="h-4 w-4 text-[#8C5B12] dark:text-[#F2C882] shrink-0 mt-0.5" />
                  <div className="space-y-0.5 leading-relaxed">
                    <div className="font-semibold text-foreground">
                      {t.confirmation.raggingNoticeTitle}
                    </div>
                    <p className="text-foreground/85">{t.confirmation.raggingNoticeBody}</p>
                  </div>
                </div>
              )}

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

              {analyzedResult.humanReviewRequired &&
                analyzedResult.incidentType !== "sexual_harassment" &&
                analyzedResult.incidentType !== "ragging" && (
                  <div className="flex items-start gap-2.5 p-3.5 rounded-lg border border-warning/35 bg-warning/10 text-xs">
                    <AlertTriangle className="h-4 w-4 text-[#8C5B12] dark:text-[#F2C882] shrink-0 mt-0.5" />
                    <div className="leading-relaxed">
                      <span className="font-semibold text-foreground">Queued for review: </span>
                      <span className="text-muted-foreground">
                        An admin has been queued to check this complaint.
                      </span>
                    </div>
                  </div>
                )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Button asChild size="sm" className="w-full min-h-[44px]">
                  <Link to="/track">
                    <Search className="h-3.5 w-3.5" />
                    {t.confirmation.trackLink}
                  </Link>
                </Button>
                <Button asChild variant="outline" size="sm" className="w-full min-h-[44px]">
                  <Link to={`/history?open=${encodeURIComponent(analyzedResult.incidentId)}`}>
                    <History className="h-3.5 w-3.5" />
                    {t.confirmation.viewMyComplaint}
                  </Link>
                </Button>
                {onStartNew && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={onStartNew}
                    className="sm:col-span-2 w-full min-h-[40px]"
                  >
                    {t.confirmation.fileAnother}
                  </Button>
                )}
              </div>
            </PageCard>

            {/* Contextual tap-to-call helplines */}
            <PageCard className="p-5 space-y-3">
              <h4 className="text-sm font-semibold text-foreground">
                {t.confirmation.helplinesTitle}
              </h4>
              <div className="grid grid-cols-1 gap-2">
                {contextualHelplines.map((line) => (
                  <a
                    key={line.number}
                    href={`tel:${line.number.replace(/[^0-9+]/g, "")}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/25 hover:bg-muted/60 px-3.5 py-2.5 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-foreground truncate">
                        {lang === "hi" ? line.nameHi : line.nameEn}
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {lang === "hi" ? line.noteHi : line.noteEn}
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-primary shrink-0">
                      <Phone className="h-3.5 w-3.5" />
                      {line.number}
                    </span>
                  </a>
                ))}
              </div>
            </PageCard>

            <PageCard className="p-5 space-y-3">
              <h4 className="text-sm font-semibold text-foreground">
                {t.confirmation.suggestedActions}
              </h4>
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
