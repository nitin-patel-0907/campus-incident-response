import React from "react";
import { Controller, type UseFormReturn } from "react-hook-form";
import {
  EyeOff,
  FileImage,
  Loader2,
  Lock,
  MapPin,
  Send,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import {
  BLUEPRINT_LIMITS,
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
  SEVERITY_OPTIONS,
  type ReportFormValues,
} from "@/features/incidents/reportSchema";

interface ReportFormFieldsProps {
  form: UseFormReturn<ReportFormValues>;
  locationPickerValue: string;
  onLocationPickerChange: (value: string) => void;
  uploadedImages: ImageAnalysisResult[];
  analyzingImage: boolean;
  isPending: boolean;
  hasSession: boolean;
  onImageAttach: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRemoveImage: (index: number) => void;
  onSubmit: (e?: React.BaseSyntheticEvent) => Promise<void>;
}

export function ReportFormFields({
  form,
  locationPickerValue,
  onLocationPickerChange,
  uploadedImages,
  analyzingImage,
  isPending,
  hasSession,
  onImageAttach,
  onRemoveImage,
  onSubmit,
}: ReportFormFieldsProps) {
  const anonymousValue = form.watch("anonymous");
  const reportValue = form.watch("report") || "";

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

  return (
    <PageCard className="p-5 sm:p-7 xl:col-span-7">
      <form onSubmit={(e) => void onSubmit(e)} className="divide-y divide-border" noValidate>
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

        {/* Section 1: Description */}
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
                Minimum {BLUEPRINT_LIMITS.descriptionMin} characters. Unsent report text stays only
                in memory on this page and is not saved to browser storage.
              </p>
            )}
          </div>
        </section>

        {/* Section 2: Location, Category & Severity */}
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
                  className="min-h-[44px]"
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
                Complaint Category (optional)
              </Label>
              <Controller
                control={form.control}
                name="incidentType"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger
                      id="incident-category"
                      aria-label="Complaint category"
                      className="min-h-[44px]"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="auto_detect">Not sure (auto-classify)</SelectItem>
                      <SelectItem value="theft">Theft</SelectItem>
                      <SelectItem value="harassment">Harassment</SelectItem>
                      <SelectItem value="medical">Medical Emergency</SelectItem>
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
                        tabIndex={
                          active ||
                          (idx === 0 && !SEVERITY_OPTIONS.some((o) => o.value === field.value))
                            ? 0
                            : -1
                        }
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

        {/* Section 3: Reporting Mode & Identity */}
        <section className="py-6 space-y-4">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-foreground">
              3. Privacy &amp; Contact Details
            </h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Identified reporting is the default so campus safety can follow up. Switch to Stay
              Anonymous if you prefer not to share personal details.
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
                Full name and Roll Number / University ID saved privately for follow-up.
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
                No name, Roll Number / University ID, role, or contact info is saved.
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
                  className="min-h-[44px]"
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
                  placeholder="e.g., 2024CS0142"
                  className="min-h-[44px]"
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
                        className="min-h-[44px]"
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
                Identity details are saved in a separate private record readable only by you and the
                authorised administrator.
              </p>
            </div>
          ) : (
            <div className="rounded-lg border border-border bg-muted/40 p-3.5 text-xs text-muted-foreground leading-relaxed flex items-start gap-2.5">
              <EyeOff className="h-4 w-4 text-primary shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold text-foreground">Anonymous mode is on. </span>
                Your name, ID, role, and contact info will not be saved. You can still see your
                report&apos;s status in this browser under My Reports.
              </div>
            </div>
          )}
        </section>

        {/* Section 4: Optional Photo Details */}
        <section className="py-6 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                4. Attach Photo Details (Optional)
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                JPEG, PNG, WebP, or HEIC up to 10 MB. Only a written summary of the photo is saved
                with your report — the photo itself is not stored.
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
                    onClick={() => onRemoveImage(idx)}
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
            disabled={isPending || analyzingImage || !hasSession}
            className="w-full min-h-[48px]"
            size="lg"
          >
            {isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            {isPending
              ? "Saving Report..."
              : !hasSession
              ? "Session Required to Submit"
              : "Submit Report"}
          </Button>
          <div className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground text-center">
            <Lock className="h-3 w-3 shrink-0" />
            <span>
              {!hasSession
                ? "Reconnect your session above before submitting."
                : anonymousValue
                ? "Anonymous report — no contact info saved."
                : "Identified report — name & University ID stored separately."}
            </span>
          </div>
        </div>
      </form>
    </PageCard>
  );
}
