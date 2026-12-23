export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
] as const;

export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

function matchesBytes(buf: Uint8Array, offset: number, bytes: number[]): boolean {
  if (buf.length < offset + bytes.length) return false;
  for (let i = 0; i < bytes.length; i += 1) {
    if (buf[offset + i] !== bytes[i]) return false;
  }
  return true;
}

function readAscii(buf: Uint8Array, start: number, end: number): string {
  if (buf.length < end) return "";
  let out = "";
  for (let i = start; i < end; i += 1) {
    out += String.fromCharCode(buf[i]);
  }
  return out;
}

/**
 * Detects real image format from file magic bytes (never trusts MIME header or filename extension).
 * Strictly allows JPEG, PNG, WebP, and HEIC/HEIF.
 */
export function detectImageMimeFromMagicBytes(buf: Uint8Array): AllowedImageMimeType | null {
  if (!buf || buf.length < 12) return null;

  // JPEG: FF D8 FF
  if (matchesBytes(buf, 0, [0xff, 0xd8, 0xff])) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (matchesBytes(buf, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "image/png";
  }

  // WebP: "RIFF" ???? "WEBP"
  if (readAscii(buf, 0, 4) === "RIFF" && readAscii(buf, 8, 12) === "WEBP") {
    return "image/webp";
  }

  // HEIC / HEIF: ISO BMFF "ftyp" box at offset 4 with known brand at offset 8
  if (readAscii(buf, 4, 8) === "ftyp") {
    const brand = readAscii(buf, 8, 12).toLowerCase();
    if (["heic", "heix", "hevc", "hevx"].includes(brand)) {
      return "image/heic";
    }
    if (["mif1", "msf1", "heif"].includes(brand)) {
      return "image/heif";
    }
  }

  return null;
}

export function isAllowedImageMime(mime: string | undefined | null): boolean {
  if (!mime) return false;
  return (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(mime.toLowerCase());
}
