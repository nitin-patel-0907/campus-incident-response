import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "sonner";
import {
  Send,
  Upload,
  CheckCircle2,
  EyeOff,
  FileImage,
  X,
  ClipboardList,
  AlertTriangle,
  Loader2,
  MapPin,
  Lock,
  UserRound,
  History,
  Copy,
  Check,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "@/components/FirebaseProvider";
import {
  AnalyzedIncidentPayload,
  BLUEPRINT_LIMITS,
  ImageAnalysisResult,
  analyzeImageWithAI,
  classifyIncident,
} from "@/lib/incidentEngine";
import { EmergencyBar } from "@/components/EmergencyBar";
import { submitIncidentToFirestore } from "@/lib/firestoreStore";
import { PageCard, StatusBadge } from "@/components/DashboardPrimitives";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  formatLabel,
  formatUserFriendlyError,
  severityBadgeClass,
  statusBadgeClass,
} from "@/lib/utils";

const DRAFT_STORAGE_KEY = "campus_safety_report_draft_v1";

const CAMPUS_LOCATIONS = [
  "Main Campus Library",
  "Science & Engineering Complex",
  "Student Union Building",
  "Residence Hall A",
  "Residence Hall B",
  "North Parking Deck",
  "Arts & Humanities Pavilion",
  "Athletic Center",
  "Main Quad",
  "Campus Health Center",
] as const;

const OTHER_LOCATION_VALUE = "__other__";

const reportSchema = z.object({
  report: z
    .string()
    .trim()
    .min(
      BLUEPRINT_LIMITS.descriptionMin,
      `Please enter at least ${BLUEPRINT_LIMITS.descriptionMin} characters describing what happened.`
    )
    .max(BLUEPRINT_LIMITS.descriptionMax),
  incidentType: z.string(),
  severity: z.string(),
  location: z.string().max(BLUEPRINT_LIMITS.locationMax),
  anonymous: z.boolean(),
  reporterName: z.string().max(BLUEPRINT_LIMITS.displayNameMax).optional(),
  universityId: z.string().max(BLUEPRINT_LIMITS.universityIdMax).optional(),
  reporterRole: z.enum(["student", "faculty", "staff", "other"]),
  contact: z.string().max(BLUEPRINT_LIMITS.contactMax).optional(),
  // Honeypot anti-bot field (must stay empty for human submissions)
  website: z.string().optional(),
});

type ReportFormValues = z.infer<typeof reportSchema>;

const SEVERITY_OPTIONS = [
  { value: "auto_detect", label: "Not sure" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "critical", label: "Critical" },
] as const;

const PIPELINE_STEPS = [
  { key: "classify", label: "Sort incident details" },
  { key: "review", label: "Check safety review rules" },
  { key: "save", label: "Save and confirm report" },
] as const;

