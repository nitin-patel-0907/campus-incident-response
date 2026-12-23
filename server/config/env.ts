import fs from 'fs';
import path from 'path';

export const GEMINI_MODEL = 'gemini-helium';
export const GEMINI_TIMEOUT_MS = 12_000;
export const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024;
export const VALID_INCIDENT_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export interface ServerConfig {
  port: number;
  isProduction: boolean;
  geminiApiKey: string | null;
  appCheckEnforced: boolean;
  firebaseProjectId: string | null;
  firestoreDatabaseId: string | null;
  adminEmail: string;
  adminReauthMaxAgeSeconds: number;
  upstashRedisUrl: string | null;
  upstashRedisToken: string | null;
  allowedOrigins: Set<string>;
}

function readAppletFirebaseConfig(): { projectId: string | null; firestoreDatabaseId: string | null } {
  try {
    const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return { projectId: null, firestoreDatabaseId: null };
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
      projectId?: unknown;
      firestoreDatabaseId?: unknown;
    };
    const projectId =
      typeof parsed.projectId === 'string' &&
      parsed.projectId.trim() &&
      parsed.projectId !== 'remixed-project-id'
        ? parsed.projectId.trim()
        : null;
    const firestoreDatabaseId =
      typeof parsed.firestoreDatabaseId === 'string' &&
      parsed.firestoreDatabaseId.trim() &&
      parsed.firestoreDatabaseId !== '(default)' &&
      parsed.firestoreDatabaseId !== 'remixed-firestore-database-id'
        ? parsed.firestoreDatabaseId.trim()
        : null;
    return { projectId, firestoreDatabaseId };
  } catch {
    return { projectId: null, firestoreDatabaseId: null };
  }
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

  const appletFb = readAppletFirebaseConfig();
  const rawAdminEmail = (
    process.env.ADMIN_EMAIL ||
    process.env.VITE_ADMIN_EMAIL ||
    'nkp.main8946@gmail.com'
  )
    .split(',')[0]
    ?.trim()
    .toLowerCase();

  const parsedReauth = Number(process.env.ADMIN_REAUTH_MAX_AGE_SECONDS);
  const adminReauthMaxAgeSeconds =
    Number.isFinite(parsedReauth) && parsedReauth >= 60 && parsedReauth <= 900
      ? Math.round(parsedReauth)
      : 300;

  return {
    port,
    isProduction: process.env.NODE_ENV === 'production',
    geminiApiKey: process.env.GEMINI_API_KEY?.trim() || null,
    appCheckEnforced: (process.env.APP_CHECK_ENFORCED || '').trim().toLowerCase() === 'true',
    firebaseProjectId:
      process.env.FIREBASE_PROJECT_ID?.trim() ||
      process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
      appletFb.projectId,
    firestoreDatabaseId:
      process.env.FIRESTORE_DATABASE_ID?.trim() ||
      process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID?.trim() ||
      appletFb.firestoreDatabaseId,
    adminEmail: rawAdminEmail || 'nkp.main8946@gmail.com',
    adminReauthMaxAgeSeconds,
    upstashRedisUrl: process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, '') || null,
    upstashRedisToken: process.env.UPSTASH_REDIS_REST_TOKEN?.trim() || null,
    allowedOrigins: getAllowedOrigins(),
  };
}
