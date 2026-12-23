import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { getApps, initializeApp } from "firebase/app";
import {
  User,
  getIdTokenResult,
  inMemoryPersistence,
  initializeAuth,
  onAuthStateChanged,
  sendEmailVerification,
  signInAnonymously,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import { AlertTriangle } from "lucide-react";
import {
  AUTHORIZED_ADMIN_EMAIL,
  auth,
  firebaseConfig,
  isFirebaseConfigured,
  missingFirebaseEnvVars,
} from "@/lib/firebase";
import { ensureUserProfile } from "@/lib/firestoreStore";
import {
  formatAdminSignInError,
  formatAnonymousAuthError,
  getFirebaseErrorCode,
} from "@/lib/authErrors";

const ADMIN_VERIFIER_APP_NAME = "admin-auth-verifier";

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

// Strict 3-factor admin verification matching firestore.rules isAdmin():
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
  if (email !== AUTHORIZED_ADMIN_EMAIL) {
    return false;
  }
  try {
    const tokenResult = await getIdTokenResult(targetUser, forceRefresh);
    return tokenResult.claims.admin === true;
  } catch (err) {
    console.warn("Could not read ID token claims:", err);
    return false;
  }
}

interface AuthContextValue {
  user: User | null;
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
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!isFirebaseConfigured);
  const [isAdmin, setIsAdmin] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [sendingVerificationEmail, setSendingVerificationEmail] = useState(false);
  const [authNeedsVerification, setAuthNeedsVerification] = useState(false);
  const [retryingSession, setRetryingSession] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [sessionShortError, setSessionShortError] = useState<string | null>(null);
  const [adminDialogOpen, setAdminDialogOpen] = useState(false);

  const checkingAdminRoleRef = useRef(false);
  const anonAttemptedRef = useRef(false);
  const lastVerifiedUidRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isFirebaseConfigured) return;

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (checkingAdminRoleRef.current) {
        return;
      }

      if (!nextUser) {
        lastVerifiedUidRef.current = null;
        setUser(null);
        setIsAdmin(false);

        // Automatically establish a silent anonymous session for public visitors.
        if (!anonAttemptedRef.current) {
          anonAttemptedRef.current = true;
          try {
            await signInAnonymously(auth);
            setSessionError(null);
            setSessionShortError(null);
            return;
          } catch (err) {
            const code = getFirebaseErrorCode(err);
            console.warn(
              `Anonymous sign-in failed (${code || "unknown"}). Verify Anonymous Auth and account-creation restrictions in Firebase Console.`,
              err
            );
            const formatted = formatAnonymousAuthError(err);
            setSessionShortError(formatted.shortMessage);
            setSessionError(formatted.userMessage);
          }
        }

        setAuthReady(true);
        return;
      }

      anonAttemptedRef.current = false;
      setSessionError(null);
      setSessionShortError(null);
      setUser(nextUser);

      if (lastVerifiedUidRef.current !== nextUser.uid) {
        setIsAdmin(false);
      }

      try {
        const adminFlag = await resolveIsAdminForUser(nextUser);
        lastVerifiedUidRef.current = nextUser.uid;
        setIsAdmin(adminFlag);
        if (!nextUser.isAnonymous && nextUser.emailVerified && adminFlag) {
          await ensureUserProfile(nextUser).catch((err) => {
            console.warn("Profile sync warning:", err);
          });
        }
      } catch (err) {
        console.warn("Admin check warning:", err);
        setIsAdmin(false);
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsubscribe();
  }, []);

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
    if (!isFirebaseConfigured) return;
    setRetryingSession(true);
    anonAttemptedRef.current = true;
    try {
      const cred = await signInAnonymously(auth);
      setUser(cred.user);
      setSessionError(null);
      setSessionShortError(null);
    } catch (err) {
      const code = getFirebaseErrorCode(err);
      console.warn(
        `Anonymous sign-in retry failed (${code || "unknown"}).`,
        err
      );
      const formatted = formatAnonymousAuthError(err);
      setSessionShortError(formatted.shortMessage);
      setSessionError(formatted.userMessage);
    } finally {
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
            hosting provider&apos;s Environment Variables settings (for example, Vercel &rarr;
            Project Settings &rarr; Environment Variables) and redeploy.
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

  // Verify Email/Password credentials in a secondary in-memory Firebase Auth instance first
  // so that unauthorized or failed attempts never replace the visitor's active anonymous UID.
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
      if (candidateEmail !== AUTHORIZED_ADMIN_EMAIL) {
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
          "This account is missing the required administrator role claim."
        );
      }

      await signOut(verifierAuth).catch(() => undefined);

      // Promote primary session only after all 3 server-backed checks succeed.
      checkingAdminRoleRef.current = true;
      const primaryCred = await signInWithEmailAndPassword(auth, email, password);
      const isVerifiedAdmin = await resolveIsAdminForUser(primaryCred.user, true);
      if (!isVerifiedAdmin) {
        await signOut(auth);
        throw new Error(ADMIN_ACCESS_DENIED_MESSAGE);
      }

      lastVerifiedUidRef.current = primaryCred.user.uid;
      setUser(primaryCred.user);
      setIsAdmin(true);
      setAuthError(null);
      setSessionError(null);
      setAdminDialogOpen(false);
      await ensureUserProfile(primaryCred.user).catch((err) => {
        console.warn("Profile sync warning:", err);
      });
      setAuthReady(true);
    } catch (err) {
      if (verifierAuth) {
        await signOut(verifierAuth).catch(() => undefined);
      }
      const msg = formatAdminSignInError(err);
      setAuthError(msg);
      throw new Error(msg);
    } finally {
      checkingAdminRoleRef.current = false;
      setSigningIn(false);
    }
  };

  // Sends a Firebase email verification link using the secondary in-memory verifier
  // so manually added admin accounts can verify their email without touching the visitor session.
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
      if (candidateEmail !== AUTHORIZED_ADMIN_EMAIL) {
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

  // Clears the current guest session and initializes a fresh anonymous UID (for shared devices).
  const endGuestSession = async () => {
    setAuthError(null);
    setSessionError(null);
    lastVerifiedUidRef.current = null;
    setIsAdmin(false);
    anonAttemptedRef.current = true;
    await signOut(auth);
    try {
      const freshCred = await signInAnonymously(auth);
      setUser(freshCred.user);
      setSessionError(null);
      setSessionShortError(null);
    } catch (err) {
      setUser(null);
      const formatted = formatAnonymousAuthError(err);
      setSessionShortError(formatted.shortMessage);
      setSessionError(formatted.userMessage);
    }
  };

  const signOutUser = async () => {
    anonAttemptedRef.current = false;
    lastVerifiedUidRef.current = null;
    setIsAdmin(false);
    setAuthError(null);
    await signOut(auth);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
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
