import crypto from 'crypto';

export function normalizeTrackingCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/^TRK-?/i, '')
    .replace(/[\s-]+/g, '');
}

export function verifyTrackingCodeHash(
  providedCode: string,
  saltHex: string,
  expectedHashHex: string
): boolean {
  if (!/^[a-f0-9]{32}$/.test(saltHex) || !/^[a-f0-9]{64}$/.test(expectedHashHex)) {
    return false;
  }
  const normalized = normalizeTrackingCode(providedCode);
  if (!normalized || normalized.length > 64) return false;
  const computedHex = crypto
    .createHash('sha256')
    .update(`${saltHex.toLowerCase()}:${normalized}`)
    .digest('hex');
  const computedBuf = Buffer.from(computedHex, 'hex');
  const expectedBuf = Buffer.from(expectedHashHex.toLowerCase(), 'hex');
  if (computedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(computedBuf, expectedBuf);
}