function loadSavedDraft(): Partial<ReportFormValues> | null {
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ReportFormValues>;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export default function ReportIncidentPage() {
  const { user, sessionError, retryingSession, retryAnonymousSession } = useAuth();
  const queryClient = useQueryClient();

  const [uploadedImages, setUploadedImages] = useState<ImageAnalysisResult[]>([]);
  const [analyzingImage, setAnalyzingImage] = useState(false);
  const [activeStep, setActiveStep] = useState<number>(-1);
  const [analyzedResult, setAnalyzedResult] = useState<AnalyzedIncidentPayload | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const [locationPickerValue, setLocationPickerValue] = useState<string>("");
  const [submitError, setSubmitError] = useState<string | null>(null);

  const savedDraft = loadSavedDraft();
  const initialLocation = savedDraft?.location || "";

  const form = useForm<ReportFormValues>({
    resolver: zodResolver(reportSchema),
    mode: "onTouched",
    defaultValues: {
      report: savedDraft?.report || "",
      incidentType: savedDraft?.incidentType || "auto_detect",
      severity: savedDraft?.severity || "auto_detect",
      location: initialLocation,
      anonymous: Boolean(savedDraft?.anonymous),
      reporterName: savedDraft?.reporterName || "",
      universityId: savedDraft?.universityId || "",
      reporterRole: savedDraft?.reporterRole || "student",
      contact: savedDraft?.contact || "",
      website: "",
    },
  });

  useEffect(() => {
    if (!initialLocation) return;
    if ((CAMPUS_LOCATIONS as readonly string[]).includes(initialLocation)) {
      setLocationPickerValue(initialLocation);
    } else {
      setLocationPickerValue(OTHER_LOCATION_VALUE);
    }
  }, [initialLocation]);

  // Persist draft locally (excluding honeypot) so a failed submit or refresh never loses a report
  const watchedValues = form.watch();
  useEffect(() => {
    if (analyzedResult) return;
    const { website: _ignored, ...draftData } = watchedValues;
    void _ignored;
    try {
      const hasContent =
        Boolean(draftData.report?.trim()) ||
        Boolean(draftData.location?.trim()) ||
        Boolean(draftData.reporterName?.trim()) ||
        Boolean(draftData.contact?.trim());
      if (hasContent) {
        window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draftData));
      } else {
        window.localStorage.removeItem(DRAFT_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota or privacy-mode restrictions
    }
  }, [watchedValues, analyzedResult]);

  const anonymousValue = form.watch("anonymous");
  const reportValue = form.watch("report") || "";

  const setReportingMode = (isAnon: boolean) => {
    form.setValue("anonymous", isAnon, { shouldDirty: true });
    if (isAnon) {
      form.setValue("reporterName", "");
      form.setValue("universityId", "");
      form.setValue("contact", "");
    }
  };

  const handleModeRadioKeyDown = (e: React.KeyboardEvent, currentIsAnon: boolean) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      setReportingMode(!currentIsAnon);
    }
  };

  const handleSeverityRadioKeyDown = (
    e: React.KeyboardEvent,
    idx: number,
    onChange: (value: string) => void
  ) => {
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      const next = (idx + 1) % SEVERITY_OPTIONS.length;
      onChange(SEVERITY_OPTIONS[next].value);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      const prev = (idx - 1 + SEVERITY_OPTIONS.length) % SEVERITY_OPTIONS.length;
      onChange(SEVERITY_OPTIONS[prev].value);
    }
  };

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

  const submitMutation = useMutation({
    mutationFn: async (values: ReportFormValues) => {
      setSubmitError(null);

      // Honeypot check: block simple automated bots silently without saving.
      if (values.website && values.website.trim().length > 0) {
        throw new Error("We could not submit this form. Please try again.");
      }

      if (!user?.uid) {
        throw new Error(
          sessionError ||
            "Your reporting session is not ready yet. Please retry the session above and try again."
        );
      }

      setActiveStep(0);
      // Suspected spam is NEVER blocked — saved as unresolved with a review flag.
      const analyzed = await classifyIncident({
        report: values.report,
        incidentType: values.incidentType,
        severity: values.severity,
        location: values.location,
        anonymous: values.anonymous,
        reporterName: values.anonymous ? undefined : values.reporterName?.trim() || undefined,
        universityId: values.anonymous ? undefined : values.universityId?.trim() || undefined,
        reporterRole: values.anonymous ? undefined : values.reporterRole,
        contact: values.anonymous ? undefined : values.contact?.trim() || undefined,
        uploadedImages,
      });

      setActiveStep(1);
      setActiveStep(2);

      await submitIncidentToFirestore({
        uid: user.uid,
        analyzed,
        reporterName: values.anonymous
          ? undefined
          : values.reporterName?.trim() || "Campus Member",
        universityId: values.anonymous ? undefined : values.universityId?.trim() || undefined,
        reporterRole: values.anonymous ? undefined : values.reporterRole,
        contact: values.anonymous ? undefined : values.contact?.trim() || undefined,
      });

      return analyzed;
    },
    onSuccess: (analyzed) => {
      setActiveStep(3);
      setSubmitError(null);
      setAnalyzedResult(analyzed);
      setUploadedImages([]);
      try {
        window.localStorage.removeItem(DRAFT_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
      form.reset({
        report: "",
        incidentType: "auto_detect",
        severity: "auto_detect",
        location: "",
        anonymous: analyzed.anonymous,
        reporterName: "",
        universityId: "",
        reporterRole: "student",
        contact: "",
        website: "",
      });
      setLocationPickerValue("");

      if (analyzed.isSpam) {
        toast.warning(`Report ${analyzed.incidentId} saved for manual review.`);
      } else {
        toast.success(`Report ${analyzed.incidentId} confirmed and saved.`);
      }
      queryClient.invalidateQueries({ queryKey: ["dashboard-analytics"] });
      queryClient.invalidateQueries({ queryKey: ["incident-history"] });
      queryClient.invalidateQueries({ queryKey: ["incident-history-summary"] });
      queryClient.invalidateQueries({ queryKey: ["review-queue"] });
      queryClient.invalidateQueries({ queryKey: ["insights-data"] });
    },
    onError: (err) => {
      setActiveStep(-1);
      // Draft stays intact in both form state and localStorage on any failure
      const friendly = formatUserFriendlyError(
        err,
        "We could not save your report. Your draft is still here — please try again."
      );
      setSubmitError(friendly);
      toast.error(friendly);
    },
  });

  const handleImageAttach = async (e: React.ChangeEvent<HTMLInputElement>) => {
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

  const onSubmit = form.handleSubmit((values) => {
    // Double-submit guard
    if (submitMutation.isPending) return;
    submitMutation.mutate(values);
  });

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-2xl sm:text-[26px] font-bold tracking-tight text-foreground">
          Report an Incident
        </h2>
        <p className="text-sm text-muted-foreground">
          No account needed. Only the description is required — every other field is optional.
        </p>
      </div>

      {/* Prominent Immediate Emergency Guidance */}
      <EmergencyBar variant="high-severity" />

      {/* Contextual session notice shown only where reporting is affected */}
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
        <PageCard className="p-5 sm:p-7 xl:col-span-7">
          <form onSubmit={(e) => void onSubmit(e)} className="divide-y divide-border" noValidate>
            {/* Invisible honeypot field to block simple automated bots */}
            <div className="sr-only" aria-hidden="true">
              <label htmlFor="website-field">Leave this field empty</label>
              <input
                id="website-field"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                {...form.register("website")}
              />
            </div>

            {/* Section 1: Description FIRST (the only required field) */}
            <section className="pb-6 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  1. What Happened? (Required)
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Share clear details about what happened and if anyone needs help.
                </p>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="incident-report" className="text-xs font-medium text-foreground">
                    Description *
                  </Label>
                  <span
                    className={`text-[11px] font-mono tabular-nums ${
                      reportValue.length >= BLUEPRINT_LIMITS.descriptionMax
                        ? "text-destructive font-semibold"
                        : "text-muted-foreground"
                    }`}
                  >
                    {reportValue.length}/{BLUEPRINT_LIMITS.descriptionMax}
                  </span>
                </div>
                <Textarea
                  id="incident-report"
                  rows={5}
                  maxLength={BLUEPRINT_LIMITS.descriptionMax}
                  placeholder="Describe what happened, exact building or landmark, and whether anyone is hurt..."
                  aria-invalid={Boolean(form.formState.errors.report)}
                  aria-describedby="incident-report-help"
                  {...form.register("report")}
                />
                {form.formState.errors.report ? (
                  <p role="alert" className="text-xs text-destructive font-medium">
                    {form.formState.errors.report.message}
                  </p>
                ) : (
                  <p id="incident-report-help" className="text-[11px] text-muted-foreground">
                    Minimum {BLUEPRINT_LIMITS.descriptionMin} characters. Your draft stays saved in this browser if submission fails.
                  </p>
                )}
              </div>
            </section>

            {/* Section 2: Optional Location, Category & Severity */}
            <section className="py-6 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  2. Location &amp; Priority (Optional)
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Skip these if you are in a hurry or not sure.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="location-select" className="text-xs font-medium text-foreground">
                    Campus Location (optional)
                  </Label>
                  <Select
                    value={locationPickerValue}
                    onValueChange={(val) => {
                      setLocationPickerValue(val);
                      if (val === OTHER_LOCATION_VALUE) {
                        form.setValue("location", "", { shouldDirty: true });
                      } else {
                        form.setValue("location", val, { shouldDirty: true });
                      }
                    }}
                  >
                    <SelectTrigger id="location-select" aria-label="Choose a campus location" className="min-h-[44px]">
                      <SelectValue placeholder="Choose a building or area (optional)" />
                    </SelectTrigger>
                    <SelectContent>
                      {CAMPUS_LOCATIONS.map((loc) => (
                        <SelectItem key={loc} value={loc}>
                          {loc}
                        </SelectItem>
                      ))}
                      <SelectItem value={OTHER_LOCATION_VALUE}>
                        Other / Type exact location
                      </SelectItem>
                    </SelectContent>
                  </Select>

                  {locationPickerValue === OTHER_LOCATION_VALUE && (
                    <div className="relative pt-1.5">
                      <MapPin className="h-4 w-4 text-muted-foreground absolute left-3 top-[22px] -translate-y-1/2 pointer-events-none" />
                      <Input
                        id="location"
                        maxLength={BLUEPRINT_LIMITS.locationMax}
                        placeholder="Type the building, floor, or landmark"
                        className="pl-9 min-h-[44px]"
                        aria-label="Custom campus location"
                        {...form.register("location")}
                      />
                    </div>
                  )}
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="incident-category" className="text-xs font-medium text-foreground">
                    Incident Category (optional)
                  </Label>
                  <Controller
                    control={form.control}
                    name="incidentType"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger id="incident-category" aria-label="Incident category" className="min-h-[44px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="auto_detect">Not sure (auto-sort)</SelectItem>
                          <SelectItem value="theft">Theft</SelectItem>
                          <SelectItem value="harassment">Harassment</SelectItem>
                          <SelectItem value="medical">Medical</SelectItem>
                          <SelectItem value="vandalism">Vandalism</SelectItem>
                          <SelectItem value="safety">Safety Hazard / Fire / Weapon</SelectItem>
                          <SelectItem value="maintenance">Maintenance</SelectItem>
                          <SelectItem value="other">Other</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-xs font-medium text-foreground">
                  How Urgent Is This? (optional)
                </Label>
                <Controller
                  control={form.control}
                  name="severity"
                  render={({ field }) => (
                    <div
                      className="flex flex-wrap gap-2"
                      role="radiogroup"
                      aria-label="Urgency level"
                    >
                      {SEVERITY_OPTIONS.map((opt, idx) => {
                        const active = field.value === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            tabIndex={active || (idx === 0 && !SEVERITY_OPTIONS.some((o) => o.value === field.value)) ? 0 : -1}
                            onClick={() => field.onChange(opt.value)}
                            onKeyDown={(e) => handleSeverityRadioKeyDown(e, idx, field.onChange)}
                            className={`min-h-[44px] px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                              active
                                ? "bg-primary text-primary-foreground border-primary"
                                : "bg-background text-foreground border-border hover:bg-muted/70"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                />
                <p className="text-[11px] text-muted-foreground">
                  We always keep the higher urgency between your choice and our safety check.
                </p>
              </div>
            </section>

            {/* Section 3: Reporting Mode & Optional Contact Details */}
            <section className="py-6 space-y-4">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-foreground">
                  3. Privacy &amp; Contact Details (Optional)
                </h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Choose whether to share optional contact info privately for follow-up, or stay completely anonymous.
                </p>
              </div>

              <div
                className="grid grid-cols-1 sm:grid-cols-2 gap-3"
                role="radiogroup"
                aria-label="Reporting privacy mode"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={!anonymousValue}
                  tabIndex={!anonymousValue ? 0 : -1}
                  onClick={() => setReportingMode(false)}
                  onKeyDown={(e) => handleModeRadioKeyDown(e, false)}
                  className={`text-left min-h-[44px] rounded-xl border p-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    !anonymousValue
                      ? "border-primary bg-primary/8 ring-1 ring-primary/30"
                      : "border-border bg-background hover:bg-muted/50"
                  }`}
                >
                  <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <UserRound className="h-4 w-4 text-primary shrink-0" />
                    Identified Report
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">
                    Share optional name &amp; contact in a private record for follow-up.
                  </p>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={anonymousValue}
                  tabIndex={anonymousValue ? 0 : -1}
                  onClick={() => setReportingMode(true)}
                  onKeyDown={(e) => handleModeRadioKeyDown(e, true)}
                  className={`text-left min-h-[44px] rounded-xl border p-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    anonymousValue
                      ? "border-primary bg-primary/8 ring-1 ring-primary/30"
                      : "border-border bg-background hover:bg-muted/50"
                  }`}
                >
                  <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <EyeOff className="h-4 w-4 text-primary shrink-0" />
                    Stay Anonymous
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">
                    No name, roll number, or contact info is saved.
                  </p>
                </button>
              </div>

              {!anonymousValue ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                  <div className="space-y-1.5">
                    <Label htmlFor="reporter-name" className="text-xs font-medium text-foreground">
                      Full name (optional)
                    </Label>
                    <Input
                      id="reporter-name"
                      maxLength={BLUEPRINT_LIMITS.displayNameMax}
                      placeholder="Your full name"
                      className="min-h-[44px]"
                      {...form.register("reporterName")}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="university-id" className="text-xs font-medium text-foreground">
                      University ID / Roll number (optional)
                    </Label>
                    <Input
                      id="university-id"
                      maxLength={BLUEPRINT_LIMITS.universityIdMax}
                      placeholder="e.g., 2024CS0142"
                      className="min-h-[44px]"
                      {...form.register("universityId")}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="reporter-role" className="text-xs font-medium text-foreground">
                      Role (optional)
                    </Label>
                    <Controller
                      control={form.control}
                      name="reporterRole"
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger id="reporter-role" aria-label="Reporter role" className="min-h-[44px]">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="student">Student</SelectItem>
                            <SelectItem value="faculty">Faculty</SelectItem>
                            <SelectItem value="staff">Staff</SelectItem>
                            <SelectItem value="other">Other</SelectItem>
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="reporter-contact" className="text-xs font-medium text-foreground">
                      Phone or email (optional)
                    </Label>
                    <Input
                      id="reporter-contact"
                      maxLength={BLUEPRINT_LIMITS.contactMax}
                      placeholder="Phone number or email address"
                      className="min-h-[44px]"
                      {...form.register("contact")}
                    />
                  </div>
                  <p className="sm:col-span-2 text-[11px] text-muted-foreground flex items-center gap-1.5">
                    <Lock className="h-3 w-3 shrink-0" />
                    Contact details are saved separately so only you and the authorized administrator can read them.
                  </p>
                </div>
              ) : (
                <div className="rounded-lg border border-border bg-muted/40 p-3.5 text-xs text-muted-foreground leading-relaxed flex items-start gap-2.5">
                  <EyeOff className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-foreground">Anonymous mode is on. </span>
                    Your name, ID, role, and contact info will not be saved. You can still see your report&apos;s status in this browser under My Reports.
                  </div>
                </div>
              )}
            </section>

            {/* Section 4: Optional Photo Evidence */}
            <section className="py-6 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">
                    4. Attach Photo Details (Optional)
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    JPEG, PNG, WebP, or HEIC up to 10 MB. Only a written summary of the photo is saved with your report — the photo itself is not stored.
                  </p>
                </div>
                <label
                  className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-lg border border-border bg-background hover:bg-muted/70 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-within:ring-2 focus-within:ring-ring ${
                    analyzingImage ? "opacity-60 pointer-events-none" : "cursor-pointer"
                  }`}
                >
                  {analyzingImage ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                  ) : (
                    <Upload className="h-3.5 w-3.5 text-primary" />
                  )}
                  {analyzingImage ? "Checking Photo..." : "Attach Photo"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                    disabled={analyzingImage}
                    className="sr-only"
                    onChange={(e) => void handleImageAttach(e)}
                  />
                </label>
              </div>

              {uploadedImages.length > 0 && (
                <div className="divide-y divide-border rounded-lg border border-border bg-muted/25 overflow-hidden">
                  {uploadedImages.map((img, idx) => (
                    <div
                      key={img.file_id}
                      className="flex items-start justify-between gap-3 p-3 text-xs"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <FileImage className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="font-medium text-foreground truncate">{img.filename}</div>
                          <div className="text-muted-foreground mt-0.5 tabular-nums">
                            {!img.analyzed ? (
                              "Not analyzed, needs manual check"
                            ) : (
                              <>
                                Automated photo check ·{" "}
                                {img.requires_human_review ? "Needs manual check" : "Screened"}
                                {img.authenticity_analysis.authenticity_score !== null &&
                                  ` · Score: ${img.authenticity_analysis.authenticity_score}%`}
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-9 w-9 text-muted-foreground hover:text-destructive shrink-0"
                        aria-label={`Remove ${img.filename}`}
                        onClick={() => setUploadedImages((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Submit */}
            <div className="pt-6 space-y-3">
              <Button
                type="submit"
                disabled={submitMutation.isPending || analyzingImage || !user?.uid}
                className="w-full min-h-[48px]"
                size="lg"
              >
                {submitMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                {submitMutation.isPending
                  ? "Saving Report..."
                  : !user?.uid
                  ? "Session Required to Submit"
                  : "Submit Report"}
              </Button>
              <div className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground text-center">
                <Lock className="h-3 w-3 shrink-0" />
                <span>
                  {!user?.uid
                    ? "Reconnect your session above before submitting."
                    : anonymousValue
                    ? "Anonymous report — no contact info saved."
                    : "Identified report — contact info stored separately."}
                </span>
              </div>
            </div>
          </form>
        </PageCard>

        {/* Right Side: Progress & Confirmation */}
        <div className="xl:col-span-5 space-y-4 xl:sticky xl:top-24">
          <AnimatePresence mode="wait">
            {submitMutation.isPending && (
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

            {!submitMutation.isPending && !analyzedResult && (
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
                    <h3 className="text-base font-semibold text-foreground">
                      What Happens Next
                    </h3>
                    <p className="text-xs text-muted-foreground max-w-sm leading-relaxed">
                      Once your report is saved, you will get a reference number and suggested safety steps right here.
                    </p>
                  </div>

                  <div className="divide-y divide-border text-xs">
                    <div className="py-3 flex items-start gap-3">
                      <span className="font-mono font-semibold text-primary shrink-0">01</span>
                      <div>
                        <div className="font-semibold text-foreground">Always saved as open</div>
                        <div className="text-muted-foreground mt-0.5">
                          Every new report is saved as unresolved until a campus safety administrator reviews it.
                        </div>
                      </div>
                    </div>
                    <div className="py-3 flex items-start gap-3">
                      <span className="font-mono font-semibold text-primary shrink-0">02</span>
                      <div>
                        <div className="font-semibold text-foreground">Urgent reports get priority</div>
                        <div className="text-muted-foreground mt-0.5">
                          High-urgency, safety, medical, and harassment reports go straight to the admin review queue.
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

            {!submitMutation.isPending && analyzedResult && (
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
      </div>
    </div>
  );
}
