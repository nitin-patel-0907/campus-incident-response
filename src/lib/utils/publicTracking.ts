import { getCategoryLabel } from "@/lib/validation/incidentEngine";
import { INSTITUTION_NAME } from "@/lib/config/campusConfig";
import { formatDateTime } from "@/lib/utils/cn";

const TRACKING_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // Excludes 0/O/1/I

export interface HelplineItem {
  nameEn: string;
  nameHi: string;
  number: string;
  noteEn: string;
  noteHi: string;
}

export const ALL_HELPLINES: Record<string, HelplineItem> = {
  emergency: {
    nameEn: "National Emergency",
    nameHi: "राष्ट्रीय आपातकाल",
    number: "112",
    noteEn: "Police, fire, ambulance (24x7)",
    noteHi: "पुलिस, अग्निशमन, एम्बुलेंस (24x7)",
  },
  antiRagging: {
    nameEn: "UGC Anti-Ragging Helpline",
    nameHi: "यूजीसी एंटी-रैगिंग हेल्पलाइन",
    number: "1800-180-5522",
    noteEn: "24x7 toll-free national helpline",
    noteHi: "24x7 टोल-फ्री हेल्पलाइन",
  },
  women: {
    nameEn: "Women's Helpline",
    nameHi: "महिला हेल्पलाइन",
    number: "181",
    noteEn: "24x7 support and safety help",
    noteHi: "24x7 सहायता एवं सुरक्षा",
  },
  cyber: {
    nameEn: "Cyber Crime Helpline",
    nameHi: "साइबर क्राइम हेल्पलाइन",
    number: "1930",
    noteEn: "Online fraud & fake profile reporting",
    noteHi: "ऑनलाइन धोखाधड़ी और नकली प्रोफाइल शिकायत",
  },
  mentalHealth: {
    nameEn: "Tele-MANAS Support",
    nameHi: "टेली-मानस मानसिक सहायता",
    number: "14416",
    noteEn: "24x7 free confidential counselling",
    noteHi: "24x7 निःशुल्क गोपनीय परामर्श",
  },
  ambulance: {
    nameEn: "Ambulance",
    nameHi: "एम्बुलेंस",
    number: "108",
    noteEn: "Medical emergency transport",
    noteHi: "चिकित्सा आपातकाल",
  },
};

export function getContextualHelplines(incidentType?: string): HelplineItem[] {
  const list: HelplineItem[] = [ALL_HELPLINES.emergency];
  switch (incidentType) {
    case "ragging":
      list.push(ALL_HELPLINES.antiRagging, ALL_HELPLINES.mentalHealth);
      break;
    case "sexual_harassment":
      list.push(ALL_HELPLINES.women, ALL_HELPLINES.mentalHealth);
      break;
    case "discrimination":
    case "harassment":
      list.push(ALL_HELPLINES.women, ALL_HELPLINES.mentalHealth);
      break;
    case "cyber":
      list.push(ALL_HELPLINES.cyber);
      break;
    case "medical":
      list.push(ALL_HELPLINES.ambulance, ALL_HELPLINES.mentalHealth);
      break;
    case "fire_electrical":
      list.push(ALL_HELPLINES.ambulance);
      break;
    default:
      list.push(ALL_HELPLINES.antiRagging, ALL_HELPLINES.women);
      break;
  }
  return list;
}

/**
 * Generates a 12-character cryptographically random tracking code formatted as XXXX-XXXX-XXXX.
 */
