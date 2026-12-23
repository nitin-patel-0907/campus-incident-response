import React, { useState } from "react";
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
  ShieldAlert,
  CheckCircle2,
  EyeOff,
  FileImage,
  X,
  ClipboardList,
  AlertTriangle,
  Loader2,
  PhoneCall,
  MapPin,
  Lock,
  UserRound,
  History,
  Copy,
  Check,
  KeyRound,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "@/components/FirebaseProvider";
import {
  AnalyzedIncidentPayload,
  BLUEPRINT_LIMITS,
  ImageAnalysisResult,
  SpamResult,
  analyzeImageWithAI,
  classifyIncident,
  detectSpam,
} from "@/lib/incidentEngine";
import { createTrackingCredential } from "@/lib/tracking";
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
import { formatLabel, severityBadgeClass, statusBadgeClass } from "@/lib/utils";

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
];

const reportSchema = z.object({
  report: z
    .string()
    .trim()
    .min(
      BLUEPRINT_LIMITS.descriptionMin,
      `Please enter at least ${BLUEPRINT_LIMITS.descriptionMin} characters describing the incident.`
    )
    .max(BLUEPRINT_LIMITS.descriptionMax),
  executionMode: z.enum(["simulate", "execute"]),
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

const SAMPLE_REPORTS = [
  {
    label: "Library Theft",
    type: "theft",
    severity: "medium",
    location: "Main Campus Library",
    text: "A student reported an unattended laptop bag stolen from the 3rd floor quiet study area in the Main Library.",
  },
  {
    label: "Medical Hazard",
    type: "medical",
    severity: "high",
    location: "Science & Engineering Complex",
    text: "An individual slipped on a wet staircase in the Science Building and sustained an injury requiring immediate first responder assistance.",
  },
  {
    label: "Harassment Report",
    type: "harassment",
    severity: "high",
    location: "Residence Hall A",
    text: "A student reported repeated aggressive verbal harassment near the Residence Hall A entrance during evening hours.",
  },
];

const SEVERITY_OPTIONS = [
  { value: "auto_detect", label: "Auto-Detect" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "critical", label: "Critical" },
] as const;

const PIPELINE_STEPS = [
  { key: "classify", label: "Classify incident details" },
  { key: "review", label: "Evaluate human review rules" },
  { key: "save", label: "Confirm & save to Firestore" },
] as const;

export default function ReportIncidentPage() {
  const { user, sessionError, retryingSession, retryAnonymousSession } = useAuth();
  const queryClient = useQueryClient();

  const [uploadedImages, setUploadedImages] = useState<ImageAnalysisResult[]>([]);
  const [analyzingImage, setAnalyzingImage] = useState(false);
  const [activeStep, setActiveStep] = useState<number>(-1);
  const [spamResult, setSpamResult] = useState<SpamResult | null>(null);
  const [analyzedResult, setAnalyzedResult] = useState<AnalyzedIncidentPayload | null>(null);
  const [issuedTrackingCode, setIssuedTrackingCode] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<"ref" | "code" | null>(null);

  const form = useForm<ReportFormValues>({
    resolver: zodResolver(reportSchema),
    defaultValues: {
      report: "",
      executionMode: "simulate",
      incidentType: "auto_detect",
      severity: "auto_detect",
      location: "",
      anonymous: false, // Identified Report is always the default regardless of Firebase session type
      reporterName: "",
      universityId: "",
      reporterRole: "student",
      contact: "",
      website: "",
    },
  });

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

  const handleCopy = async (value: string, field: "ref" | "code") => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      toast.success(field === "code" ? "Tracking code copied." : "Reference number copied.");
      window.setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 2000);
    } catch {
      toast.error("Copy unavailable. Please select and copy the value manually.");
    }
  };

  const submitMutation = useMutation({
    mutationFn: async (values: ReportFormValues) => {
      // Honeypot check: block simple automated bots cleanly without hitting AI or Firestore.
      if (values.website && values.website.trim().length > 0) {
        return {
          spam: {
            isSpam: true,
            category: "automated",
            reason: "Submission was blocked by automated bot protection.",
            confidence: 0.99,
          },
          analyzed: null,
          trackingCode: null,
        };
      }

      if (!user?.uid) {
        throw new Error(
          sessionError ||
            "Reporting session is not connected yet. Check your connection or try retrying the guest session."
        );
      }

      setActiveStep(0);
      const localSpam = detectSpam(values.report);
      if (localSpam.isSpam) {
        return { spam: localSpam, analyzed: null, trackingCode: null };
      }

      // classifyIncident transparently falls back to deterministic heuristics if AI fails or rate limits.
      const analyzed = await classifyIncident({
        report: values.report,
        executionMode: values.executionMode,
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

      if (analyzed.isSpam) {
        return {
          spam: {
            isSpam: true,
            category: "flagged",
            reason: analyzed.spamReason || "Flagged as non-substantive or spam",
            confidence: analyzed.confidenceScore / 100,
          },
          analyzed: null,
          trackingCode: null,
        };
      }

      setActiveStep(1);
      const credential = await createTrackingCredential();

      setActiveStep(2);
      // Do NOT derive anonymous from user.isAnonymous — honor only the user's explicit reporting mode.
      await submitIncidentToFirestore({
        uid: user.uid,
        analyzed,
        reporterName: values.anonymous
          ? undefined
          : values.reporterName?.trim() || "Campus Member",
        universityId: values.anonymous ? undefined : values.universityId?.trim() || undefined,
        reporterRole: values.anonymous ? undefined : values.reporterRole,
        contact: values.anonymous ? undefined : values.contact?.trim() || undefined,
        trackingRecord: {
          trackingCodeHash: credential.trackingCodeHash,
          trackingCodeSalt: credential.trackingCodeSalt,
        },
      });

      return { spam: null, analyzed, trackingCode: credential.trackingCode };
    },
    onSuccess: ({ spam, analyzed, trackingCode }) => {
      setActiveStep(3);
      if (spam) {
        setSpamResult(spam);
        setAnalyzedResult(null);
        setIssuedTrackingCode(null);
        toast.warning(`Submission needs attention: ${spam.reason}`);
        return;
      }
      setSpamResult(null);
      setAnalyzedResult(analyzed);
      setIssuedTrackingCode(trackingCode);
      toast.success(`Incident ${analyzed?.incidentId} confirmed and saved.`);
      queryClient.invalidateQueries({ queryKey: ["dashboard-analytics"] });
      queryClient.invalidateQueries({ queryKey: ["incident-history"] });
      queryClient.invalidateQueries({ queryKey: ["incident-history-summary"] });
      queryClient.invalidateQueries({ queryKey: ["review-queue"] });
      queryClient.invalidateQueries({ queryKey: ["insights-data"] });
    },
    onError: (err) => {
      setActiveStep(-1);
      setIssuedTrackingCode(null);
      toast.error(err instanceof Error ? err.message : "Failed to save incident to Firestore.");
    },
  });

  const handleImageAttach = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Only image files are supported.");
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
      const modeLabel = analysis.source === "gemini" ? "Gemini Vision" : "Heuristic check";
      if (analysis.requires_human_review) {
        toast.warning(`${file.name} flagged for authenticity review (${modeLabel}).`);
      } else {
        toast.success(`${file.name} analyzed via ${modeLabel} (metadata only stored).`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Image analysis failed.");
    } finally {
      setAnalyzingImage(false);
    }
  };

  const applySample = (sample: (typeof SAMPLE_REPORTS)[number]) => {
    form.setValue("report", sample.text, { shouldValidate: true });
    form.setValue("incidentType", sample.type);
    form.setValue("severity", sample.severity);
    form.setValue("location", sample.location);
    setSpamResult(null);
    setAnalyzedResult(null);
    setIssuedTrackingCode(null);
    setActiveStep(-1);
  };

  const onSubmit = form.handleSubmit((values) => {
    submitMutation.mutate(values);
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-2xl sm:text-[26px] font-bold tracking-tight text-foreground">
            Report an Incident
          </h2>
          <p className="text-sm text-muted-foreground">
            No login required. Submit an identified or anonymous report immediately.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground mr-1">Examples:</span>
          {SAMPLE_REPORTS.map((sample) => (
            <Button
              key={sample.label}
              type="button"
              variant="subtle"
              size="sm"
              onClick={() => applySample(sample)}
            >
              {sample.label}
            </Button>
          ))}
        </div>
      </div>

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
            className="shrink-0"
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

      {/* Prominent Immediate Emergency Guidance */}
      <div className="rounded-xl border border-[#A6322B]/30 bg-[#A6322B]/8 dark:bg-[#A6322B]/15 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="h-10 w-10 rounded-lg bg-[#A6322B]/15 border border-[#A6322B]/25 flex items-center justify-center text-[#8F2822] dark:text-[#F09A94] shrink-0">
          <PhoneCall className="h-5 w-5" />
        </div>
        <div className="space-y-1 flex-1">
          <div className="text-sm font-semibold text-[#8F2822] dark:text-[#F09A94]">
            Immediate Emergency? Contact Emergency Services First
          </div>
          <p className="text-xs sm:text-sm text-foreground/85 leading-relaxed">
            If anyone is in immediate danger, injured, or witnessing an active threat, move to a safe location and contact your local emergency services or campus safety desk directly. Do not wait for online submission processing.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Structured Multi-Section Reporting Form */}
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

            {/* Section 1: Reporting Mode & Reporter Information */}
            <section className="pb-6 space-y-4">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-foreground">
                  1. Reporting Mode
                </h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Both modes work without creating an account. Choose whether to share your details privately with campus safety staff or stay anonymous.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Reporting mode">
                <button
                  type="button"
                  role="radio"
                  aria-checked={!anonymousValue}
                  onClick={() => setReportingMode(false)}
                  className={`text-left rounded-xl border p-3.5 transition-colors ${
                    !anonymousValue
                      ? "border-primary bg-primary/8 ring-1 ring-primary/30"
                      : "border-border bg-background hover:bg-muted/50"
                  }`}
                >
                  <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <UserRound className="h-4 w-4 text-primary shrink-0" />
                    Submit Identified Report
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">
                    Default. Name &amp; contact stored privately for follow-up only.
                  </p>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={anonymousValue}
                  onClick={() => setReportingMode(true)}
                  className={`text-left rounded-xl border p-3.5 transition-colors ${
                    anonymousValue
                      ? "border-primary bg-primary/8 ring-1 ring-primary/30"
                      : "border-border bg-background hover:bg-muted/50"
                  }`}
                >
                  <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <EyeOff className="h-4 w-4 text-primary shrink-0" />
                    Submit Anonymously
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
                      {...form.register("reporterName")}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="university-id" className="text-xs font-medium text-foreground">
                      University roll number (optional)
                    </Label>
                    <Input
                      id="university-id"
                      maxLength={BLUEPRINT_LIMITS.universityIdMax}
                      placeholder="e.g., 2024CS0142"
                      {...form.register("universityId")}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-foreground">Role</Label>
                    <Controller
                      control={form.control}
                      name="reporterRole"
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger aria-label="Reporter role">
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
                      Contact number or email (optional)
                    </Label>
                    <Input
                      id="reporter-contact"
                      maxLength={BLUEPRINT_LIMITS.contactMax}
                      placeholder="Phone number or email address"
                      {...form.register("contact")}
                    />
                  </div>
                  <p className="sm:col-span-2 text-[11px] text-muted-foreground flex items-center gap-1.5">
                    <Lock className="h-3 w-3 shrink-0" />
                    Identity details are stored in a separate private record visible only to you and the authorized administrator.
                  </p>
                </div>
              ) : (
                <div className="rounded-lg border border-border bg-muted/40 p-3.5 text-xs text-muted-foreground leading-relaxed flex items-start gap-2.5">
                  <EyeOff className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-foreground">Anonymous reporting active. </span>
                    No personal identity details (name, roll number, role, or contact info) are collected or stored with this report. An internal browser session identifier is used solely so you can access your own report status in this browser.
                  </div>
                </div>
              )}
            </section>

            {/* Section 2: Description */}
            <section className="py-6 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  2. What Happened
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Required. Share clear facts such as what occurred, when, and any immediate hazards.
                </p>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="incident-report" className="text-xs font-medium text-foreground">
                    Incident description *
                  </Label>
                  <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                    {reportValue.length}/{BLUEPRINT_LIMITS.descriptionMax}
                  </span>
                </div>
                <Textarea
                  id="incident-report"
                  rows={5}
                  maxLength={BLUEPRINT_LIMITS.descriptionMax}
                  placeholder="Describe what happened, specific landmarks, and whether anyone needs assistance..."
                  aria-invalid={Boolean(form.formState.errors.report)}
                  {...form.register("report")}
                />
                {form.formState.errors.report ? (
                  <p role="alert" className="text-xs text-destructive font-medium">
                    {form.formState.errors.report.message}
                  </p>
                ) : (
                  <p className="text-[11px] text-muted-foreground">
                    Minimum {BLUEPRINT_LIMITS.descriptionMin} characters. Avoid including unnecessary personal information about others.
                  </p>
                )}
              </div>
            </section>

            {/* Section 3: Location, Classification & Severity */}
            <section className="py-6 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  3. Location, Category &amp; Severity
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Choose a campus location or type details. Leave category or severity on Auto-Detect if you are unsure.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="location" className="text-xs font-medium text-foreground">
                    Campus Location
                  </Label>
                  <div className="relative">
                    <MapPin className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <Input
                      id="location"
                      list="campus-locations-list"
                      maxLength={BLUEPRINT_LIMITS.locationMax}
                      placeholder="e.g., Main Campus Library, 3rd Floor Quiet Area"
                      className="pl-9"
                      {...form.register("location")}
                    />
                    <datalist id="campus-locations-list">
                      {CAMPUS_LOCATIONS.map((loc) => (
                        <option key={loc} value={loc} />
                      ))}
                    </datalist>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Incident Category</Label>
                  <Controller
                    control={form.control}
                    name="incidentType"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger aria-label="Incident category">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="auto_detect">Auto-Detect</SelectItem>
                          <SelectItem value="theft">Theft</SelectItem>
                          <SelectItem value="harassment">Harassment</SelectItem>
                          <SelectItem value="medical">Medical</SelectItem>
                          <SelectItem value="vandalism">Vandalism</SelectItem>
                          <SelectItem value="safety">Safety Hazard</SelectItem>
                          <SelectItem value="maintenance">Maintenance</SelectItem>
                          <SelectItem value="other">Other</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">
                    Workflow Mode (optional)
                  </Label>
                  <Controller
                    control={form.control}
                    name="executionMode"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger aria-label="Execution mode">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="simulate">Simulate</SelectItem>
                          <SelectItem value="execute">Execute</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-xs font-medium text-foreground">Severity Level</Label>
                <Controller
                  control={form.control}
                  name="severity"
                  render={({ field }) => (
                    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Severity level">
                      {SEVERITY_OPTIONS.map((opt) => {
                        const active = field.value === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => field.onChange(opt.value)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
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
              </div>
            </section>

            {/* Section 4: Optional Evidence */}
            <section className="py-6 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">
                    4. Attach Photo Evidence (Optional)
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Images are screened for authenticity; only analysis metadata is attached to the report (raw photos are not stored in Firestore).
                  </p>
                </div>
                <label
                  className={`inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg border border-border bg-background hover:bg-muted/70 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    analyzingImage ? "opacity-60 pointer-events-none" : "cursor-pointer"
                  }`}
                >
                  {analyzingImage ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                  ) : (
                    <Upload className="h-3.5 w-3.5 text-primary" />
                  )}
                  {analyzingImage ? "Analyzing Image..." : "Attach Image"}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={analyzingImage}
                    className="hidden"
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
                            Authenticity: {img.authenticity_analysis.authenticity_score}% ·{" "}
                            {img.requires_human_review ? "Flagged for review" : "Verified"} ·{" "}
                            {img.source === "gemini" ? "Gemini Vision" : "Heuristic check"}
                          </div>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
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
                disabled={submitMutation.isPending || !user?.uid}
                className="w-full"
                size="lg"
              >
                {submitMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                {submitMutation.isPending
                  ? "Confirming Submission..."
                  : !user?.uid
                  ? "Session Required to Submit"
                  : "Submit Incident Report"}
              </Button>
              <div className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
                <Lock className="h-3 w-3 shrink-0" />
                <span>
                  {!user?.uid
                    ? "Reconnect your guest session above before submitting this report."
                    : anonymousValue
                    ? "Anonymous report: no identity details will be stored."
                    : "Identified report: contact info stored separately with restricted access."}
                </span>
              </div>
            </div>
          </form>
        </PageCard>

        {/* Right Side: Triage Result & Tracking Credential Panel */}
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
                    <h3 className="text-base font-semibold text-foreground">
                      Processing Report
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Classifying details and waiting for Firestore confirmation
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

            {!submitMutation.isPending && !spamResult && !analyzedResult && (
              <motion.div
                key="empty-state"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
              >
                <PageCard className="p-7 space-y-5">
                  <div className="flex flex-col items-center text-center space-y-2 py-2">
                    <div className="h-11 w-11 rounded-xl bg-beige border border-border flex items-center justify-center text-foreground">
                      <ClipboardList className="h-5 w-5" />
                    </div>
                    <h3 className="text-base font-semibold text-foreground">
                      What Happens After You Submit
                    </h3>
                    <p className="text-xs text-muted-foreground max-w-sm leading-relaxed">
                      Once Firestore confirms your report, you will receive a public reference number, a private tracking code, and next steps right here.
                    </p>
                  </div>

                  <div className="divide-y divide-border text-xs">
                    <div className="py-3 flex items-start gap-3">
                      <span className="font-mono font-semibold text-primary shrink-0">01</span>
                      <div>
                        <div className="font-semibold text-foreground">Reliable categorization</div>
                        <div className="text-muted-foreground mt-0.5">
                          Uses server-side AI classification with automatic local fallback so AI delays never block submission.
                        </div>
                      </div>
                    </div>
                    <div className="py-3 flex items-start gap-3">
                      <span className="font-mono font-semibold text-primary shrink-0">02</span>
                      <div>
                        <div className="font-semibold text-foreground">Safety review screening</div>
                        <div className="text-muted-foreground mt-0.5">
                          High-severity, sensitive, or media-attached reports are routed for administrator review.
                        </div>
                      </div>
                    </div>
                    <div className="py-3 flex items-start gap-3 pb-0">
                      <span className="font-mono font-semibold text-primary shrink-0">03</span>
                      <div>
                        <div className="font-semibold text-foreground">Private tracking code</div>
                        <div className="text-muted-foreground mt-0.5">
                          Only a salted SHA-256 hash of your tracking code is saved — the raw code is shown once after confirmation.
                        </div>
                      </div>
                    </div>
                  </div>
                </PageCard>
              </motion.div>
            )}

            {!submitMutation.isPending && spamResult && (
              <motion.div
                key="spam-state"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
              >
                <PageCard className="p-6 border-destructive/35 bg-destructive/6 space-y-3">
                  <div className="flex items-start gap-3">
                    <ShieldAlert className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
                    <div className="space-y-2">
                      <h3 className="text-base font-semibold text-destructive">
                        Submission Needs More Detail
                      </h3>
                      <p className="text-sm text-foreground leading-relaxed">{spamResult.reason}</p>
                      <div className="flex flex-wrap gap-2 text-xs text-muted-foreground pt-1 tabular-nums">
                        <span>Flag: {formatLabel(spamResult.category)}</span>
                        <span aria-hidden="true">·</span>
                        <span>Confidence: {Math.round(spamResult.confidence * 100)}%</span>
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
                <PageCard className="p-6 space-y-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="text-xs font-semibold text-[#3A5D46] dark:text-[#B4D8BF]">
                        Submission Confirmed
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

                  {/* Public Reference Number + Private Tracking Code */}
                  <div className="space-y-3 rounded-xl border border-border bg-muted/35 p-4">
                    <div className="space-y-1">
                      <div className="text-[11px] font-medium text-muted-foreground">
                        Incident Reference Number
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <code className="font-mono text-xs sm:text-sm font-semibold text-foreground break-all">
                          {analyzedResult.incidentId}
                        </code>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleCopy(analyzedResult.incidentId, "ref")}
                          className="shrink-0 h-8"
                        >
                          {copiedField === "ref" ? (
                            <Check className="h-3.5 w-3.5 text-success" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          {copiedField === "ref" ? "Copied" : "Copy"}
                        </Button>
                      </div>
                    </div>

                    {issuedTrackingCode && (
                      <div className="pt-3 border-t border-border space-y-1.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-medium text-foreground">
                          <KeyRound className="h-3.5 w-3.5 text-primary" />
                          Private Tracking Code (shown once)
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <code className="font-mono text-xs sm:text-sm font-bold text-primary tracking-wide break-all">
                            {issuedTrackingCode}
                          </code>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void handleCopy(issuedTrackingCode, "code")}
                            className="shrink-0 h-8"
                          >
                            {copiedField === "code" ? (
                              <Check className="h-3.5 w-3.5 text-success" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            {copiedField === "code" ? "Copied" : "Copy"}
                          </Button>
                        </div>
                        <p className="text-[11px] text-muted-foreground leading-relaxed">
                          Save this tracking code securely. Only its cryptographic hash is stored in Firestore — we cannot display this code again after you leave this page.
                        </p>
                      </div>
                    )}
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
                        <span className="font-semibold text-foreground">Queued for Review: </span>
                        <span className="text-muted-foreground">
                          {analyzedResult.reviewExplanation}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-muted-foreground">
                    <span>
                      Classification:{" "}
                      {analyzedResult.source === "gemini" ? "Gemini AI" : "Local fallback"}
                    </span>
                    <span className="tabular-nums">
                      Confidence: {analyzedResult.confidenceScore}%
                    </span>
                  </div>

                  <Button asChild size="sm" className="w-full">
                    <Link to={`/history?open=${encodeURIComponent(analyzedResult.incidentId)}`}>
                      <History className="h-3.5 w-3.5" />
                      View My Report
                    </Link>
                  </Button>
                </PageCard>

                <PageCard className="p-6 space-y-3">
                  <h4 className="text-sm font-semibold text-foreground">Recommended Next Steps</h4>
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
