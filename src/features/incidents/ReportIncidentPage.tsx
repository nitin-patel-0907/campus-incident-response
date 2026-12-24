import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/features/auth/FirebaseProvider";
import { EmergencyBar } from "@/components/shared/EmergencyBar";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_REPORT_VALUES,
  reportSchema,
  type ReportFormValues,
} from "@/features/incidents/reportSchema";
import {
  clearComplaintDraft,
  hasMeaningfulDraft,
  loadComplaintDraft,
  saveComplaintDraft,
} from "@/features/incidents/draftStorage";
import { useIncidentSubmission } from "@/features/incidents/useIncidentSubmission";
import { ReportFormFields } from "@/features/incidents/ReportFormFields";
import { ReportConfirmationCard } from "@/features/incidents/ReportConfirmationCard";

export default function ReportIncidentPage() {
  const { user, sessionError, retryingSession, retryAnonymousSession } = useAuth();
  const [initialDraft] = useState(() => loadComplaintDraft());
  const [step, setStep] = useState<number>(() => initialDraft?.step ?? 0);
  const [locationPickerValue, setLocationPickerValue] = useState<string>(
    () => initialDraft?.locationPickerValue ?? ""
  );
  const [restoredNotice, setRestoredNotice] = useState<boolean>(() =>
    Boolean(initialDraft && hasMeaningfulDraft(initialDraft.values))
  );

  const form = useForm<ReportFormValues>({
    resolver: zodResolver(reportSchema),
    mode: "onTouched",
    defaultValues: initialDraft
      ? { ...DEFAULT_REPORT_VALUES, ...initialDraft.values, website: "" }
      : DEFAULT_REPORT_VALUES,
  });

  const watchedValues = form.watch();
  const hasDraft = hasMeaningfulDraft(watchedValues);

  const {
    uploadedImages,
    analyzingImage,
    activeStep,
    analyzedResult,
    trackingCode,
    submittedAtIso,
    submitError,
    isPending,
    handleImageAttach,
    removeImage,
    clearResult,
    onSubmit,
  } = useIncidentSubmission({
    uid: user?.uid,
    sessionError,
    form,
    onResetLocationPicker: () => {
      setLocationPickerValue("");
      setStep(0);
    },
    onSubmitSuccess: () => {
      clearComplaintDraft();
      setRestoredNotice(false);
    },
  });

  // Save draft on this device (debounced 300ms for smooth typing on low-end phones)
  useEffect(() => {
    if (analyzedResult) return;
    const timer = window.setTimeout(() => {
      if (hasMeaningfulDraft(watchedValues)) {
        saveComplaintDraft({
          values: {
            report: watchedValues.report || "",
            incidentType: watchedValues.incidentType || "auto_detect",
            immediateDanger: Boolean(watchedValues.immediateDanger),
            location: watchedValues.location || "",
            anonymous: Boolean(watchedValues.anonymous),
            reporterName: watchedValues.reporterName || "",
            universityId: watchedValues.universityId || "",
            reporterRole: watchedValues.reporterRole || "student",
            contact: watchedValues.contact || "",
          },
          step,
          locationPickerValue,
        });
      } else {
        clearComplaintDraft();
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [watchedValues, step, locationPickerValue, analyzedResult]);

  const handleClearDraft = () => {
    clearComplaintDraft();
    form.reset(DEFAULT_REPORT_VALUES);
    setLocationPickerValue("");
    setStep(0);
    setRestoredNotice(false);
    toast.success("Saved draft cleared.");
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-2xl sm:text-[26px] font-bold tracking-tight text-foreground">
          File a Complaint
        </h2>
        <p className="text-sm text-muted-foreground">
          No account needed. Go step by step — you can share your name or stay anonymous.
        </p>
      </div>

      <EmergencyBar variant="high-severity" />

      {restoredNotice && !analyzedResult && (
        <div className="rounded-xl border border-border bg-muted/40 px-4 py-3 flex items-center justify-between gap-3 text-xs text-foreground">
          <span>Your unfinished draft was restored from this device.</span>
          <button
            type="button"
            onClick={() => setRestoredNotice(false)}
            className="text-muted-foreground hover:text-foreground font-medium shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {!user?.uid && sessionError && (
        <div
          role="alert"
          className="rounded-xl border border-warning/40 bg-warning/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 text-xs sm:text-sm text-foreground">
            <AlertTriangle className="h-4 w-4 text-[#8C5B12] dark:text-[#F2C882] shrink-0 mt-0.5" />
            <span>{sessionError}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={retryingSession}
            onClick={() => void retryAnonymousSession()}
            className="shrink-0 min-h-[44px] sm:min-h-[36px]"
          >
            {retryingSession ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {retryingSession ? "Retrying..." : "Retry session"}
          </Button>
        </div>
      )}

      {submitError && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs sm:text-sm text-destructive"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Complaint not saved: </span>
              <span>{submitError}</span>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isPending || !user?.uid}
            onClick={() => void onSubmit()}
            className="shrink-0 min-h-[40px] sm:min-h-[34px] border-destructive/35 bg-card text-foreground hover:bg-muted"
          >
            {isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {isPending ? "Retrying..." : "Retry"}
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <ReportFormFields
          form={form}
          step={step}
          onStepChange={setStep}
          locationPickerValue={locationPickerValue}
          onLocationPickerChange={setLocationPickerValue}
          uploadedImages={uploadedImages}
          analyzingImage={analyzingImage}
          isPending={isPending}
          hasSession={Boolean(user?.uid)}
          hasDraft={hasDraft}
          onClearDraft={handleClearDraft}
          onImageAttach={(e) => void handleImageAttach(e)}
          onRemoveImage={removeImage}
          onSubmit={onSubmit}
        />

        <ReportConfirmationCard
          isPending={isPending}
          activeStep={activeStep}
          analyzedResult={analyzedResult}
          trackingCode={trackingCode}
          submittedAtIso={submittedAtIso}
          onStartNew={clearResult}
        />
      </div>
    </div>
  );
}
