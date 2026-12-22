import React, { createContext, useContext, useEffect, useState } from "react";
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  auth,
  db,
  googleProvider,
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
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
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
