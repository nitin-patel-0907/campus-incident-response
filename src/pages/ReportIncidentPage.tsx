import React, { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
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
} from "lucide-react";
import apiClient, { WorkflowResult } from "@/lib/api";
import { PageCard, StatusBadge } from "@/components/DashboardPrimitives";
import { formatLabel, severityBadgeClass, statusBadgeClass } from "@/lib/utils";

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

export default function ReportIncidentPage() {
  const queryClient = useQueryClient();

  const [report, setReport] = useState("");
  const [executionMode, setExecutionMode] = useState<"simulate" | "execute">("simulate");
  const [incidentType, setIncidentType] = useState("auto_detect");
  const [severity, setSeverity] = useState("auto_detect");
  const [location, setLocation] = useState("");
  const [incidentDateTime, setIncidentDateTime] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  const [reporterName, setReporterName] = useState("");
  const [universityId, setUniversityId] = useState("");
  const [reporterRole, setReporterRole] = useState("student");
  const [contact, setContact] = useState("");

  const [uploadedImages, setUploadedImages] = useState<any[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [workflowResult, setWorkflowResult] = useState<WorkflowResult | null>(null);

  const submitMutation = useMutation({
    mutationFn: () =>
      apiClient.processIncident({
        report: report.trim(),
        execution_mode: executionMode,
        reporter_info: {
          name: anonymous ? "Anonymous" : reporterName.trim() || "Campus Member",
          university_id: anonymous ? "ANON" : universityId.trim(),
          role: reporterRole,
          contact: anonymous ? undefined : contact.trim() || undefined,
          anonymous,
        },
        metadata: {
          incident_type: incidentType,
          severity,
          location: location.trim() || "Campus Grounds",
          incident_date_time: incidentDateTime || undefined,
          submission_timestamp: new Date().toISOString(),
          uploaded_images: uploadedImages,
        },
      }),
    onSuccess: (res) => {
      setWorkflowResult(res);
      if (res.status === "spam_detected" || !res.success) {
        toast.warning(res.user_message || res.message || "Submission flagged by spam filter.");
      } else {
        toast.success(`Incident ${res.workflow_id} processed successfully.`);
        queryClient.invalidateQueries({ queryKey: ["dashboard-analytics"] });
        queryClient.invalidateQueries({ queryKey: ["incident-history"] });
        queryClient.invalidateQueries({ queryKey: ["review-queue"] });
      }
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to submit incident.");
    },
  });

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    try {
      const analyzed = await apiClient.uploadIncidentImage(file, report.slice(0, 120));
      setUploadedImages((prev) => [...prev, analyzed]);
      if (analyzed.requires_human_review) {
        toast.warning(`Uploaded ${file.name} — flagged for human authenticity review.`);
      } else {
        toast.success(`Uploaded & verified ${file.name}.`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Image upload failed.");
    } finally {
      setUploadingImage(false);
      e.target.value = "";
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!report.trim()) {
      toast.error("Please enter an incident description.");
      return;
    }
    submitMutation.mutate();
  };

  const applySample = (sample: (typeof SAMPLE_REPORTS)[number]) => {
    setReport(sample.text);
    setIncidentType(sample.type);
    setSeverity(sample.severity);
    setLocation(sample.location);
    setWorkflowResult(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold">Submit Incident Report</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Process campus incidents through the 5-stage intake, planning, safety, execution, and evaluation pipeline.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {SAMPLE_REPORTS.map((sample) => (
            <button
              key={sample.label}
              type="button"
              onClick={() => applySample(sample)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-medium transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              {sample.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <PageCard className="p-6 xl:col-span-6">
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="block text-sm font-medium mb-1.5" htmlFor="incident-report">
                Incident Description *
              </label>
              <textarea
                id="incident-report"
                rows={5}
                value={report}
                onChange={(e) => setReport(e.target.value)}
                placeholder="Describe what happened, who was involved, exact location, and any immediate hazards..."
                className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                  Incident Type
                </label>
                <select
                  value={incidentType}
                  onChange={(e) => setIncidentType(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="auto_detect">Auto-Detect</option>
                  <option value="theft">Theft</option>
                  <option value="harassment">Harassment</option>
                  <option value="medical">Medical</option>
                  <option value="vandalism">Vandalism</option>
                  <option value="safety">Safety Hazard</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                  Severity
                </label>
                <select
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="auto_detect">Auto-Detect</option>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                  Execution Mode
                </label>
                <select
                  value={executionMode}
                  onChange={(e) => setExecutionMode(e.target.value as "simulate" | "execute")}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="simulate">Simulate</option>
                  <option value="execute">Execute</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                  Location
                </label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g., Main Library, 3rd Floor"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                  Date / Time of Incident
                </label>
                <input
                  type="datetime-local"
                  value={incidentDateTime}
                  onChange={(e) => setIncidentDateTime(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
            </div>

            {/* Anonymous toggle */}
            <div className="p-4 rounded-lg border border-border bg-muted/30 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <EyeOff className="h-4 w-4 text-primary" />
                  <div>
                    <p className="text-sm font-medium">Submit Anonymously</p>
                    <p className="text-xs text-muted-foreground">
                      Identity details are masked using a pseudonymous ID.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={anonymous}
                  onClick={() => setAnonymous((v) => !v)}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                    anonymous ? "bg-primary" : "bg-muted-foreground/30"
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      anonymous ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </button>
              </div>

              {!anonymous && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border">
                  <input
                    type="text"
                    value={reporterName}
                    onChange={(e) => setReporterName(e.target.value)}
                    placeholder="Reporter Name"
                    className="rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                  <input
                    type="text"
                    value={universityId}
                    onChange={(e) => setUniversityId(e.target.value)}
                    placeholder="University ID (e.g., STU-1024)"
                    className="rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                  <select
                    value={reporterRole}
                    onChange={(e) => setReporterRole(e.target.value)}
                    className="rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    <option value="student">Student</option>
                    <option value="faculty">Faculty</option>
                    <option value="staff">Staff</option>
                    <option value="visitor">Visitor</option>
                  </select>
                  <input
                    type="text"
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                    placeholder="Email or Phone (optional)"
                    className="rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
              )}
            </div>

            {/* Image Upload */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <label className="text-sm font-medium">Supporting Image Evidence</label>
                <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium cursor-pointer transition-colors">
                  <Upload className="h-3.5 w-3.5" />
                  {uploadingImage ? "Analyzing..." : "Upload Image"}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={uploadingImage}
                    onChange={handleImageUpload}
                  />
                </label>
              </div>

              {uploadedImages.length > 0 && (
                <div className="space-y-2">
                  {uploadedImages.map((img, idx) => (
                    <div
                      key={img.file_id || idx}
                      className="flex items-start justify-between gap-3 p-3 rounded-lg border border-border bg-background/60 text-xs"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <FileImage className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="font-medium truncate">{img.filename}</div>
                          <div className="text-muted-foreground mt-0.5">
                            Authenticity: {img.authenticity_analysis?.authenticity_score ?? "—"}% •
                            Real-world score: {img.ai_analysis?.real_world_score ?? "—"}%
                            {img.requires_human_review ? " • Flagged for review" : " • Verified"}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setUploadedImages((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-muted-foreground hover:text-destructive"
                        aria-label="Remove image"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={submitMutation.isPending}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 disabled:opacity-60 transition-opacity"
            >
              <Send className="h-4 w-4" />
              {submitMutation.isPending ? "Running 5-Stage Workflow..." : "Analyze & Submit Report"}
            </button>
          </form>
        </PageCard>

        {/* Results pane */}
        <div className="xl:col-span-6 space-y-4">
          {!workflowResult && (
            <PageCard className="p-8 text-center">
              <ClipboardList className="h-10 w-10 mx-auto text-muted-foreground/60 mb-3" />
              <h3 className="text-base font-semibold mb-1">Workflow Output</h3>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                Submit an incident report on the left to inspect the structured classification, response plan, policy check, execution summary, and evaluation score.
              </p>
            </PageCard>
          )}

          {workflowResult && workflowResult.status === "spam_detected" && (
            <PageCard className="p-6 border-destructive/40 bg-destructive/5">
              <div className="flex items-start gap-3">
                <ShieldAlert className="h-6 w-6 text-destructive shrink-0 mt-0.5" />
                <div className="space-y-2">
                  <h3 className="text-base font-semibold text-destructive">
                    Submission Flagged by Spam Filter
                  </h3>
                  <p className="text-sm text-foreground">
                    {workflowResult.user_message || workflowResult.message}
                  </p>
                  {workflowResult.details && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <StatusBadge
                        label={`Category: ${workflowResult.details.category}`}
                        className="bg-destructive/15 text-destructive border-destructive/30"
                      />
                      <StatusBadge
                        label={`Confidence: ${workflowResult.details.confidence}`}
                        className="bg-muted text-foreground border-border"
                      />
                    </div>
                  )}
                </div>
              </div>
            </PageCard>
          )}

          {workflowResult && workflowResult.result && (
            <>
              <PageCard className="p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-mono text-muted-foreground">
                      {workflowResult.workflow_id}
                    </div>
                    <h3 className="text-lg font-semibold mt-0.5">
                      {formatLabel(workflowResult.result.incident_data?.incident_type)} at{" "}
                      {workflowResult.result.incident_data?.location}
                    </h3>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <StatusBadge
                      label={formatLabel(workflowResult.result.incident_data?.severity)}
                      className={severityBadgeClass(workflowResult.result.incident_data?.severity)}
                    />
                    <StatusBadge
                      label={formatLabel(
                        workflowResult.result.evaluation_report?.resolution_status || "processed"
                      )}
                      className={statusBadgeClass(
                        workflowResult.result.evaluation_report?.resolution_status
                      )}
                    />
                  </div>
                </div>

                {/* Processing Stages */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {Object.entries(workflowResult.result.processing_stages || {}).map(
                    ([stage, state]) => (
                      <div
                        key={stage}
                        className="p-2.5 rounded-lg border border-border bg-muted/30 text-center"
                      >
                        <CheckCircle2 className="h-4 w-4 text-emerald-500 mx-auto mb-1" />
                        <div className="text-xs font-medium">{formatLabel(stage)}</div>
                        <div className="text-[11px] text-muted-foreground">{formatLabel(state)}</div>
                      </div>
                    )
                  )}
                </div>

                {workflowResult.result.evaluation_report?.human_intervention_required && (
                  <div className="flex items-start gap-2.5 p-3.5 rounded-lg border border-warning/40 bg-warning/10 text-sm">
                    <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold">Routed to Human Review Queue: </span>
                      <span className="text-muted-foreground">
                        {workflowResult.result.evaluation_report.resolution_details}
                      </span>
                    </div>
                  </div>
                )}

                {/* Scores */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-lg bg-muted/40 border border-border">
                    <div className="text-xs text-muted-foreground">Overall Score</div>
                    <div className="text-xl font-bold font-sora mt-0.5">
                      {workflowResult.result.evaluation_report?.overall_score ?? "—"}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-muted/40 border border-border">
                    <div className="text-xs text-muted-foreground">Confidence</div>
                    <div className="text-xl font-bold font-sora mt-0.5">
                      {workflowResult.result.incident_data?.confidence_score ?? "—"}%
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-muted/40 border border-border">
                    <div className="text-xs text-muted-foreground">Execution Rate</div>
                    <div className="text-xl font-bold font-sora mt-0.5">
                      {workflowResult.result.execution_summary?.success_rate ?? "—"}%
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-muted/40 border border-border">
                    <div className="text-xs text-muted-foreground">Preparedness</div>
                    <div className="text-xl font-bold font-sora mt-0.5">
                      {workflowResult.result.evaluation_report?.preparedness_score ?? "—"}
                    </div>
                  </div>
                </div>
              </PageCard>

              {/* Response Plan */}
              {workflowResult.result.response_plan && (
                <PageCard className="p-6 space-y-4">
                  <h4 className="text-base font-semibold">Immediate Action Plan</h4>
                  <div className="space-y-2.5">
                    {workflowResult.result.response_plan.immediate_actions.map((act) => (
                      <div
                        key={act.action_id}
                        className="p-3.5 rounded-lg border border-border bg-background/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div>
                          <div className="text-sm font-medium">{act.description}</div>
                          <div className="text-xs text-muted-foreground mt-0.5">
                            Owner: {act.responsible_party} • Est: {act.estimated_duration}
                          </div>
                        </div>
                        <StatusBadge
                          label={formatLabel(act.priority)}
                          className={severityBadgeClass(act.priority)}
                        />
                      </div>
                    ))}
                  </div>
                </PageCard>
              )}

              {/* Evaluation Category Scores */}
              {workflowResult.result.evaluation_report?.category_scores && (
                <PageCard className="p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-base font-semibold">Evaluation Breakdown</h4>
                    <span className="text-xs text-muted-foreground">
                      Rating: {workflowResult.result.evaluation_report.effectiveness_rating}
                    </span>
                  </div>
                  <div className="space-y-3">
                    {workflowResult.result.evaluation_report.category_scores.map((cat) => (
                      <div key={cat.category}>
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="font-medium">{cat.category}</span>
                          <span className="font-semibold">{cat.score}%</span>
                        </div>
                        <div className="h-2 rounded-full bg-muted overflow-hidden">
                          <div
                            className="h-full bg-primary rounded-full"
                            style={{ width: `${Math.min(100, cat.score)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </PageCard>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
