import React, { createContext, useContext, useEffect, useState } from "react";
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { AlertTriangle } from "lucide-react";
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  auth,
  db,
  googleProvider,
  isFirebaseConfigured,
  missingFirebaseEnvVars,
} from "@/lib/firebase";
import { ensureUserProfile } from "@/lib/firestoreStore";

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  isAdmin: boolean;
  signingIn: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!isFirebaseConfigured);
  const [isAdmin, setIsAdmin] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (!isFirebaseConfigured) return;

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthError(null);

      if (!nextUser) {
        setIsAdmin(false);
        setAuthReady(true);
        return;
      }

      try {
        let adminFlag =
          nextUser.emailVerified &&
          Boolean(BOOTSTRAPPED_ADMIN_EMAIL) &&
          (nextUser.email || "").toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;

        if (!adminFlag && nextUser.emailVerified) {
          const adminSnap = await getDoc(doc(db, "admins", nextUser.uid)).catch(() => null);
          if (adminSnap?.exists()) {
            adminFlag = true;
          }
        }

        setIsAdmin(adminFlag);
        if (nextUser.emailVerified) {
          await ensureUserProfile(nextUser).catch((err) => {
            console.warn("Profile sync warning:", err);
          });
        }
      } catch (err) {
        console.warn("Admin check warning:", err);
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsubscribe();
  }, []);

  if (!isFirebaseConfigured) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-6">
        <div className="max-w-lg w-full bg-card border border-border rounded-2xl p-8 shadow-xl space-y-5">
          <div className="flex items-center gap-3 text-amber-500">
            <AlertTriangle className="h-7 w-7 shrink-0" />
            <h1 className="text-xl font-bold font-sora text-foreground">
              Firebase Configuration Required
            </h1>
          </div>
          <p className="text-sm text-muted-foreground leading-relaxed">
            This deployment is missing required Firebase environment variables. Add them in your
            hosting provider&apos;s Environment Variables settings (for example, Vercel &rarr;
            Project Settings &rarr; Environment Variables) and redeploy.
          </p>
          <div className="p-4 rounded-lg bg-muted/50 border border-border space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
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

  const signInWithGoogle = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Google Sign-In failed.";
      setAuthError(msg);
      throw err;
    } finally {
      setSigningIn(false);
    }
  };

  const signOutUser = async () => {
    await signOut(auth);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        isAdmin,
        signingIn,
        authError,
        signInWithGoogle,
        signOutUser,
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
