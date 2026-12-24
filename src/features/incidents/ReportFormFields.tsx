import React, { useState } from "react";
import { Controller, type UseFormReturn } from "react-hook-form";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  EyeOff,
  FileImage,
  Loader2,
  Lock,
  MapPin,
  Mic,
  MicOff,
  Phone,
  Send,
  Trash2,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import {
  ACTIVE_CATEGORY_OPTIONS,
  BLUEPRINT_LIMITS,
  getCategoryLabel,
  isAlwaysReviewCategory,
  type ImageAnalysisResult,
} from "@/lib/validation/incidentEngine";
import { PageCard } from "@/components/shared/DashboardPrimitives";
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
  CAMPUS_LOCATIONS,
  OTHER_LOCATION_VALUE,
  WIZARD_STEPS,
  type ReportFormValues,
} from "@/features/incidents/reportSchema";
import { useVoiceInput, type VoiceLang } from "@/features/incidents/useVoiceInput";
import { useLanguage } from "@/lib/i18n/LanguageProvider";

interface ReportFormFieldsProps {
  form: UseFormReturn<ReportFormValues>;
  step: number;
  onStepChange: (nextStep: number) => void;
  locationPickerValue: string;
  onLocationPickerChange: (value: string) => void;
  uploadedImages: ImageAnalysisResult[];
  analyzingImage: boolean;
  isPending: boolean;
  hasSession: boolean;
  hasDraft: boolean;
  onClearDraft: () => void;
  onImageAttach: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRemoveImage: (index: number) => void;
  onSubmit: (e?: React.BaseSyntheticEvent) => Promise<void>;
}

const STEP_FIELDS: ReadonlyArray<Array<keyof ReportFormValues>> = [
  ["report", "incidentType", "immediateDanger"],
  ["location"],
  ["anonymous", "reporterName", "universityId", "reporterRole", "contact"],
  [],
];

