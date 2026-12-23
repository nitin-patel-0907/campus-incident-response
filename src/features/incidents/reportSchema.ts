import { z } from "zod";
import { BLUEPRINT_LIMITS } from "@/lib/validation/incidentEngine";

export const CAMPUS_LOCATIONS = [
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

export const OTHER_LOCATION_VALUE = "__other__";

export const SEVERITY_OPTIONS = [
  { value: "auto_detect", label: "Not sure" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "critical", label: "Critical" },
] as const;

export const PIPELINE_STEPS = [
  { key: "classify", label: "Sort incident details" },
  { key: "review", label: "Check safety review rules" },
  { key: "save", label: "Save and confirm report" },
] as const;

export const reportSchema = z
  .object({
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
          message: "Full name is required for identified reports (at least 2 characters).",
        });
      }

      if (cleanUniId.length < BLUEPRINT_LIMITS.universityIdMin) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["universityId"],
          message: `University ID / Roll Number is required for identified reports (at least ${BLUEPRINT_LIMITS.universityIdMin} characters).`,
        });
      }
    }
  });

export type ReportFormValues = z.infer<typeof reportSchema>;

export const DEFAULT_REPORT_VALUES: ReportFormValues = {
  report: "",
  incidentType: "auto_detect",
  severity: "auto_detect",
  location: "",
  anonymous: false,
  reporterName: "",
  universityId: "",
  reporterRole: "student",
  contact: "",
  website: "",
};
