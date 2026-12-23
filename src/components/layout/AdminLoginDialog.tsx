import { useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, Loader2, Mail, Shield, ShieldCheck } from "lucide-react";
import { AUTHORIZED_ADMIN_EMAIL } from "@/lib/firebase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface AdminLoginDialogProps {
  open: boolean;
  signingIn: boolean;
  sendingVerificationEmail: boolean;
  authNeedsVerification: boolean;
  authError: string | null;
  onClose: () => void;
  onClearError: () => void;
  onSignIn: (email: string, password: string) => Promise<void>;
  onSendVerification: (email: string, password: string) => Promise<void>;
}

export function AdminLoginDialog({
  open,
  signingIn,
  sendingVerificationEmail,
  authNeedsVerification,
  authError,
  onClose,
  onClearError,
  onSignIn,
  onSendVerification,
}: AdminLoginDialogProps) {
  const [adminEmail, setAdminEmail] = useState(AUTHORIZED_ADMIN_EMAIL);
  const [adminPassword, setAdminPassword] = useState("");
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [verificationSent, setVerificationSent] = useState(false);

  // Reset password and prefill configured admin email whenever dialog opens/closes
  useEffect(() => {
    if (open) {
      setAdminEmail(AUTHORIZED_ADMIN_EMAIL);
      setAdminPassword("");
      setShowAdminPassword(false);
      setVerificationSent(false);
    } else {
      setAdminPassword("");
      setShowAdminPassword(false);
      setVerificationSent(false);
    }
  }, [open]);

  const handleClose = () => {
    setAdminPassword("");
    setShowAdminPassword(false);
    setVerificationSent(false);
    onClose();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setVerificationSent(false);
    const submittedEmail = adminEmail;
    const submittedPassword = adminPassword;
    try {
      await onSignIn(submittedEmail, submittedPassword);
      setAdminPassword("");
      setShowAdminPassword(false);
    } catch {
      // Keep password in hidden input so "Send Verification Email" works immediately
      // and admins can fix typos; cleared on dialog close and successful sign-in.
      setShowAdminPassword(false);
    }
  };

  const handleSendVerification = async () => {
    setVerificationSent(false);
    try {
      await onSendVerification(adminEmail, adminPassword);
      setVerificationSent(true);
    } catch {
      // Inline error alert renders any actionable error.
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) handleClose();
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="h-10 w-10 rounded-xl bg-beige border border-border flex items-center justify-center text-primary mb-2">
            <Shield className="h-5 w-5" />
          </div>
          <DialogTitle className="text-xl">Administrator Login</DialogTitle>
          <DialogDescription>
            Sign in with the single authorized administrator email and password. Public visitors do not need an account to report incidents.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 pt-2 space-y-4">
          {verificationSent && (
            <div
              role="status"
              className="p-3.5 rounded-lg border border-olive/35 bg-olive/10 text-foreground text-xs leading-relaxed"
            >
              Verification email sent. Check your inbox (and spam folder), open the link, then sign in again.
            </div>
          )}

          {authError && !verificationSent && (
            <div
              role="alert"
              className="p-3.5 rounded-lg border border-destructive/30 bg-destructive/8 text-destructive text-xs leading-relaxed space-y-2.5"
            >
              <p>{authError}</p>
              {authNeedsVerification && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={sendingVerificationEmail || signingIn}
                  onClick={() => void handleSendVerification()}
                  className="w-full min-h-[40px] sm:min-h-[34px] border-destructive/35 bg-card text-foreground hover:bg-muted"
                >
                  {sendingVerificationEmail ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Mail className="h-3.5 w-3.5 text-primary" />
                  )}
                  {sendingVerificationEmail
                    ? "Sending verification email..."
                    : "Send Verification Email"}
                </Button>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="admin-email" className="text-xs font-medium text-foreground">
              Administrator Email
            </Label>
            <Input
              id="admin-email"
              type="email"
              autoComplete="username"
              required
              value={adminEmail}
              onChange={(e) => {
                setAdminEmail(e.target.value);
                if (verificationSent) setVerificationSent(false);
                if (authError) onClearError();
              }}
              placeholder="admin@campus.edu"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="admin-password" className="text-xs font-medium text-foreground">
              Password
            </Label>
            <div className="relative">
              <Input
                id="admin-password"
                type={showAdminPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={adminPassword}
                onChange={(e) => {
                  setAdminPassword(e.target.value);
                  if (verificationSent) setVerificationSent(false);
                  if (authError) onClearError();
                }}
                placeholder="Enter administrator password"
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowAdminPassword((v) => !v)}
                aria-label={showAdminPassword ? "Hide password" : "Show password"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                {showAdminPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <Button type="submit" size="lg" disabled={signingIn} className="w-full">
            {signingIn ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ShieldCheck className="h-4 w-4" />
            )}
            {signingIn ? "Verifying administrator..." : "Sign In to Administrator Panel"}
          </Button>

          <div className="flex items-center justify-between pt-2 border-t border-border">
            <span className="text-[11px] text-muted-foreground">
              Verified email &amp; password required
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleClose}
              className="text-xs"
            >
              Cancel
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
