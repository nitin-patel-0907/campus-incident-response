import { type ChangeEvent, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type UseFormReturn } from "react-hook-form";
import { toast } from "sonner";
import {
  type AnalyzedIncidentPayload,
  type ImageAnalysisResult,
  analyzeImageWithAI,
  classifyIncident,
} from "@/lib/validation/incidentEngine";
import { submitIncidentToFirestore } from "@/lib/firebase/incidentRepository";
import { formatUserFriendlyError } from "@/lib/utils/cn";
import {
  DEFAULT_REPORT_VALUES,
  normalizeIndianPhone,
  type ReportFormValues,
} from "@/features/incidents/reportSchema";

interface UseIncidentSubmissionParams {
  uid?: string | null;
  sessionError: string | null;
  form: UseFormReturn<ReportFormValues>;
  onResetLocationPicker: () => void;
  onSubmitSuccess?: () => void;
}

/**
 * Manages incident classification, atomic Firestore submission, and optional photo inspection.
 * Form data is preserved on error so the student can retry without retyping.
 */
export function useIncidentSubmission({
  uid,
  sessionError,
  form,
  onResetLocationPicker,
  onSubmitSuccess,
}: UseIncidentSubmissionParams) {
  const queryClient = useQueryClient();
  const [uploadedImages, setUploadedImages] = useState<ImageAnalysisResult[]>([]);
  const [analyzingImage, setAnalyzingImage] = useState(false);
  const [activeStep, setActiveStep] = useState<number>(-1);
  const [analyzedResult, setAnalyzedResult] = useState<AnalyzedIncidentPayload | null>(null);
  const [trackingCode, setTrackingCode] = useState<string | null>(null);
  const [submittedAtIso, setSubmittedAtIso] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const submitMutation = useMutation({
    mutationFn: async (values: ReportFormValues) => {
      setSubmitError(null);

      // Honeypot check: block automated bots without saving to Firestore
      if (values.website && values.website.trim().length > 0) {
        throw new Error("We could not submit this form. Please try again.");
      }

      if (!uid) {
        throw new Error(
          sessionError ||
            "Your reporting session is not ready yet. Please retry the session above and try again."
        );
      }

      const normalizedPhone = values.anonymous
        ? ""
        : normalizeIndianPhone(values.contact) ?? "";

      setActiveStep(0);
      const analyzed = await classifyIncident({
        report: values.report,
        incidentType: values.incidentType,
        severity: values.immediateDanger ? "critical" : "auto_detect",
        location: values.location,
        anonymous: values.anonymous,
        reporterName: values.anonymous ? undefined : values.reporterName?.trim() || undefined,
        universityId: values.anonymous ? undefined : values.universityId?.trim() || undefined,
        reporterRole: values.anonymous ? undefined : values.reporterRole,
        contact: values.anonymous ? undefined : normalizedPhone || undefined,
        uploadedImages,
      });

      setActiveStep(1);
      setActiveStep(2);

      const submitted = await submitIncidentToFirestore({
        uid,
        analyzed,
        reporterName: values.anonymous ? undefined : values.reporterName?.trim(),
        universityId: values.anonymous ? undefined : values.universityId?.trim(),
        reporterRole: values.anonymous ? undefined : values.reporterRole,
        contact: values.anonymous ? undefined : normalizedPhone || undefined,
      });

      return {
        analyzed: { ...analyzed, incidentId: submitted.incidentId },
        trackingCode: submitted.trackingCode,
        createdAtIso: new Date().toISOString(),
      };
    },
    onSuccess: ({ analyzed, trackingCode: code, createdAtIso }) => {
      setActiveStep(3);
      setSubmitError(null);
      setAnalyzedResult(analyzed);
      setTrackingCode(code);
      setSubmittedAtIso(createdAtIso);
      setUploadedImages([]);
      form.reset({
        ...DEFAULT_REPORT_VALUES,
        anonymous: analyzed.anonymous,
      });
      onResetLocationPicker();
      onSubmitSuccess?.();

      if (analyzed.isSpam) {
        toast.warning(`Complaint ${analyzed.incidentId} saved for manual review.`);
      } else {
        toast.success(`Complaint ${analyzed.incidentId} confirmed and saved.`);
      }
      queryClient.invalidateQueries({ queryKey: ["dashboard-analytics"] });
      queryClient.invalidateQueries({ queryKey: ["incident-history"] });
      queryClient.invalidateQueries({ queryKey: ["incident-history-summary"] });
      queryClient.invalidateQueries({ queryKey: ["review-queue"] });
      queryClient.invalidateQueries({ queryKey: ["insights-data"] });
    },
    onError: (err) => {
      setActiveStep(-1);
      const friendly = formatUserFriendlyError(
        err,
        "We could not save your complaint. Your entries are still on this screen — please try again."
      );
      setSubmitError(friendly);
      toast.error(friendly);
    },
  });

  const handleImageAttach = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
    if (!allowedTypes.includes(file.type.toLowerCase())) {
      toast.error("Please choose a JPEG, PNG, WebP, or HEIC image file.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Image must be 10 MB or smaller.");
      return;
    }
    setAnalyzingImage(true);
    try {
      const analysis = await analyzeImageWithAI(file);
      setUploadedImages((prev) => [...prev, analysis].slice(0, 5));
      if (!analysis.analyzed) {
        toast.warning(`${file.name} attached — not analyzed, needs manual check.`);
      } else if (analysis.requires_human_review) {
        toast.warning(`${file.name} flagged for administrator review.`);
      } else {
        toast.success(`${file.name} attached (summary details only saved).`);
      }
    } catch (err) {
      toast.error(formatUserFriendlyError(err, "Could not inspect this photo."));
    } finally {
      setAnalyzingImage(false);
    }
  };

  const removeImage = (index: number) => {
    setUploadedImages((prev) => prev.filter((_, i) => i !== index));
  };

  const clearResult = () => {
    setAnalyzedResult(null);
    setTrackingCode(null);
    setSubmittedAtIso(null);
    setActiveStep(-1);
    setSubmitError(null);
  };

  const onSubmit = form.handleSubmit((values) => {
    if (submitMutation.isPending) return;
    submitMutation.mutate(values);
  });

  return {
    uploadedImages,
    analyzingImage,
    activeStep,
    analyzedResult,
    trackingCode,
    submittedAtIso,
    submitError,
    isPending: submitMutation.isPending,
    handleImageAttach,
    removeImage,
    clearResult,
    onSubmit,
  };
}