export function generateTrackingCode(): string {
  const bytes = new Uint8Array(12);
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    throw new Error("Secure random generator is unavailable in this browser.");
  }
  let raw = "";
  for (let i = 0; i < 12; i++) {
    raw += TRACKING_ALPHABET[bytes[i] % TRACKING_ALPHABET.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

export function normalizeTrackingCode(code: string): string {
  return (code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function normalizeComplaintId(id: string): string {
  return (id || "").trim().toUpperCase();
}

/**
 * Computes SHA-256 hex digest of `${incidentId}:${normalizedTrackingCode}` for `publicStatus/{statusKey}`.
 */
export async function computePublicStatusKey(
  incidentId: string,
  trackingCode: string
): Promise<string> {
  const id = normalizeComplaintId(incidentId);
  const code = normalizeTrackingCode(trackingCode);
  if (!id || code.length < 10) {
    throw new Error("Enter a valid complaint ID and tracking code (at least 10 characters).");
  }
  const encoded = new TextEncoder().encode(`${id}:${code}`);
  const hashBuffer = await globalThis.crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function buildWhatsAppShareUrl(params: {
  incidentId: string;
  trackingCode: string;
  trackUrl: string;
}): string {
  const message = [
    `${INSTITUTION_NAME} — Complaint Receipt`,
    `Complaint ID: ${params.incidentId}`,
    `Tracking Code: ${params.trackingCode}`,
    `Check status: ${params.trackUrl}`,
    `(Keep this code private. No complaint details are included in this message.)`,
  ].join("\n");
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

/**
 * Downloads a clean PNG acknowledgement slip containing NO reporter identity and NO description.
 */
export function downloadComplaintSlipPng(params: {
  incidentId: string;
  trackingCode: string;
  incidentType: string;
  location: string;
  status: string;
  createdAtIso: string;
}): boolean {
  if (typeof document === "undefined") return false;
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 660;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;

  // Background (warm ivory + charcoal border)
  ctx.fillStyle = "#FAF7F2";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "#262320";
  ctx.fillRect(0, 0, canvas.width, 96);

  ctx.fillStyle = "#C65D35";
  ctx.fillRect(0, 96, canvas.width, 6);

  // Header text
  ctx.fillStyle = "#FAF7F2";
  ctx.font = "bold 28px system-ui, -apple-system, sans-serif";
  ctx.fillText(INSTITUTION_NAME.slice(0, 42), 48, 48);
  ctx.fillStyle = "#D6CBB8";
  ctx.font = "16px system-ui, -apple-system, sans-serif";
  ctx.fillText("Complaint Acknowledgement Slip (Keep Private)", 48, 76);

  // Main box
  ctx.fillStyle = "#FFFFFF";
  ctx.strokeStyle = "#DED6C8";
  ctx.lineWidth = 2;
  ctx.fillRect(48, 134, 864, 152);
  ctx.strokeRect(48, 134, 864, 152);

  ctx.fillStyle = "#6E655B";
  ctx.font = "600 15px system-ui, -apple-system, sans-serif";
  ctx.fillText("COMPLAINT ID", 78, 174);
  ctx.fillText("TRACKING CODE (SHOWN ONCE)", 480, 174);

  ctx.fillStyle = "#262320";
  ctx.font = "bold 32px ui-monospace, SFMono-Regular, monospace";
  ctx.fillText(params.incidentId, 78, 224);

  ctx.fillStyle = "#C65D35";
  ctx.fillText(params.trackingCode, 480, 224);

  ctx.fillStyle = "#6E655B";
  ctx.font = "14px system-ui, -apple-system, sans-serif";
  ctx.fillText("Use both values on the Track Complaint page from any phone or computer.", 78, 264);

  // Details table (no PII, no description)
  const rows: Array<[string, string]> = [
    ["Category", getCategoryLabel(params.incidentType)],
    ["Campus area", params.location || "Campus Grounds"],
    ["Submitted (IST)", formatDateTime(params.createdAtIso)],
    ["Status", params.status === "unresolved" ? "Submitted / Open" : params.status],
  ];

  let y = 342;
  rows.forEach(([label, value]) => {
    ctx.fillStyle = "#6E655B";
    ctx.font = "600 16px system-ui, -apple-system, sans-serif";
    ctx.fillText(label, 60, y);

    ctx.fillStyle = "#262320";
    ctx.font = "600 18px system-ui, -apple-system, sans-serif";
    ctx.fillText(value.slice(0, 56), 280, y);

    ctx.strokeStyle = "#E8E1D5";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(60, y + 18);
    ctx.lineTo(900, y + 18);
    ctx.stroke();
    y += 52;
  });

  // Helplines footer
  const helplines = getContextualHelplines(params.incidentType)
    .map((h) => `${h.nameEn}: ${h.number}`)
    .join("   |   ");
  ctx.fillStyle = "#F0E9DC";
  ctx.fillRect(48, 558, 864, 64);
  ctx.fillStyle = "#8F2822";
  ctx.font = "bold 14px system-ui, -apple-system, sans-serif";
  ctx.fillText("24x7 Helplines (online filing does not send live responders):", 70, 584);
  ctx.fillStyle = "#262320";
  ctx.font = "600 14px system-ui, -apple-system, sans-serif";
  ctx.fillText(helplines.slice(0, 92), 70, 606);

  const link = document.createElement("a");
  link.download = `${params.incidentId}-slip.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
  return true;
}
