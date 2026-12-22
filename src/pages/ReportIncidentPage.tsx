import React, { useState } from "react";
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
  Sparkles,
  Loader2,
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
import { submitIncidentToFirestore } from "@/lib/firestoreStore";
import { PageCard, StatusBadge } from "@/components/DashboardPrimitives";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatLabel, severityBadgeClass, statusBadgeClass } from "@/lib/utils";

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
  reporterRole: z.enum(["student", "faculty", "staff", "visitor"]),
  contact: z.string().max(BLUEPRINT_LIMITS.contactMax).optional(),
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

const PIPELINE_STEPS = [
  { key: "classify", label: "Classify report" },
  { key: "review", label: "Check for human review" },
  { key: "save", label: "Save to Firestore" },
] as const;

export default function ReportIncidentPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [uploadedImages, setUploadedImages] = useState<ImageAnalysisResult[]>([]);
  const [analyzingImage, setAnalyzingImage] = useState(false);
  const [activeStep, setActiveStep] = useState<number>(-1);
  const [spamResult, setSpamResult] = useState<SpamResult | null>(null);
  const [analyzedResult, setAnalyzedResult] = useState<AnalyzedIncidentPayload | null>(null);

  const form = useForm<ReportFormValues>({
    resolver: zodResolver(reportSchema),
    defaultValues: {
      report: "",
      executionMode: "simulate",
      incidentType: "auto_detect",
      severity: "auto_detect",
      location: "",
      anonymous: false,
      reporterName: "",
      universityId: "",
      reporterRole: "student",
      contact: "",
    },
  });

  const anonymousValue = form.watch("anonymous");
  const reportValue = form.watch("report") || "";

  const submitMutation = useMutation({
    mutationFn: async (values: ReportFormValues) => {
      if (!user?.uid) throw new Error("Please sign in to submit an incident.");

      setActiveStep(0);
      const localSpam = detectSpam(values.report);
      if (localSpam.isSpam) {
        return { spam: localSpam, analyzed: null };
      }

      const analyzed = await classifyIncident({
        report: values.report,
        executionMode: values.executionMode,
        incidentType: values.incidentType,
        severity: values.severity,
        location: values.location,
        anonymous: values.anonymous,
        reporterName: values.reporterName,
        universityId: values.universityId,
        reporterRole: values.reporterRole,
        contact: values.contact,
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
        };
      }

      setActiveStep(1);
      await new Promise((resolve) => setTimeout(resolve, 250));

      setActiveStep(2);
      await submitIncidentToFirestore({
        uid: user.uid,
        analyzed,
        reporterName: values.anonymous
          ? undefined
          : values.reporterName || user.displayName || "Campus Member",
        universityId: values.anonymous ? undefined : values.universityId,
        reporterRole: values.anonymous ? undefined : values.reporterRole,
        contact: values.anonymous ? undefined : values.contact || user.email || undefined,
      });

      return { spam: null, analyzed };
    },
    onSuccess: ({ spam, analyzed }) => {
      setActiveStep(3);
      if (spam) {
        setSpamResult(spam);
        setAnalyzedResult(null);
        toast.warning(`Submission flagged as ${spam.category}: ${spam.reason}`);
        return;
      }
      setSpamResult(null);
      setAnalyzedResult(analyzed);
      toast.success(`Incident ${analyzed?.incidentId} saved to Cloud Firestore.`);
      queryClient.invalidateQueries({ queryKey: ["dashboard-analytics"] });
      queryClient.invalidateQueries({ queryKey: ["incident-history"] });
      queryClient.invalidateQueries({ queryKey: ["review-queue"] });
      queryClient.invalidateQueries({ queryKey: ["insights-data"] });
    },
    onError: (err) => {
      setActiveStep(-1);
      toast.error(err instanceof Error ? err.message : "Failed to save incident.");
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
    setAnalyzingImage(true);
    try {
      const analysis = await analyzeImageWithAI(file);
      setUploadedImages((prev) => [...prev, analysis].slice(0, 5));
      const modeLabel = analysis.source === "gemini" ? "Gemini Vision" : "Heuristic fallback";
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
    setActiveStep(-1);
  };

  const onSubmit = form.handleSubmit((values) => {
    submitMutation.mutate(values);
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold">Submit Incident Report</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Classified server-side with Gemini (or heuristic fallback) and saved atomically to Cloud Firestore.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {SAMPLE_REPORTS.map((sample) => (
            <Button
              key={sample.label}
              type="button"
              variant="outline"
              size="sm"
              onClick={() => applySample(sample)}
            >
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              {sample.label}
            </Button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <PageCard className="p-6 xl:col-span-6">
          <form onSubmit={(e) => void onSubmit(e)} className="space-y-5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="incident-report" className="text-sm">
                  Incident Description *
                </Label>
                <span className="text-[11px] text-muted-foreground">
                  {reportValue.length}/{BLUEPRINT_LIMITS.descriptionMax}
                </span>
              </div>
              <Textarea
                id="incident-report"
                rows={5}
                maxLength={BLUEPRINT_LIMITS.descriptionMax}
                placeholder="Describe what happened, location, and any immediate hazards..."
                {...form.register("report")}
              />
              {form.formState.errors.report && (
                <p className="text-xs text-destructive">{form.formState.errors.report.message}</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label className="text-muted-foreground">Incident Type</Label>
                <Controller
                  control={form.control}
                  name="incidentType"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger>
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
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-muted-foreground">Severity</Label>
                <Controller
                  control={form.control}
                  name="severity"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto_detect">Auto-Detect</SelectItem>
                        <SelectItem value="low">Low</SelectItem>
                        <SelectItem value="medium">Medium</SelectItem>
                        <SelectItem value="high">High</SelectItem>
                        <SelectItem value="critical">Critical</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-muted-foreground">Execution Mode</Label>
                <Controller
                  control={form.control}
                  name="executionMode"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger>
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

            <div className="space-y-1.5">
              <Label htmlFor="location" className="text-muted-foreground">
                Location
              </Label>
              <Input
                id="location"
                maxLength={BLUEPRINT_LIMITS.locationMax}
                placeholder="e.g., Main Library, 3rd Floor"
                {...form.register("location")}
              />
            </div>

            <div className="p-4 rounded-lg border border-border bg-muted/30 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <EyeOff className="h-4 w-4 text-primary shrink-0" />
                  <div>
                    <p className="text-sm font-medium">Submit Anonymously</p>
                    <p className="text-xs text-muted-foreground">
                      When off, identity details are stored separately in a private subcollection.
                    </p>
                  </div>
                </div>
                <Controller
                  control={form.control}
                  name="anonymous"
                  render={({ field }) => (
                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                  )}
                />
              </div>

              {!anonymousValue && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-border">
                  <Input
                    maxLength={BLUEPRINT_LIMITS.displayNameMax}
                    placeholder="Reporter Name"
                    {...form.register("reporterName")}
                  />
                  <Input
                    maxLength={BLUEPRINT_LIMITS.universityIdMax}
                    placeholder="University ID (e.g., STU-1024)"
                    {...form.register("universityId")}
                  />
                  <Controller
                    control={form.control}
                    name="reporterRole"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="student">Student</SelectItem>
                          <SelectItem value="faculty">Faculty</SelectItem>
                          <SelectItem value="staff">Staff</SelectItem>
                          <SelectItem value="visitor">Visitor</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                  <Input
                    maxLength={BLUEPRINT_LIMITS.contactMax}
                    placeholder="Email or Phone (optional)"
                    {...form.register("contact")}
                  />
                </div>
              )}
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <Label className="text-sm">Image Authenticity Check</Label>
                <label
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium transition-colors ${
                    analyzingImage ? "opacity-60 pointer-events-none" : "cursor-pointer"
                  }`}
                >
                  <Upload className="h-3.5 w-3.5" />
                  {analyzingImage ? "Analyzing..." : "Attach Image"}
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
                <div className="space-y-2">
                  {uploadedImages.map((img, idx) => (
                    <div
                      key={img.file_id}
                      className="flex items-start justify-between gap-3 p-3 rounded-lg border border-border bg-background/60 text-xs"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <FileImage className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="font-medium truncate">{img.filename}</div>
                          <div className="text-muted-foreground mt-0.5">
                            Authenticity: {img.authenticity_analysis.authenticity_score}% •{" "}
                            {img.requires_human_review ? "Flagged for review" : "Verified"} •{" "}
                            {img.source === "gemini" ? "Gemini AI" : "Heuristic fallback"}
                          </div>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                        onClick={() => setUploadedImages((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <Button type="submit" disabled={submitMutation.isPending} className="w-full" size="lg">
              {submitMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              {submitMutation.isPending ? "Processing Report..." : "Analyze & Submit Report"}
            </Button>
          </form>
        </PageCard>

        <div className="xl:col-span-6 space-y-4">
          <AnimatePresence mode="wait">
            {submitMutation.isPending && (
              <motion.div
                key="processing-steps"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
              >
                <PageCard className="p-6 space-y-4">
                  <h3 className="text-base font-semibold">Processing Report</h3>
                  <div className="space-y-3">
                    {PIPELINE_STEPS.map((step, index) => {
                      const done = activeStep > index;
                      const current = activeStep === index;
                      return (
                        <motion.div
                          key={step.key}
                          initial={{ opacity: 0.4 }}
                          animate={{ opacity: done || current ? 1 : 0.45 }}
                          className="flex items-center gap-3 p-3 rounded-lg border border-border bg-muted/30"
                        >
                          {done ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                          ) : current ? (
                            <Loader2 className="h-4 w-4 text-primary animate-spin shrink-0" />
                          ) : (
                            <div className="h-4 w-4 rounded-full border border-muted-foreground/40 shrink-0" />
                          )}
                          <span className="text-sm font-medium">{step.label}</span>
                        </motion.div>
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
              >
                <PageCard className="p-8 text-center">
                  <ClipboardList className="h-10 w-10 mx-auto text-muted-foreground/60 mb-3" />
                  <h3 className="text-base font-semibold mb-1">Triage Result</h3>
                  <p className="text-sm text-muted-foreground max-w-md mx-auto">
                    Submit a report to classify it, check whether human review is needed, and save the record to Cloud Firestore.
                  </p>
                </PageCard>
              </motion.div>
            )}

            {!submitMutation.isPending && spamResult && (
              <motion.div
                key="spam-state"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
              >
                <PageCard className="p-6 border-destructive/40 bg-destructive/5">
                  <div className="flex items-start gap-3">
                    <ShieldAlert className="h-6 w-6 text-destructive shrink-0 mt-0.5" />
                    <div className="space-y-2">
                      <h3 className="text-base font-semibold text-destructive">
                        Submission Flagged by Spam Filter
                      </h3>
                      <p className="text-sm text-foreground">{spamResult.reason}</p>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <StatusBadge
                          label={`Category: ${spamResult.category.toUpperCase()}`}
                          className="bg-destructive/15 text-destructive border-destructive/30"
                        />
                        <StatusBadge
                          label={`Confidence: ${Math.round(spamResult.confidence * 100)}%`}
                          className="bg-muted text-foreground border-border"
                        />
                      </div>
                    </div>
                  </div>
                </PageCard>
              </motion.div>
            )}

            {!submitMutation.isPending && analyzedResult && (
              <motion.div
                key="result-state"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="space-y-4"
              >
                <PageCard className="p-6 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-mono text-muted-foreground">
                        {analyzedResult.incidentId}
                      </div>
                      <h3 className="text-lg font-semibold mt-0.5">
                        {formatLabel(analyzedResult.incidentType)} at {analyzedResult.location}
                      </h3>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <StatusBadge
                        label={analyzedResult.source === "gemini" ? "Gemini AI" : "Heuristic Fallback"}
                        className={
                          analyzedResult.source === "gemini"
                            ? "bg-primary/15 text-primary border-primary/30"
                            : "bg-muted text-muted-foreground border-border"
                        }
                      />
                      <StatusBadge
                        label={formatLabel(analyzedResult.severity)}
                        className={severityBadgeClass(analyzedResult.severity)}
                      />
                      <StatusBadge
                        label={formatLabel(analyzedResult.status)}
                        className={statusBadgeClass(analyzedResult.status)}
                      />
                    </div>
                  </div>

                  {analyzedResult.reasoningSummary && (
                    <p className="text-xs text-muted-foreground border-l-2 border-primary/40 pl-3">
                      {analyzedResult.reasoningSummary}
                    </p>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {PIPELINE_STEPS.map((step) => (
                      <div
                        key={step.key}
                        className="p-2.5 rounded-lg border border-border bg-muted/30 flex items-center gap-2 text-xs font-medium"
                      >
                        <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                        <span>{step.label}</span>
                      </div>
                    ))}
                  </div>

                  {analyzedResult.humanReviewRequired && (
                    <div className="flex items-start gap-2.5 p-3.5 rounded-lg border border-warning/40 bg-warning/10 text-sm">
                      <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-semibold">Queued for Human Review: </span>
                        <span className="text-muted-foreground">
                          {analyzedResult.reviewExplanation}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-lg bg-muted/40 border border-border">
                      <div className="text-xs text-muted-foreground">Overall Score</div>
                      <div className="text-xl font-bold font-sora mt-0.5">
                        {analyzedResult.overallScore}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-muted/40 border border-border">
                      <div className="text-xs text-muted-foreground">Confidence</div>
                      <div className="text-xl font-bold font-sora mt-0.5">
                        {analyzedResult.confidenceScore}%
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-muted/40 border border-border">
                      <div className="text-xs text-muted-foreground">Execution Rate</div>
                      <div className="text-xl font-bold font-sora mt-0.5">
                        {analyzedResult.successRate}%
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-muted/40 border border-border">
                      <div className="text-xs text-muted-foreground">Preparedness</div>
                      <div className="text-xl font-bold font-sora mt-0.5">
                        {analyzedResult.preparednessScore}
                      </div>
                    </div>
                  </div>
                </PageCard>

                <PageCard className="p-6 space-y-3">
                  <h4 className="text-base font-semibold">Immediate Action Plan</h4>
                  {analyzedResult.immediateActions.map((act, i) => (
                    <div
                      key={i}
                      className="p-3 rounded-lg border border-border bg-background/60 text-sm"
                    >
                      {act}
                    </div>
                  ))}
                </PageCard>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
