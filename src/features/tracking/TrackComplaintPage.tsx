import { type FormEvent, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  MapPin,
  Phone,
  Search,
  ShieldAlert,
} from "lucide-react";
import { fetchPublicStatusByCredentials } from "@/lib/firebase/adminMaintenance";
import type { PublicStatusRecord } from "@/lib/firebase/types";
import {
  getContextualHelplines,
  normalizeComplaintId,
  normalizeTrackingCode,
} from "@/lib/utils/publicTracking";
import { getCategoryLabel } from "@/lib/validation/incidentEngine";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { PageCard, StatusBadge } from "@/components/shared/DashboardPrimitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDateTime, formatLabel, statusBadgeClass } from "@/lib/utils/cn";

export default function TrackComplaintPage() {
  const { lang, t } = useLanguage();
  const [complaintId, setComplaintId] = useState("");
  const [trackingCode, setTrackingCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [record, setRecord] = useState<PublicStatusRecord | null>(null);

  const handleCheck = async (e: FormEvent) => {
    e.preventDefault();
    const id = normalizeComplaintId(complaintId);
    const code = normalizeTrackingCode(trackingCode);
    if (!id || code.length < 10) {
      setError(t.track.invalidInput);
      setRecord(null);
      setNotFound(false);
      return;
    }

    setLoading(true);
    setError(null);
    setNotFound(false);
    setRecord(null);

    try {
      const result = await fetchPublicStatusByCredentials(id, code);
      if (!result) {
        setNotFound(true);
      } else {
        setRecord(result);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t.track.notFoundBody);
    } finally {
      setLoading(false);
    }
  };

  const helplines = getContextualHelplines(record?.incidentType);

  const timelineSteps = record
    ? record.status === "spam"
      ? [
          { key: "submitted", label: t.track.stepSubmitted, done: true, active: false },
          { key: "spam", label: t.track.stepSpam, done: true, active: true },
        ]
      : [
          {
            key: "submitted",
            label: t.track.stepSubmitted,
            done: true,
            active: record.status === "unresolved",
          },
          {
            key: "review",
            label: t.track.stepReview,
            done: record.status === "in_progress" || record.status === "resolved",
            active: record.status === "in_progress",
          },
          {
            key: "resolved",
            label: t.track.stepResolved,
            done: record.status === "resolved",
            active: record.status === "resolved",
          },
        ]
    : [];

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="space-y-1">
        <h2 className="text-2xl sm:text-[26px] font-bold tracking-tight text-foreground">
          {t.track.title}
        </h2>
        <p className="text-sm text-muted-foreground">{t.track.subtitle}</p>
      </div>

      <PageCard className="p-5 sm:p-6">
        <form onSubmit={(e) => void handleCheck(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="track-id" className="text-xs font-medium text-foreground">
                {t.track.complaintIdLabel}
              </Label>
              <Input
                id="track-id"
                value={complaintId}
                onChange={(e) => setComplaintId(e.target.value)}
                placeholder={t.track.complaintIdPlaceholder}
                className="font-mono min-h-[46px] uppercase"
                autoComplete="off"
                spellCheck={false}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="track-code" className="text-xs font-medium text-foreground">
                {t.track.trackingCodeLabel}
              </Label>
              <Input
                id="track-code"
                value={trackingCode}
                onChange={(e) => setTrackingCode(e.target.value)}
                placeholder={t.track.trackingCodePlaceholder}
                className="font-mono min-h-[46px] uppercase"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/35 bg-destructive/10 p-3 flex items-start gap-2 text-xs text-destructive"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span>{t.track.privacyFootnote}</span>
            </p>
            <Button type="submit" disabled={loading} className="min-h-[44px] sm:min-w-[160px] shrink-0">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              {loading ? t.track.checkingButton : t.track.checkButton}
            </Button>
          </div>
        </form>
      </PageCard>

      {notFound && (
        <PageCard className="p-6 text-center space-y-2">
          <ShieldAlert className="h-7 w-7 text-muted-foreground mx-auto" />
          <h3 className="text-base font-semibold text-foreground">{t.track.notFoundTitle}</h3>
          <p className="text-xs text-muted-foreground max-w-md mx-auto leading-relaxed">
            {t.track.notFoundBody}
          </p>
        </PageCard>
      )}

      {record && (
        <PageCard className="p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
            <div className="space-y-1">
              <code className="font-mono text-xs text-muted-foreground">{record.incidentId}</code>
              <h3 className="text-lg font-bold text-foreground">
                {getCategoryLabel(record.incidentType)}
              </h3>
              <div className="text-xs text-muted-foreground flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                {record.location}
              </div>
            </div>
            <StatusBadge
              label={
                record.status === "unresolved"
                  ? t.track.stepSubmitted
                  : record.status === "in_progress"
                  ? t.track.stepReview
                  : record.status === "resolved"
                  ? t.track.stepResolved
                  : formatLabel(record.status)
              }
              className={statusBadgeClass(record.status)}
            />
          </div>

          <div className="space-y-3">
            <div className="text-xs font-semibold text-foreground">{t.track.timelineTitle}</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {timelineSteps.map((step) => (
                <div
                  key={step.key}
                  className={`rounded-xl border p-3 flex items-center gap-2.5 text-xs font-medium ${
                    step.done
                      ? "border-success/35 bg-success/10 text-foreground"
                      : "border-border bg-muted/25 text-muted-foreground"
                  }`}
                >
                  {step.done ? (
                    <CheckCircle2 className="h-4 w-4 text-success shrink-0" />
                  ) : (
                    <Clock className="h-4 w-4 text-muted-foreground shrink-0" />
                  )}
                  <span>{step.label}</span>
                </div>
              ))}
            </div>
          </div>

          {record.statusNote && (
            <div className="rounded-lg border border-border bg-muted/35 p-3.5 space-y-1">
              <div className="text-[11px] font-medium text-muted-foreground">
                {t.track.latestNote}
              </div>
              <p className="text-sm text-foreground leading-relaxed">{record.statusNote}</p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
            <div>
              <span className="text-muted-foreground">{t.track.submittedAt}: </span>
              <span className="font-medium text-foreground">{formatDateTime(record.createdAt)}</span>
            </div>
            <div>
              <span className="text-muted-foreground">{t.track.updatedAt}: </span>
              <span className="font-medium text-foreground">{formatDateTime(record.updatedAt)}</span>
            </div>
            {record.resolvedAt && (
              <div>
                <span className="text-muted-foreground">{t.track.resolvedAt}: </span>
                <span className="font-medium text-foreground">
                  {formatDateTime(record.resolvedAt)}
                </span>
              </div>
            )}
          </div>
        </PageCard>
      )}

      {/* Helplines always visible */}
      <PageCard className="p-5 space-y-3">
        <h3 className="text-sm font-semibold text-foreground">{t.track.helplinesTitle}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {helplines.map((line) => (
            <a
              key={line.number}
              href={`tel:${line.number.replace(/[^0-9+]/g, "")}`}
              className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/25 hover:bg-muted/60 px-3 py-2.5 transition-colors"
            >
              <span className="text-xs font-medium text-foreground truncate">
                {lang === "hi" ? line.nameHi : line.nameEn}
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-primary shrink-0">
                <Phone className="h-3 w-3" />
                {line.number}
              </span>
            </a>
          ))}
        </div>
      </PageCard>
    </div>
  );
}
