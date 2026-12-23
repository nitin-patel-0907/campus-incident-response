import type { FirebaseApp } from "firebase/app";
import { getToken, initializeAppCheck, ReCaptchaV3Provider, type AppCheck } from "firebase/app-check";

const appCheckSiteKey = (import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY || "").trim();

export const isAppCheckConfigured = Boolean(appCheckSiteKey);

let appCheckInstance: AppCheck | null = null;

export function initClientAppCheck(app: FirebaseApp): AppCheck | null {
  if (typeof window === "undefined" || !appCheckSiteKey) {
    return null;
  }
  if (appCheckInstance) {
    return appCheckInstance;
  }
  try {
    appCheckInstance = initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(appCheckSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
    return appCheckInstance;
  } catch (err) {
    console.warn("Firebase App Check initialization skipped:", err instanceof Error ? err.name : "error");
    return null;
  }
}

export async function getAppCheckHeaders(): Promise<Record<string, string>> {
  if (!appCheckInstance) return {};
  try {
    const result = await getToken(appCheckInstance, false);
    if (result?.token) {
      return { "X-Firebase-AppCheck": result.token };
    }
    return {};
  } catch {
    return {};
  }
}