export function ReportFormFields({
  form,
  step,
  onStepChange,
  locationPickerValue,
  onLocationPickerChange,
  uploadedImages,
  analyzingImage,
  isPending,
  hasSession,
  hasDraft,
  onClearDraft,
  onImageAttach,
  onRemoveImage,
  onSubmit,
}: ReportFormFieldsProps) {
  const { t } = useLanguage();
  const [voiceLang, setVoiceLang] = useState<VoiceLang>("en-IN");

  const anonymousValue = form.watch("anonymous");
  const reportValue = form.watch("report") || "";
  const incidentTypeValue = form.watch("incidentType");
  const immediateDangerValue = form.watch("immediateDanger");
  const locationValue = form.watch("location") || "";

  const voice = useVoiceInput({
    lang: voiceLang,
    onTranscript: (spoken) => {
      const current = form.getValues("report") || "";
      const separator = current.trim().length > 0 ? " " : "";
      const next = `${current}${separator}${spoken}`.slice(0, BLUEPRINT_LIMITS.descriptionMax);
      form.setValue("report", next, { shouldDirty: true, shouldValidate: true });
    },
  });

  const setReportingMode = (isAnon: boolean) => {
    form.setValue("anonymous", isAnon, { shouldDirty: true, shouldValidate: true });
    if (isAnon) {
      form.setValue("reporterName", "", { shouldValidate: true });
      form.setValue("universityId", "", { shouldValidate: true });
      form.setValue("contact", "", { shouldValidate: true });
      form.clearErrors(["reporterName", "universityId", "contact"]);
    }
  };

  const handleModeRadioKeyDown = (e: React.KeyboardEvent, currentIsAnon: boolean) => {
    if (
      e.key === "ArrowLeft" ||
      e.key === "ArrowRight" ||
      e.key === "ArrowUp" ||
      e.key === "ArrowDown"
    ) {
      e.preventDefault();
      setReportingMode(!currentIsAnon);
    }
  };

  const handleNext = async () => {
    const fields = STEP_FIELDS[step] || [];
    const valid = fields.length > 0 ? await form.trigger(fields) : true;
    if (!valid) return;
    if (voice.isListening) voice.stop();
    onStepChange(Math.min(WIZARD_STEPS.length - 1, step + 1));
  };

  const handleBack = () => {
    if (voice.isListening) voice.stop();
    onStepChange(Math.max(0, step - 1));
  };

  const progressPercent = Math.round(((step + 1) / WIZARD_STEPS.length) * 100);
  const categoryLabel =
    incidentTypeValue === "auto_detect"
      ? "Not sure (auto-check)"
      : getCategoryLabel(incidentTypeValue);

  return (
    <PageCard className="p-5 sm:p-7 xl:col-span-7">
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-6" noValidate>
        {/* Invisible honeypot field to deter simple automated bots */}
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

        {/* Wizard Progress Header */}
        <div className="space-y-3 border-b border-border pb-4">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-foreground">
              Step {step + 1} of {WIZARD_STEPS.length}: {WIZARD_STEPS[step].label}
            </span>
            {hasDraft && (
              <button
                type="button"
                onClick={onClearDraft}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-destructive transition-colors"
              >
                <Trash2 className="h-3 w-3" />
                Clear draft
              </button>
            )}
          </div>

          <div
            className="h-2 w-full rounded-full bg-muted overflow-hidden"
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={WIZARD_STEPS.length}
            aria-valuenow={step + 1}
            aria-label={`Step ${step + 1} of ${WIZARD_STEPS.length}`}
          >
            <div
              className="h-full bg-primary transition-all duration-300 ease-out rounded-full"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {WIZARD_STEPS.map((item, idx) => {
              const isActive = idx === step;
              const isDone = idx < step;
              return (
                <button
                  key={item.key}
                  type="button"
                  disabled={idx > step}
                  onClick={() => {
                    if (idx < step) {
                      if (voice.isListening) voice.stop();
                      onStepChange(idx);
                    }
                  }}
                  className={`flex items-center gap-1 text-left text-[11px] py-1 rounded transition-colors ${
                    isActive
                      ? "font-semibold text-primary"
                      : isDone
                      ? "font-medium text-foreground hover:text-primary cursor-pointer"
                      : "text-muted-foreground/70 cursor-default"
                  }`}
                >
                  {isDone ? (
                    <Check className="h-3 w-3 text-success shrink-0" />
                  ) : (
                    <span className="font-mono text-[10px] shrink-0">{idx + 1}.</span>
                  )}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step 1: What happened */}
        {step === 0 && (
          <section className="space-y-5">
            <div className="space-y-2.5">
              <Label className="text-sm font-semibold text-foreground block">
                What kind of issue is this?
              </Label>
              <Controller
                control={form.control}
                name="incidentType"
                render={({ field }) => (
                  <div
                    className="grid grid-cols-2 sm:grid-cols-3 gap-2"
                    role="radiogroup"
                    aria-label="Complaint category"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={field.value === "auto_detect"}
                      onClick={() => field.onChange("auto_detect")}
                      className={`min-h-[44px] px-3 py-2 rounded-lg text-left text-xs font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        field.value === "auto_detect"
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-background text-foreground border-border hover:bg-muted/70"
                      }`}
                    >
                      Not sure (auto)
                    </button>
                    {ACTIVE_CATEGORY_OPTIONS.map((opt) => {
                      const active = field.value === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => field.onChange(opt.value)}
                          className={`min-h-[44px] px-3 py-2 rounded-lg text-left text-xs font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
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
              {isAlwaysReviewCategory(incidentTypeValue) && (
                <p className="text-xs text-foreground/85 bg-warning/10 border border-warning/35 rounded-lg p-3 leading-relaxed">
                  {incidentTypeValue === "ragging"
                    ? "Ragging complaints always go directly to confidential human review. You can also call the 24x7 Anti-Ragging Helpline: 1800-180-5522."
                    : incidentTypeValue === "sexual_harassment"
                    ? "Sexual harassment complaints always go directly to confidential human review for ICC process handling. Helpline: 181."
                    : "Harassment complaints are always queued for private human review."}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="incident-report" className="text-sm font-semibold text-foreground">
                  Tell us what happened *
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
                placeholder="Write in English, Hindi, or Hinglish. Share what happened and any helpful details..."
                aria-invalid={Boolean(form.formState.errors.report)}
                aria-describedby="incident-report-help"
                {...form.register("report")}
              />

              {voice.isSupported && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted/40 p-1">
                    <button
                      type="button"
                      onClick={() => setVoiceLang("en-IN")}
                      className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors ${
                        voiceLang === "en-IN"
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      English (India)
                    </button>
                    <button
                      type="button"
                      onClick={() => setVoiceLang("hi-IN")}
                      className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors ${
                        voiceLang === "hi-IN"
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      हिन्दी / Hinglish
                    </button>
                  </div>

                  <Button
                    type="button"
                    variant={voice.isListening ? "destructive" : "outline"}
                    size="sm"
                    onClick={voice.toggle}
                    className="min-h-[40px]"
                    aria-pressed={voice.isListening}
                  >
                    {voice.isListening ? (
                      <MicOff className="h-4 w-4" />
                    ) : (
                      <Mic className="h-4 w-4 text-primary" />
                    )}
                    {voice.isListening ? "Stop speaking" : "Speak to type"}
                  </Button>
                </div>
              )}

              {voice.voiceError && (
                <p role="alert" className="text-xs text-destructive font-medium">
                  {voice.voiceError}
                </p>
              )}

              {form.formState.errors.report ? (
                <p role="alert" className="text-xs text-destructive font-medium">
                  {form.formState.errors.report.message}
                </p>
              ) : (
                <p id="incident-report-help" className="text-[11px] text-muted-foreground">
                  At least {BLUEPRINT_LIMITS.descriptionMin} characters. Your draft is saved on this
                  device until you submit.
                </p>
              )}
            </div>

            <div
              className={`rounded-xl border p-3.5 transition-colors ${
                immediateDangerValue
                  ? "border-destructive/50 bg-destructive/10"
                  : "border-border bg-muted/30"
              }`}
            >
              <label className="flex items-start gap-3 cursor-pointer min-h-[32px]">
                <input
                  type="checkbox"
                  className="mt-0.5 h-5 w-5 rounded border-border accent-destructive shrink-0"
                  {...form.register("immediateDanger")}
                />
                <div className="space-y-1">
                  <span className="text-sm font-semibold text-foreground block">
                    Someone is in danger right now
                  </span>
                  <span className="text-xs text-muted-foreground block leading-relaxed">
                    Check this to flag the complaint as critical priority automatically.
                  </span>
                </div>
              </label>

              {immediateDangerValue && (
                <div className="mt-3 pt-3 border-t border-destructive/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-1.5 text-destructive font-medium">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    This form does not send live responders. Call emergency help first.
                  </span>
                  <a
                    href="tel:112"
                    className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 rounded-lg bg-destructive text-destructive-foreground font-semibold shrink-0"
                  >
                    <Phone className="h-3.5 w-3.5" />
                    Call 112
                  </a>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Step 2: Where did it happen */}
        {step === 1 && (
          <section className="space-y-4">
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-foreground">
                Where on campus did it happen?
              </h3>
              <p className="text-xs text-muted-foreground">
                Optional. Skip this step if you are unsure or in a hurry.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="location-select" className="text-xs font-medium text-foreground">
                Campus location
              </Label>
              <Select
                value={locationPickerValue}
                onValueChange={(val) => {
                  onLocationPickerChange(val);
                  if (val === OTHER_LOCATION_VALUE) {
                    form.setValue("location", "", { shouldDirty: true });
                  } else {
                    form.setValue("location", val, { shouldDirty: true });
                  }
                }}
              >
                <SelectTrigger
                  id="location-select"
                  aria-label="Choose a campus location"
                  className="min-h-[48px]"
                >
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
                  <MapPin className="h-4 w-4 text-muted-foreground absolute left-3 top-[26px] -translate-y-1/2 pointer-events-none" />
                  <Input
                    id="location"
                    maxLength={BLUEPRINT_LIMITS.locationMax}
                    placeholder="Type the building, floor, room number, or landmark"
                    className="pl-9 min-h-[48px]"
                    aria-label="Custom campus location"
                    {...form.register("location")}
                  />
                </div>
              )}
            </div>
          </section>
        )}

        {/* Step 3: Your details */}
        {step === 2 && (
          <section className="space-y-4">
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-foreground">
                Show my name?
              </h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Choose anonymous if you prefer privacy. Sharing your details lets staff contact you
                for follow-up.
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
                className={`text-left min-h-[48px] rounded-xl border p-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  !anonymousValue
                    ? "border-primary bg-primary/8 ring-1 ring-primary/30"
                    : "border-border bg-background hover:bg-muted/50"
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <UserRound className="h-4 w-4 text-primary shrink-0" />
                  Share my name
                </div>
                <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">
                  Name and Roll Number / University ID saved privately for follow-up.
                </p>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={anonymousValue}
                tabIndex={anonymousValue ? 0 : -1}
                onClick={() => setReportingMode(true)}
                onKeyDown={(e) => handleModeRadioKeyDown(e, true)}
                className={`text-left min-h-[48px] rounded-xl border p-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  anonymousValue
                    ? "border-primary bg-primary/8 ring-1 ring-primary/30"
                    : "border-border bg-background hover:bg-muted/50"
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <EyeOff className="h-4 w-4 text-primary shrink-0" />
                  Stay anonymous
                </div>
                <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">
                  No name, Roll Number, role, or mobile number is saved.
                </p>
              </button>
            </div>

            {!anonymousValue ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                <div className="space-y-1.5">
                  <Label htmlFor="reporter-name" className="text-xs font-medium text-foreground">
                    Full name *
                  </Label>
                  <Input
                    id="reporter-name"
                    maxLength={BLUEPRINT_LIMITS.displayNameMax}
                    placeholder="Your full name"
                    className="min-h-[46px]"
                    aria-invalid={Boolean(form.formState.errors.reporterName)}
                    {...form.register("reporterName")}
                  />
                  {form.formState.errors.reporterName && (
                    <p role="alert" className="text-xs text-destructive font-medium">
                      {form.formState.errors.reporterName.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="university-id" className="text-xs font-medium text-foreground">
                    Roll Number / University ID *
                  </Label>
                  <Input
                    id="university-id"
                    maxLength={BLUEPRINT_LIMITS.universityIdMax}
                    placeholder="e.g. 2024CS0142"
                    className="min-h-[46px]"
                    aria-invalid={Boolean(form.formState.errors.universityId)}
                    {...form.register("universityId")}
                  />
                  {form.formState.errors.universityId && (
                    <p role="alert" className="text-xs text-destructive font-medium">
                      {form.formState.errors.universityId.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="reporter-role" className="text-xs font-medium text-foreground">
                    Role
                  </Label>
                  <Controller
                    control={form.control}
                    name="reporterRole"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger
                          id="reporter-role"
                          aria-label="Reporter role"
                          className="min-h-[46px]"
                        >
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
                    Mobile number (optional)
                  </Label>
                  <Input
                    id="reporter-contact"
                    type="tel"
                    inputMode="numeric"
                    maxLength={15}
                    placeholder="10-digit Indian mobile number"
                    className="min-h-[46px]"
                    aria-invalid={Boolean(form.formState.errors.contact)}
                    {...form.register("contact")}
                  />
                  {form.formState.errors.contact && (
                    <p role="alert" className="text-xs text-destructive font-medium">
                      {form.formState.errors.contact.message}
                    </p>
                  )}
                </div>

                <p className="sm:col-span-2 text-[11px] text-muted-foreground flex items-center gap-1.5">
                  <Lock className="h-3 w-3 shrink-0" />
                  Your personal details are saved in a separate private record readable only by you
                  and the authorised administrator.
                </p>
              </div>
            ) : (
              <div className="rounded-lg border border-border bg-muted/40 p-3.5 text-xs text-muted-foreground leading-relaxed flex items-start gap-2.5">
                <EyeOff className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-foreground">Anonymous mode is on. </span>
                  Your name, Roll Number, role, and mobile number will not be saved. You can still
                  check status updates in this browser under My Complaints.
                </div>
              </div>
            )}
          </section>
        )}

        {/* Step 4: Optional Photo & Review */}
        {step === 3 && (
          <section className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-foreground">
                  Add a photo (optional)
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Only a written summary of the photo is saved. The photo file itself is not stored.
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
                {analyzingImage ? "Checking photo..." : "Attach photo"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                  disabled={analyzingImage}
                  className="sr-only"
                  onChange={onImageAttach}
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
                            "Not analysed — manual check required"
                          ) : (
                            <>
                              Automated check ·{" "}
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
                      onClick={() => onRemoveImage(idx)}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            )}

            <div className="rounded-xl border border-border bg-muted/25 divide-y divide-border text-xs">
              <div className="p-3.5 flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="text-[11px] font-medium text-muted-foreground">
                    What happened
                  </div>
                  <div className="font-semibold text-foreground">{categoryLabel}</div>
                  <p className="text-foreground/85 leading-relaxed line-clamp-3">
                    {reportValue || "—"}
                  </p>
                  {immediateDangerValue && (
                    <span className="inline-block text-[11px] font-semibold text-destructive">
                      Flagged: someone is in danger right now
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onStepChange(0)}
                  className="text-primary font-medium shrink-0 hover:underline"
                >
                  Edit
                </button>
              </div>

              <div className="p-3.5 flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-[11px] font-medium text-muted-foreground">Where</div>
                  <div className="font-medium text-foreground">
                    {locationValue.trim() || "Auto-detect / Campus Grounds"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onStepChange(1)}
                  className="text-primary font-medium shrink-0 hover:underline"
                >
                  Edit
                </button>
              </div>

              <div className="p-3.5 flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-[11px] font-medium text-muted-foreground">Your details</div>
                  <div className="font-medium text-foreground">
                    {anonymousValue
                      ? "Stay anonymous (no personal info saved)"
                      : `${form.getValues("reporterName") || "Identified"} (${form.getValues("universityId") || "ID"})`}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onStepChange(2)}
                  className="text-primary font-medium shrink-0 hover:underline"
                >
                  Edit
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-muted/35 p-3.5 space-y-2.5 text-xs">
              <p className="text-muted-foreground leading-relaxed">{t.dpdp.notice}</p>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 rounded border-border accent-primary shrink-0"
                  aria-invalid={Boolean(form.formState.errors.dpdpConsent)}
                  {...form.register("dpdpConsent")}
                />
                <span className="font-medium text-foreground leading-snug">
                  {t.dpdp.consentLabel}
                </span>
              </label>
              {form.formState.errors.dpdpConsent && (
                <p role="alert" className="text-xs text-destructive font-medium">
                  {t.dpdp.consentError}
                </p>
              )}
            </div>
          </section>
        )}

        {/* Wizard Footer Controls */}
        <div className="pt-4 border-t border-border flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
          {step > 0 ? (
            <Button
              type="button"
              variant="outline"
              onClick={handleBack}
              disabled={isPending}
              className="min-h-[46px] sm:min-w-[120px]"
            >
              <ArrowLeft className="h-4 w-4" />
              Back
            </Button>
          ) : (
            <div />
          )}

          {step < WIZARD_STEPS.length - 1 ? (
            <Button
              type="button"
              onClick={() => void handleNext()}
              className="min-h-[46px] sm:min-w-[140px]"
            >
              Next
              <ArrowRight className="h-4 w-4" />
            </Button>
          ) : (
            <Button
              type="submit"
              disabled={isPending || analyzingImage || !hasSession}
              className="min-h-[48px] sm:min-w-[200px]"
              size="lg"
            >
              {isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              {isPending
                ? "Saving complaint..."
                : !hasSession
                ? "Session required"
                : "Submit complaint"}
            </Button>
          )}
        </div>

        {step === WIZARD_STEPS.length - 1 && (
          <div className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground text-center">
            <Lock className="h-3 w-3 shrink-0" />
            <span>
              {!hasSession
                ? "Reconnect your session above before submitting."
                : anonymousValue
                ? "Anonymous complaint — no contact info saved."
                : "Personal details stored in a separate private record."}
            </span>
          </div>
        )}
      </form>
    </PageCard>
  );
}
