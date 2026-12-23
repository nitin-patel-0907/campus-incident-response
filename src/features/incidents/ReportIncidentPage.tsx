import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import { useAuth } from "@/features/auth/FirebaseProvider";
import { EmergencyBar } from "@/components/shared/EmergencyBar";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_REPORT_VALUES,
  reportSchema,
  type ReportFormValues,
} from "@/features/incidents/reportSchema";
import { useIncidentSubmission } from "@/features/incidents/useIncidentSubmission";
import { ReportFormFields } from "@/features/incidents/ReportFormFields";
import { ReportConfirmationCard } from "@/features/incidents/ReportConfirmationCard";

export default function ReportIncidentPage() {
  const { user, sessionError, retryingSession, retryAnonymousSession } = useAuth();
  const [locationPickerValue, setLocationPickerValue] = useState<string>("");

  const form = useForm<ReportFormValues>({
    resolver: zodResolver(reportSchema),
    mode: "onTouched",
    defaultValues: DEFAULT_REPORT_VALUES,
  });

  const {
    uploadedImages,
    analyzingImage,
    activeStep,
    analyzedResult,
    submitError,
    isPending,
    handleImageAttach,
    removeImage,
    onSubmit,
  } = useIncidentSubmission({
    uid: user?.uid,
    sessionError,
    form,
    onResetLocationPicker: () => setLocationPickerValue(""),
  });

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-2xl sm:text-[26px] font-bold tracking-tight text-foreground">
          Submit a Complaint
        </h2>
        <p className="text-sm text-muted-foreground">
          No account required. Identified reporting is selected by default, or switch to anonymous
          at any time.
        </p>
      </div>

      <EmergencyBar variant="high-severity" />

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
            {retryingSession ? "Retrying..." : "Retry Session"}
          </Button>
        </div>
      )}

      {submitError && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 flex items-start gap-2.5 text-xs sm:text-sm text-destructive"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">Report not saved: </span>
            <span>{submitError}</span>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <ReportFormFields
          form={form}
          locationPickerValue={locationPickerValue}
          onLocationPickerChange={setLocationPickerValue}
          uploadedImages={uploadedImages}
          analyzingImage={analyzingImage}
          isPending={isPending}
          hasSession={Boolean(user?.uid)}
          onImageAttach={(e) => void handleImageAttach(e)}
          onRemoveImage={removeImage}
          onSubmit={onSubmit}
        />

        <ReportConfirmationCard
          isPending={isPending}
          activeStep={activeStep}
          analyzedResult={analyzedResult}
        />
      </div>
    </div>
  );
}
