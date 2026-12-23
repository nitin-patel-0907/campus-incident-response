import {
  formatAdminSignInError,
  formatAnonymousAuthError,
  getFirebaseErrorCode,
} from "@/features/auth/authErrors";

describe("Authentication Error Handling", () => {
  it("extracts Firebase error codes safely", () => {
    expect(getFirebaseErrorCode({ code: "auth/admin-restricted-operation" })).toBe(
      "auth/admin-restricted-operation"
    );
    expect(getFirebaseErrorCode(new Error("plain error"))).toBe("");
    expect(getFirebaseErrorCode(null)).toBe("");
  });

  it("handles auth/admin-restricted-operation separately from auth/operation-not-allowed", () => {
    const restricted = formatAnonymousAuthError({ code: "auth/admin-restricted-operation" });
    const disabled = formatAnonymousAuthError({ code: "auth/operation-not-allowed" });

    expect(restricted.category).toBe("restricted");
    expect(disabled.category).toBe("disabled");
    expect(restricted.shortMessage).not.toBe(disabled.shortMessage);
    expect(restricted.userMessage).not.toBe(disabled.userMessage);
  });

  it("handles auth/unauthorized-domain without exposing raw Firebase codes to guests", () => {
    const unauth = formatAnonymousAuthError({ code: "auth/unauthorized-domain" });
    expect(unauth.category).toBe("unauthorized_domain");
    expect(unauth.shortMessage).not.toContain("auth/");
    expect(unauth.userMessage).not.toContain("auth/");
    expect(unauth.shortMessage).not.toContain("Firebase");

    expect(formatAdminSignInError({ code: "auth/unauthorized-domain" })).toContain(
      "Authorized domains"
    );
  });

  it("never exposes raw Firebase error codes to ordinary visitors", () => {
    const samples = [
      { code: "auth/admin-restricted-operation" },
      { code: "auth/operation-not-allowed" },
      { code: "auth/unauthorized-domain" },
      { code: "auth/network-request-failed" },
      { code: "auth/internal-error" },
    ];

    for (const err of samples) {
      const formatted = formatAnonymousAuthError(err);
      expect(formatted.shortMessage).not.toContain("auth/");
      expect(formatted.userMessage).not.toContain("auth/");
      expect(formatted.shortMessage).not.toContain("Firebase");
    }
  });

  it("formats network and unknown guest auth errors cleanly", () => {
    expect(formatAnonymousAuthError({ code: "auth/network-request-failed" }).category).toBe(
      "network"
    );
    expect(formatAnonymousAuthError(new Error("unexpected")).category).toBe("unknown");
  });

  it("returns simplified administrator sign-in error messages", () => {
    expect(formatAdminSignInError({ code: "auth/invalid-credential" })).toBe(
      "Incorrect email or password."
    );
    expect(formatAdminSignInError({ code: "auth/operation-not-allowed" })).toContain(
      "Email/Password"
    );
    expect(formatAdminSignInError({ code: "auth/admin-restricted-operation" })).toContain(
      "restricted"
    );
    expect(formatAdminSignInError({ code: "auth/too-many-requests" })).toContain(
      "Too many attempts"
    );
    expect(formatAdminSignInError(new Error("Custom verification error"))).toBe(
      "Custom verification error"
    );
    expect(formatAdminSignInError(new Error("Firebase: Error (auth/weird)."))).toBe(
      "Unable to sign in right now. Please try again."
    );
  });
});
