import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { getApps, initializeApp } from "firebase/app";
import {
  type User,
  getIdTokenResult,
  inMemoryPersistence,
  initializeAuth,
  onAuthStateChanged,
  sendEmailVerification,
  signInAnonymously,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import { doc, getDoc, serverTimestamp, writeBatch } from "firebase/firestore";
import { AlertTriangle } from "lucide-react";
import {
  AUTHORIZED_ADMIN_EMAIL,
  auth,
  firebaseConfig,
  getAdminAuthReady,
  getAdminDb,
  isFirebaseConfigured,
  missingFirebaseEnvVars,
} from "@/lib/firebase/client";
import { BLUEPRINT_LIMITS, clampStr } from "@/lib/validation/heuristics";
import {
  formatAdminSignInError,
  formatAnonymousAuthError,
  getFirebaseErrorCode,
} from "@/features/auth/authErrors";

const ADMIN_VERIFIER_APP_NAME = "admin-auth-verifier";
export const LEGACY_DRAFT_STORAGE_KEY = "campus_safety_report_draft_v1";

export const ADMIN_ACCESS_DENIED_MESSAGE =
  "Access denied. This account is not the authorized administrator.";

let secondaryVerifierAuthInstance: ReturnType<typeof initializeAuth> | null = null;

function getSecondaryVerifierAuth() {
  if (secondaryVerifierAuthInstance) {
    return secondaryVerifierAuthInstance;
  }
  const existing = getApps().find((a) => a.name === ADMIN_VERIFIER_APP_NAME);
  const secondaryApp = existing || initializeApp(firebaseConfig, ADMIN_VERIFIER_APP_NAME);
  secondaryVerifierAuthInstance = initializeAuth(secondaryApp, {
    persistence: inMemoryPersistence,
  });
  return secondaryVerifierAuthInstance;
}

function clearLegacyStoredDraft() {
  try {
    window.localStorage.removeItem(LEGACY_DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage restrictions
  }
}

async function ensureAdminProfile(adminUser: User): Promise<void> {
  const adminDb = getAdminDb();
  const profileRef = doc(adminDb, "users", adminUser.uid);
  const profileSnap = await getDoc(profileRef);
  if (profileSnap.exists()) return;

  const batch = writeBatch(adminDb);
  batch.set(profileRef, {
    uid: adminUser.uid,
    displayName: clampStr(
      adminUser.displayName || adminUser.email?.split("@")[0] || "Campus Administrator",
      BLUEPRINT_LIMITS.displayNameMax
    ),
    role: "member",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(adminDb, "users", adminUser.uid, "private", "info"), {
    uid: adminUser.uid,
    email: clampStr(adminUser.email || "unknown@campus.edu", BLUEPRINT_LIMITS.emailMax),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

// Strict 3-factor admin verification matching firebase/firestore.rules isAdmin():
// 1. Non-anonymous & verified email
// 2. Exact match against the single authorized admin email
// 3. Server-issued custom claim { admin: true }
// eslint-disable-next-line react-refresh/only-export-components
export async function resolveIsAdminForUser(
  targetUser: User,
  forceRefresh = false
): Promise<boolean> {
  if (targetUser.isAnonymous || !targetUser.emailVerified) {
    return false;
  }
  const email = (targetUser.email || "").trim().toLowerCase();
  if (!AUTHORIZED_ADMIN_EMAIL || email !== AUTHORIZED_ADMIN_EMAIL) {
    return false;
  }
  try {
    const tokenResult = await getIdTokenResult(targetUser, forceRefresh);
    return tokenResult.claims.admin === true;
  } catch {
    return false;
  }
}

interface AuthContextValue {
  user: User | null;
  guestUser: User | null;
  adminUser: User | null;
  authReady: boolean;
  isAdmin: boolean;
  signingIn: boolean;
  sendingVerificationEmail: boolean;
  authNeedsVerification: boolean;
  retryingSession: boolean;
  authError: string | null;
  sessionError: string | null;
  sessionShortError: string | null;
  adminDialogOpen: boolean;
  openAdminDialog: () => void;
  closeAdminDialog: () => void;
  clearAuthError: () => void;
  signInAdminWithEmail: (email: string, password: string) => Promise<void>;
  sendAdminVerificationEmail: (email: string, password: string) => Promise<void>;
  endGuestSession: () => Promise<void>;
  signOutUser: () => Promise<void>;
  retryAnonymousSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [guestUser, setGuestUser] = useState<User | null>(null);
  const [adminUser, setAdminUser] = useState<User | null>(null);
  const [guestReady, setGuestReady] = useState(!isFirebaseConfigured);
  const [adminReady, setAdminReady] = useState(!isFirebaseConfigured);
  const [isAdmin, setIsAdmin] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [sendingVerificationEmail, setSendingVerificationEmail] = useState(false);
  const [authNeedsVerification, setAuthNeedsVerification] = useState(false);
  const [retryingSession, setRetryingSession] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [sessionShortError, setSessionShortError] = useState<string | null>(null);
  const [adminDialogOpen, setAdminDialogOpen] = useState(false);

  const anonAttemptedRef = useRef(false);
  const anonInFlightRef = useRef(false);

  // Purge any legacy persisted report drafts containing PII
  useEffect(() => {
    clearLegacyStoredDraft();
  }, []);

  // Guest anonymous session listener (completely isolated from admin auth app)
  useEffect(() => {
    if (!isFirebaseConfigured) return;

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (!nextUser) {
        setGuestUser(null);

        if (!anonAttemptedRef.current && !anonInFlightRef.current) {
          anonAttemptedRef.current = true;
          anonInFlightRef.current = true;
          try {
            const cred = await signInAnonymously(auth);
            setGuestUser(cred.user);
            setSessionError(null);
            setSessionShortError(null);
          } catch (err) {
            const code = getFirebaseErrorCode(err);
            console.warn(
              `Anonymous sign-in unavailable (${code || "unknown"}). Verify Anonymous Auth and account-creation restrictions in Firebase Console.`
            );
            const formatted = formatAnonymousAuthError(err);
            setSessionShortError(formatted.shortMessage);
            setSessionError(formatted.userMessage);
          } finally {
            anonInFlightRef.current = false;
          }
        }

        setGuestReady(true);
        return;
      }

      anonAttemptedRef.current = false;
      setSessionError(null);
      setSessionShortError(null);
      setGuestUser(nextUser);
      setGuestReady(true);
    });

    return () => unsubscribe();
  }, []);

  // Separate named admin session listener (browserSessionPersistence)
  useEffect(() => {
    if (!isFirebaseConfigured) return;
    let active = true;
    let unsubscribe: (() => void) | null = null;

    getAdminAuthReady()
      .then((adminAuth) => {
        if (!active) return;
        unsubscribe = onAuthStateChanged(adminAuth, async (nextAdmin) => {
          if (!active) return;
          if (!nextAdmin) {
            setAdminUser(null);
            setIsAdmin(false);
            setAdminReady(true);
            return;
          }

          const verified = await resolveIsAdminForUser(nextAdmin);
          if (!active) return;
          if (!verified) {
            await signOut(adminAuth).catch(() => undefined);
            setAdminUser(null);
            setIsAdmin(false);
          } else {
            setAdminUser(nextAdmin);
            setIsAdmin(true);
          }
          setAdminReady(true);
        });
      })
      .catch(() => {
        if (active) setAdminReady(true);
      });

    return () => {
      active = false;
      if (unsubscribe) unsubscribe();
    };
  }, []);

  const authReady = guestReady && adminReady;
  const effectiveUser = isAdmin && adminUser ? adminUser : guestUser;

  const openAdminDialog = useCallback(() => {
    setAuthError(null);
    setAuthNeedsVerification(false);
    setAdminDialogOpen(true);
  }, []);

  const closeAdminDialog = useCallback(() => {
    setAdminDialogOpen(false);
    setAuthError(null);
    setAuthNeedsVerification(false);
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
    setAuthNeedsVerification(false);
  }, []);

  const retryAnonymousSession = useCallback(async () => {
    if (!isFirebaseConfigured || anonInFlightRef.current) return;
    setRetryingSession(true);
    anonAttemptedRef.current = true;
    anonInFlightRef.current = true;
    try {
      const cred = await signInAnonymously(auth);
      setGuestUser(cred.user);
      setSessionError(null);
      setSessionShortError(null);
    } catch (err) {
      const code = getFirebaseErrorCode(err);
      console.warn(`Anonymous sign-in retry failed (${code || "unknown"}).`);
      const formatted = formatAnonymousAuthError(err);
      setSessionShortError(formatted.shortMessage);
      setSessionError(formatted.userMessage);
    } finally {
      anonInFlightRef.current = false;
      setRetryingSession(false);
    }
  }, []);

  if (!isFirebaseConfigured) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-6">
        <div className="max-w-lg w-full bg-card border border-border rounded-2xl p-8 shadow-xl space-y-5">
          <div className="flex items-center gap-3 text-primary">
            <AlertTriangle className="h-6 w-6 shrink-0" />
            <h1 className="text-xl font-bold text-foreground">
              Firebase Configuration Required
            </h1>
          </div>
          <p className="text-sm text-muted-foreground leading-relaxed">
            This deployment is missing required Firebase environment variables. Add them in your
            hosting provider&apos;s Environment Variables settings and redeploy.
          </p>
          <div className="p-4 rounded-lg bg-muted/50 border border-border space-y-2">
            <div className="text-xs font-semibold text-muted-foreground">
              Missing Variables
            </div>
            <ul className="space-y-1 font-mono text-xs text-foreground">
              {missingFirebaseEnvVars.map((key) => (
                <li key={key}>{key}</li>
              ))}
            </ul>
          </div>
          <p className="text-xs text-muted-foreground">
            Also configure{" "}
            <code className="font-mono text-foreground">VITE_FIREBASE_STORAGE_BUCKET</code>,{" "}
            <code className="font-mono text-foreground">VITE_FIREBASE_MESSAGING_SENDER_ID</code>,{" "}
            <code className="font-mono text-foreground">VITE_FIREBASE_FIRESTORE_DATABASE_ID</code>,
            and <code className="font-mono text-foreground">VITE_ADMIN_EMAIL</code> as needed.
          </p>
        </div>
      </div>
    );
  }

  // Verify credentials in an in-memory verifier app first, then sign in only the isolated
  // session-persisted admin app so the visitor's anonymous guest session is never disturbed.
  const signInAdminWithEmail = async (emailRaw: string, password: string) => {
    const email = emailRaw.trim().toLowerCase();
    if (!email || !password) {
      const msg = "Please enter both administrator email and password.";
      setAuthError(msg);
      throw new Error(msg);
    }

    setSigningIn(true);
    setAuthError(null);
    setAuthNeedsVerification(false);

    let verifierAuth: ReturnType<typeof getSecondaryVerifierAuth> | null = null;

    try {
      verifierAuth = getSecondaryVerifierAuth();
      const verifierCred = await signInWithEmailAndPassword(verifierAuth, email, password);

      const candidateEmail = (verifierCred.user.email || "").trim().toLowerCase();
      if (!AUTHORIZED_ADMIN_EMAIL || candidateEmail !== AUTHORIZED_ADMIN_EMAIL) {
        await signOut(verifierAuth).catch(() => undefined);
        throw new Error(ADMIN_ACCESS_DENIED_MESSAGE);
      }

      if (!verifierCred.user.emailVerified) {
        await signOut(verifierAuth).catch(() => undefined);
        setAuthNeedsVerification(true);
        throw new Error(
          "This administrator email is not verified yet. Click 'Send Verification Email' below, open the link in your inbox, then sign in again."
        );
      }

      const tokenResult = await getIdTokenResult(verifierCred.user, true);
      if (tokenResult.claims.admin !== true) {
        await signOut(verifierAuth).catch(() => undefined);
        throw new Error(
          "This account is missing the required administrator role claim (admin: true). Run scripts/set-admin-claim.mjs, then sign in again."
        );
      }

      await signOut(verifierAuth).catch(() => undefined);

      const adminAuth = await getAdminAuthReady();
      const adminCred = await signInWithEmailAndPassword(adminAuth, email, password);
      const isVerifiedAdmin = await resolveIsAdminForUser(adminCred.user, true);
      if (!isVerifiedAdmin) {
        await signOut(adminAuth).catch(() => undefined);
        throw new Error(ADMIN_ACCESS_DENIED_MESSAGE);
      }

      setAdminUser(adminCred.user);
      setIsAdmin(true);
      setAuthError(null);
      setAdminDialogOpen(false);
      await ensureAdminProfile(adminCred.user).catch(() => undefined);
    } catch (err) {
      if (verifierAuth) {
        await signOut(verifierAuth).catch(() => undefined);
      }
      const msg = formatAdminSignInError(err);
      setAuthError(msg);
      throw new Error(msg);
    } finally {
      setSigningIn(false);
    }
  };

  const sendAdminVerificationEmail = async (emailRaw: string, password: string) => {
    const email = emailRaw.trim().toLowerCase();
    if (!email || !password) {
      const msg = "Enter the administrator email and password first.";
      setAuthError(msg);
      throw new Error(msg);
    }

    setSendingVerificationEmail(true);
    let verifierAuth: ReturnType<typeof getSecondaryVerifierAuth> | null = null;

    try {
      verifierAuth = getSecondaryVerifierAuth();
      const verifierCred = await signInWithEmailAndPassword(verifierAuth, email, password);
      const candidateEmail = (verifierCred.user.email || "").trim().toLowerCase();
      if (!AUTHORIZED_ADMIN_EMAIL || candidateEmail !== AUTHORIZED_ADMIN_EMAIL) {
        await signOut(verifierAuth).catch(() => undefined);
        throw new Error(ADMIN_ACCESS_DENIED_MESSAGE);
      }
      if (verifierCred.user.emailVerified) {
        await signOut(verifierAuth).catch(() => undefined);
        setAuthNeedsVerification(false);
        setAuthError(null);
        return;
      }
      await sendEmailVerification(verifierCred.user);
      await signOut(verifierAuth).catch(() => undefined);
    } catch (err) {
      if (verifierAuth) {
        await signOut(verifierAuth).catch(() => undefined);
      }
      const msg = formatAdminSignInError(err);
      setAuthError(msg);
      throw new Error(msg);
    } finally {
      setSendingVerificationEmail(false);
    }
  };

  const endGuestSession = async () => {
    setAuthError(null);
    setSessionError(null);
    setSessionShortError(null);
    clearLegacyStoredDraft();
    anonAttemptedRef.current = true;
    await signOut(auth);
    try {
      const freshCred = await signInAnonymously(auth);
      setGuestUser(freshCred.user);
    } catch (err) {
      setGuestUser(null);
      const formatted = formatAnonymousAuthError(err);
      setSessionShortError(formatted.shortMessage);
      setSessionError(formatted.userMessage);
    }
  };

  // Signs out ONLY the isolated admin session; the anonymous guest session stays intact.
  const signOutUser = async () => {
    setIsAdmin(false);
    setAdminUser(null);
    setAuthError(null);
    const adminAuth = await getAdminAuthReady();
    await signOut(adminAuth);
  };

  return (
    <AuthContext.Provider
      value={{
        user: effectiveUser,
        guestUser,
        adminUser,
        authReady,
        isAdmin,
        signingIn,
        sendingVerificationEmail,
        authNeedsVerification,
        retryingSession,
        authError,
        sessionError,
        sessionShortError,
        adminDialogOpen,
        openAdminDialog,
        closeAdminDialog,
        clearAuthError,
        signInAdminWithEmail,
        sendAdminVerificationEmail,
        endGuestSession,
        signOutUser,
        retryAnonymousSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside FirebaseProvider");
  return ctx;
}
