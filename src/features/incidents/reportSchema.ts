import { z } from "zod";
import { BLUEPRINT_LIMITS } from "@/lib/validation/incidentEngine";
import { CAMPUS_LOCATIONS } from "@/lib/config/campusConfig";

export { CAMPUS_LOCATIONS };

export const OTHER_LOCATION_VALUE = "__other__";

export const WIZARD_STEPS = [
  { key: "what", label: "What happened" },
  { key: "where", label: "Where" },
  { key: "who", label: "Your details" },
  { key: "review", label: "Photo & send" },
] as const;

export const PIPELINE_STEPS = [
  { key: "classify", label: "Check complaint details" },
  { key: "review", label: "Apply safety review rules" },
  { key: "save", label: "Save complaint and assign ID" },
] as const;

/**
 * Strips spaces, hyphens, parentheses and an optional Indian country/trunk prefix (+91 / 91 / 0)
 * to return the 10-digit Indian mobile number, or null if invalid.
 */
export function normalizeIndianPhone(raw: string | undefined | null): string | null {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  const compact = trimmed.replace(/[\s\-().]/g, "");
  let digits = compact;
  if (digits.startsWith("+91")) {
    digits = digits.slice(3);
  } else if (digits.length === 12 && digits.startsWith("91")) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith("0")) {
    digits = digits.slice(1);
  }
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

export const reportSchema = z
  .object({
    report: z
      .string()
      .trim()
      .min(
        BLUEPRINT_LIMITS.descriptionMin,
        `Please write at least ${BLUEPRINT_LIMITS.descriptionMin} characters describing what happened.`
      )
      .max(BLUEPRINT_LIMITS.descriptionMax),
    incidentType: z.string(),
    immediateDanger: z.boolean(),
    location: z.string().max(BLUEPRINT_LIMITS.locationMax),
    anonymous: z.boolean(),
    reporterName: z.string().max(BLUEPRINT_LIMITS.displayNameMax).optional(),
    universityId: z.string().max(BLUEPRINT_LIMITS.universityIdMax).optional(),
    reporterRole: z.enum(["student", "faculty", "staff", "other"]),
    contact: z.string().max(BLUEPRINT_LIMITS.contactMax).optional(),
    dpdpConsent: z.boolean().refine((v) => v === true, {
      message: "Please tick the privacy confirmation box before submitting.",
    }),
    // Honeypot anti-bot field (must remain empty for human submissions)
    website: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.anonymous) {
      const cleanName = (data.reporterName || "").trim();
      const cleanUniId = (data.universityId || "").trim();

      if (cleanName.length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["reporterName"],
          message: "Full name is required when sharing your name (at least 2 characters).",
        });
      }

      if (cleanUniId.length < BLUEPRINT_LIMITS.universityIdMin) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["universityId"],
          message: `Roll Number / University ID is required (at least ${BLUEPRINT_LIMITS.universityIdMin} characters).`,
        });
      }

      const rawPhone = (data.contact || "").trim();
      if (rawPhone.length > 0 && normalizeIndianPhone(rawPhone) === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["contact"],
          message: "Enter a valid 10-digit Indian mobile number (starting with 6–9), or leave blank.",
        });
      }
    }
  });

export type ReportFormValues = z.infer<typeof reportSchema>;

export const DEFAULT_REPORT_VALUES: ReportFormValues = {
  report: "",
  incidentType: "auto_detect",
  immediateDanger: false,
  location: "",
  anonymous: false,
  reporterName: "",
  universityId: "",
  reporterRole: "student",
  contact: "",
  dpdpConsent: false,
  website: "",
};
