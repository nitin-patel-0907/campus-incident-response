const TRACKING_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 unambiguous chars (5 bits/char)
const TRACKING_GROUPS = 4;
const GROUP_LENGTH = 4; // 16 chars = 80 bits of entropy

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function generateTrackingCode(): string {
  const totalChars = TRACKING_GROUPS * GROUP_LENGTH;
  const randomBytes = new Uint8Array(totalChars);
  crypto.getRandomValues(randomBytes);

  const chars: string[] = [];
  for (let i = 0; i < totalChars; i++) {
    chars.push(TRACKING_ALPHABET[randomBytes[i] % TRACKING_ALPHABET.length]);
  }

  const groups: string[] = [];
  for (let g = 0; g < TRACKING_GROUPS; g++) {
    groups.push(chars.slice(g * GROUP_LENGTH, (g + 1) * GROUP_LENGTH).join(""));
  }

  return `TRK-${groups.join("-")}`;
}

export function generateTrackingSalt(): string {
  const saltBytes = new Uint8Array(16);
  crypto.getRandomValues(saltBytes);
  return bytesToHex(saltBytes);
}

export function normalizeTrackingCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/^TRK-?/i, "")
    .replace(/[\s-]+/g, "");
}

export async function hashTrackingCode(trackingCode: string, saltHex: string): Promise<string> {
  const normalized = normalizeTrackingCode(trackingCode);
  const input = new TextEncoder().encode(`${saltHex.toLowerCase()}:${normalized}`);
  const digest = await crypto.subtle.digest("SHA-256", input);
  return bytesToHex(new Uint8Array(digest));
}

export async function createTrackingCredential(): Promise<{
  trackingCode: string;
  trackingCodeSalt: string;
  trackingCodeHash: string;
}> {
  const trackingCode = generateTrackingCode();
  const trackingCodeSalt = generateTrackingSalt();
  const trackingCodeHash = await hashTrackingCode(trackingCode, trackingCodeSalt);
  return { trackingCode, trackingCodeSalt, trackingCodeHash };
}
