import { DEFAULT_REPORT_VALUES, type ReportFormValues } from "@/features/incidents/reportSchema";

export const COMPLAINT_DRAFT_KEY = "cir_complaint_draft_v1";

export interface SavedComplaintDraft {
  values: Omit<ReportFormValues, "website">;
  step: number;
  locationPickerValue: string;
  updatedAt: number;
}

export function loadComplaintDraft(): SavedComplaintDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(COMPLAINT_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedComplaintDraft>;
    if (!parsed || typeof parsed !== "object" || !parsed.values) return null;

    const merged: Omit<ReportFormValues, "website"> = {
      report: typeof parsed.values.report === "string" ? parsed.values.report : DEFAULT_REPORT_VALUES.report,
      incidentType:
        typeof parsed.values.incidentType === "string"
          ? parsed.values.incidentType
          : DEFAULT_REPORT_VALUES.incidentType,
      immediateDanger: Boolean(parsed.values.immediateDanger),
      location:
        typeof parsed.values.location === "string"
          ? parsed.values.location
          : DEFAULT_REPORT_VALUES.location,
      anonymous:
        typeof parsed.values.anonymous === "boolean"
          ? parsed.values.anonymous
          : DEFAULT_REPORT_VALUES.anonymous,
      reporterName:
        typeof parsed.values.reporterName === "string"
          ? parsed.values.reporterName
          : DEFAULT_REPORT_VALUES.reporterName,
      universityId:
        typeof parsed.values.universityId === "string"
          ? parsed.values.universityId
          : DEFAULT_REPORT_VALUES.universityId,
      reporterRole:
        parsed.values.reporterRole === "student" ||
        parsed.values.reporterRole === "faculty" ||
        parsed.values.reporterRole === "staff" ||
        parsed.values.reporterRole === "other"
          ? parsed.values.reporterRole
          : DEFAULT_REPORT_VALUES.reporterRole,
      contact:
        typeof parsed.values.contact === "string"
          ? parsed.values.contact
          : DEFAULT_REPORT_VALUES.contact,
    };

    const step =
      typeof parsed.step === "number" && parsed.step >= 0 && parsed.step <= 3
        ? Math.floor(parsed.step)
        : 0;

    return {
      values: merged,
      step,
      locationPickerValue:
        typeof parsed.locationPickerValue === "string" ? parsed.locationPickerValue : "",
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveComplaintDraft(draft: Omit<SavedComplaintDraft, "updatedAt">): void {
  if (typeof window === "undefined") return;
  try {
    const payload: SavedComplaintDraft = {
      values: {
        report: draft.values.report,
        incidentType: draft.values.incidentType,
        immediateDanger: draft.values.immediateDanger,
        location: draft.values.location,
        anonymous: draft.values.anonymous,
        reporterName: draft.values.reporterName,
        universityId: draft.values.universityId,
        reporterRole: draft.values.reporterRole,
        contact: draft.values.contact,
      },
      step: draft.step,
      locationPickerValue: draft.locationPickerValue,
      updatedAt: Date.now(),
    };
    window.localStorage.setItem(COMPLAINT_DRAFT_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-mode failures
  }
}

export function clearComplaintDraft(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(COMPLAINT_DRAFT_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function hasMeaningfulDraft(values: Partial<ReportFormValues>): boolean {
  return Boolean(
    (values.report || "").trim().length > 0 ||
      (values.location || "").trim().length > 0 ||
      (values.incidentType && values.incidentType !== "auto_detect") ||
      values.immediateDanger ||
      (values.reporterName || "").trim().length > 0 ||
      (values.universityId || "").trim().length > 0 ||
      (values.contact || "").trim().length > 0
  );
}
