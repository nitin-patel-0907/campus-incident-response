export type AnonymousAuthErrorCategory =
  | "restricted"
  | "disabled"
  | "unauthorized_domain"
  | "network"
  | "unknown";

export interface FormattedAnonymousAuthError {
  category: AnonymousAuthErrorCategory;
  shortMessage: string;
  userMessage: string;
}

export function getFirebaseErrorCode(err: unknown): string {
  if (!err || typeof err !== "object") return "";
  return "code" in err ? String((err as { code?: unknown }).code) : "";
}

/**
 * Translates Firebase anonymous sign-in errors into plain-language messages
 * without exposing raw Firebase error codes to ordinary campus visitors.
 */
export function formatAnonymousAuthError(err: unknown): FormattedAnonymousAuthError {
  const code = getFirebaseErrorCode(err);

  if (code === "auth/admin-restricted-operation") {
    return {
      category: "restricted",
      shortMessage: "Guest reporting session is temporarily unavailable.",
      userMessage:
        "Guest sessions are currently restricted by campus safety authentication settings. Please retry shortly or contact your campus safety administrator if the issue continues.",
    };
  }

  if (code === "auth/operation-not-allowed") {
    return {
      category: "disabled",
      shortMessage: "Guest reporting is currently turned off.",
      userMessage:
        "Anonymous guest reporting is temporarily disabled. Please try again later or reach out directly to campus safety for urgent concerns.",
    };
  }

  if (code === "auth/unauthorized-domain") {
    return {
      category: "unauthorized_domain",
      shortMessage: "Guest reporting is not enabled on this address yet.",
      userMessage:
        "This site address is not yet authorized for guest reporting sessions. Please contact your campus safety administrator or use the emergency numbers above.",
    };
  }

  if (code === "auth/network-request-failed") {
    return {
      category: "network",
      shortMessage: "Unable to connect to the reporting service.",
      userMessage:
        "Please check your internet connection and retry starting your guest reporting session.",
    };
  }

  return {
    category: "unknown",
    shortMessage: "Could not start your guest reporting session.",
    userMessage:
      "Something interrupted session setup. Please retry in a moment before submitting a report.",
  };
}

/**
 * Returns concise, actionable messages for the administrator login dialog.
 */
export function formatAdminSignInError(err: unknown): string {
  const code = getFirebaseErrorCode(err);

  if (
    code === "auth/invalid-credential" ||
    code === "auth/wrong-password" ||
    code === "auth/user-not-found" ||
    code === "auth/invalid-email"
  ) {
    return "Incorrect email or password.";
  }

  if (code === "auth/operation-not-allowed") {
    return "Administrator sign-in is disabled. Enable Email/Password in Firebase Authentication.";
  }

  if (code === "auth/admin-restricted-operation") {
    return "Administrator sign-in is restricted by project settings. Check Firebase Authentication settings.";
  }

  if (code === "auth/unauthorized-domain") {
    return "This domain is not authorized in Firebase Authentication. Add it under Settings → Authorized domains.";
  }

  if (code === "auth/too-many-requests") {
    return "Too many attempts. Wait a few minutes and try again.";
  }

  if (code === "auth/network-request-failed") {
    return "Connection failed. Check your internet and try again.";
  }

  if (err instanceof Error && err.message.trim().length > 0 && !err.message.includes("Firebase:")) {
    return err.message;
  }

  return "Unable to sign in right now. Please try again.";
}
