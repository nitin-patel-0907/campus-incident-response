import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  browserSessionPersistence,
  getAuth,
  onAuthStateChanged,
  setPersistence,
  type Auth,
} from "firebase/auth";
import { doc, getDocFromServer, getFirestore, type Firestore } from "firebase/firestore";
import { initClientAppCheck } from "@/lib/firebase/appCheck";

export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "",
};

const firestoreDatabaseId = import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || undefined;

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

export const ADMIN_APP_NAME = "campus-admin-session";

let app: FirebaseApp | null = null;
let firestoreInstance: Firestore | null = null;
let authInstance: Auth | null = null;

let adminApp: FirebaseApp | null = null;
let adminFirestoreInstance: Firestore | null = null;
let adminAuthInstance: Auth | null = null;
let adminPersistenceReady: Promise<void> | null = null;

function createFirestoreInstance(targetApp: FirebaseApp): Firestore {
  return firestoreDatabaseId
    ? getFirestore(targetApp, firestoreDatabaseId)
    : getFirestore(targetApp);
}

if (isFirebaseConfigured) {
  app = initializeApp(firebaseConfig);
  initClientAppCheck(app);
  firestoreInstance = createFirestoreInstance(app);
  authInstance = getAuth(app);
}

function ensureAdminAppInitialized(): {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
} {
  if (!adminApp) {
    const existing = getApps().find((item) => item.name === ADMIN_APP_NAME);
    adminApp = existing || initializeApp(firebaseConfig, ADMIN_APP_NAME);
  }
  if (!adminFirestoreInstance) {
    adminFirestoreInstance = createFirestoreInstance(adminApp);
  }
  if (!adminAuthInstance) {
    adminAuthInstance = getAuth(adminApp);
    adminPersistenceReady = setPersistence(adminAuthInstance, browserSessionPersistence).catch(
      () => undefined
    );
  }
  return { app: adminApp, auth: adminAuthInstance, db: adminFirestoreInstance };
}

export async function getAdminAuthReady(): Promise<Auth> {
  const { auth: activeAdminAuth } = ensureAdminAppInitialized();
  if (adminPersistenceReady) {
    await adminPersistenceReady;
  }
  return activeAdminAuth;
}

export function getAdminAuth(): Auth {
  return ensureAdminAppInitialized().auth;
}

export function getAdminDb(): Firestore {
  return ensureAdminAppInitialized().db;
}

export function getFirestoreForRole(isAdmin: boolean): Firestore {
  if (isAdmin && isFirebaseConfigured) {
    return getAdminDb();
  }
  return firestoreInstance as Firestore;
}

// Guest anonymous Firebase instances
export const db = firestoreInstance as Firestore;
export const auth = authInstance as Auth;

// Single authorized campus safety administrator read from env (must match firebase/firestore.rules isAdmin())
export const AUTHORIZED_ADMIN_EMAIL = (
  (import.meta.env.VITE_ADMIN_EMAIL || "").split(",")[0]?.trim() || ""
).toLowerCase();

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
  hasUser: boolean;
  isAnonymous: boolean;
}

/**
 * Throws a sanitized diagnostic error without logging emails, UIDs, tokens, or provider PII.
 */
export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const adminUser = adminAuthInstance?.currentUser;
  const guestUser = authInstance?.currentUser;
  const activeUser = adminUser || guestUser;

  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    hasUser: Boolean(activeUser),
    isAnonymous: Boolean(activeUser?.isAnonymous),
  };

  console.error("Firestore Error:", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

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
