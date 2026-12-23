import { initializeApp, type FirebaseApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaV3Provider } from "firebase/app-check";
import { getAuth, GoogleAuthProvider, onAuthStateChanged, type Auth } from "firebase/auth";
import { doc, getDocFromServer, getFirestore, type Firestore } from "firebase/firestore";

export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "",
};

const firestoreDatabaseId = import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || undefined;
const appCheckSiteKey = (import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY || "").trim();

const REQUIRED_FIREBASE_ENV_KEYS = [
  ["VITE_FIREBASE_API_KEY", firebaseConfig.apiKey],
  ["VITE_FIREBASE_PROJECT_ID", firebaseConfig.projectId],
  ["VITE_FIREBASE_APP_ID", firebaseConfig.appId],
  ["VITE_FIREBASE_AUTH_DOMAIN", firebaseConfig.authDomain],
] as const;

export const missingFirebaseEnvVars = REQUIRED_FIREBASE_ENV_KEYS.filter(([, val]) => !val).map(
  ([key]) => key
);

export const isFirebaseConfigured = missingFirebaseEnvVars.length === 0;
export const isAppCheckConfigured = Boolean(appCheckSiteKey);

let app: FirebaseApp | null = null;
let firestoreInstance: Firestore | null = null;
let authInstance: Auth | null = null;

if (isFirebaseConfigured) {
  app = initializeApp(firebaseConfig);
  if (typeof window !== "undefined" && appCheckSiteKey) {
    try {
      initializeAppCheck(app, {
        provider: new ReCaptchaV3Provider(appCheckSiteKey),
        isTokenAutoRefreshEnabled: true,
      });
    } catch (err) {
      console.warn("Firebase App Check initialization skipped:", err);
    }
  }
  firestoreInstance = firestoreDatabaseId
    ? getFirestore(app, firestoreDatabaseId)
    : getFirestore(app);
  authInstance = getAuth(app);
}

// Guarded by FirebaseProvider: components that call db/auth only mount when isFirebaseConfigured is true.
export const db = firestoreInstance as Firestore;
export const auth = authInstance as Auth;
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

// Single authorized campus safety administrator (must match firestore.rules isAdmin())
const DEFAULT_ADMIN_EMAIL = "nkp.main8946@gmail.com";
export const AUTHORIZED_ADMIN_EMAIL = (
  (import.meta.env.VITE_ADMIN_EMAIL || "").split(",")[0]?.trim() || DEFAULT_ADMIN_EMAIL
).toLowerCase();

export const BOOTSTRAPPED_ADMIN_EMAIL = AUTHORIZED_ADMIN_EMAIL;
export const BOOTSTRAPPED_ADMIN_EMAILS = [AUTHORIZED_ADMIN_EMAIL];

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: authInstance?.currentUser?.uid,
      email: authInstance?.currentUser?.email,
      emailVerified: authInstance?.currentUser?.emailVerified,
      isAnonymous: authInstance?.currentUser?.isAnonymous,
      tenantId: authInstance?.currentUser?.tenantId,
      providerInfo:
        authInstance?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Run connectivity probe once after auth resolves and only when signed in,
// swallowing expected denials or offline noise silently.
if (typeof window !== "undefined" && isFirebaseConfigured && authInstance && firestoreInstance) {
  const activeAuth = authInstance;
  const activeDb = firestoreInstance;
  const unsubscribe = onAuthStateChanged(activeAuth, (user) => {
    unsubscribe();
    if (!user) return;
    getDocFromServer(doc(activeDb, "test", "connection")).catch(() => {
      // Silently ignore expected permission-denied / missing probe doc / offline states
    });
  });
}
