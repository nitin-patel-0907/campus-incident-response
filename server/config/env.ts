export const GEMINI_MODEL = 'gemini-helium';
export const GEMINI_TIMEOUT_MS = 12_000;
export const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024;

export interface ServerConfig {
  port: number;
  isProduction: boolean;
  geminiApiKey: string | null;
  upstashRedisUrl: string | null;
  upstashRedisToken: string | null;
  allowedOrigins: Set<string>;
}

export function getAllowedOrigins(): Set<string> {
  const allowed = new Set<string>([
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ]);
  const envOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  for (const origin of envOrigins) allowed.add(origin);
  const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (appUrl) allowed.add(appUrl);
  return allowed;
}

export function loadServerConfig(): ServerConfig {
  const parsedPort = Number(process.env.PORT);
  const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort < 65536
    ? parsedPort
    : 3000;

  return {
    port,
    isProduction: process.env.NODE_ENV === 'production',
    geminiApiKey: process.env.GEMINI_API_KEY?.trim() || null,
    upstashRedisUrl: process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, '') || null,
    upstashRedisToken: process.env.UPSTASH_REDIS_REST_TOKEN?.trim() || null,
    allowedOrigins: getAllowedOrigins(),
  };
}
