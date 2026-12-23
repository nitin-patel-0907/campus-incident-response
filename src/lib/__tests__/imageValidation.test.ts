import { describe, expect, it } from "vitest";
import { detectImageMimeFromMagicBytes } from "@/lib/imageValidation";

describe("detectImageMimeFromMagicBytes", () => {
  it("recognizes valid JPEG, PNG, WebP, and HEIC signatures", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const webp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, // RIFF
      0x00, 0x00, 0x00, 0x00,
      0x57, 0x45, 0x42, 0x50, // WEBP
    ]);
    const heic = new Uint8Array([
      0x00, 0x00, 0x00, 0x18,
      0x66, 0x74, 0x79, 0x70, // ftyp
      0x68, 0x65, 0x69, 0x63, // heic
    ]);

    expect(detectImageMimeFromMagicBytes(jpeg)).toBe("image/jpeg");
    expect(detectImageMimeFromMagicBytes(png)).toBe("image/png");
    expect(detectImageMimeFromMagicBytes(webp)).toBe("image/webp");
    expect(detectImageMimeFromMagicBytes(heic)).toBe("image/heic");
  });

  it("rejects spoofed SVG/HTML/EXE/GIF payloads even if renamed to .jpg", () => {
    const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>");
    const html = new TextEncoder().encode("<html><script>alert(1)</script></html>");
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0]);
    const tiny = new Uint8Array([0xff, 0xd8, 0xff]);

    expect(detectImageMimeFromMagicBytes(svg)).toBeNull();
    expect(detectImageMimeFromMagicBytes(html)).toBeNull();
    expect(detectImageMimeFromMagicBytes(gif)).toBeNull();
    expect(detectImageMimeFromMagicBytes(tiny)).toBeNull();
  });
});
