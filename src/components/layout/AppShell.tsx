import { useEffect, useRef, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import {
  ArrowRight,
  Bell,
  ChevronDown,
  FilePlus2,
  Languages,
  LogOut,
  Menu,
  Moon,
  Sun,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useAuth } from "@/features/auth/FirebaseProvider";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { fetchDashboardAnalyticsFromFirestore } from "@/lib/firebase/analyticsRepository";
import { subscribeToIncidents } from "@/lib/firebase/incidentRepository";
import { EmergencyBar } from "@/components/shared/EmergencyBar";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { StatusBadge } from "@/components/shared/DashboardPrimitives";
import { AdminLoginDialog } from "@/components/layout/AdminLoginDialog";
import { SessionStatusBanner } from "@/components/layout/SessionStatusBanner";
import { ADMIN_EXTRA_NAV, OPERATIONS_NAV } from "@/components/layout/navConfig";
import { Sidebar } from "@/components/layout/Sidebar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  formatLabel,
  formatShortDate,
  formatUserFriendlyError,
  severityBadgeClass,
} from "@/lib/utils/cn";

function getInitials(name?: string | null, email?: string | null): string {
  const source = (name || email || "SA").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

export function AppShell() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [endingGuest, setEndingGuest] = useState(false);
  const [confirmEndGuestOpen, setConfirmEndGuestOpen] = useState(false);
  const { resolvedTheme, setTheme } = useTheme();
  const { t, toggleLang } = useLanguage();
  const queryClient = useQueryClient();
  const {
    user,
    guestUser,
    authReady,
    isAdmin,
    signingIn,
    sendingVerificationEmail,
    authNeedsVerification,
    retryingSession,
    authError,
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
  } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [alertSoundEnabled, setAlertSoundEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("campus_safety_alert_sound") === "on";
    } catch {
      return false;
    }
  });
  const alertSoundRef = useRef(alertSoundEnabled);
  alertSoundRef.current = alertSoundEnabled;
  const seenHighIdsRef = useRef<Set<string> | null>(null);
  const [liveHighCount, setLiveHighCount] = useState<number | null>(null);

  const toggleAlertSound = () => {
    setAlertSoundEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("campus_safety_alert_sound", next ? "on" : "off");
      } catch {
        // Ignore storage restrictions
      }
      toast.success(
        next ? "High/critical alert sound enabled." : "High/critical alert sound muted."
      );
      return next;
    });
  };

  useEffect(() => {
    if (!authReady || !isAdmin || !user?.uid) {
      seenHighIdsRef.current = null;
      setLiveHighCount(null);
      return;
    }

    const playAlertTone = () => {
      if (!alertSoundRef.current) return;
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(660, ctx.currentTime);
        osc.frequency.setValueAtTime(880, ctx.currentTime + 0.14);
        gain.gain.setValueAtTime(0.08, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.45);
      } catch {
        // Browser may block autoplay audio before interaction
      }
    };

    const unsubscribe = subscribeToIncidents({
      uid: user.uid,
      isAdmin: true,
      statusFilter: "all",
      limitCount: 50,
      onData: (rows) => {
        const openHigh = rows.filter(
          (inc) =>
            (inc.status === "unresolved" || inc.status === "in_progress") &&
            (inc.severity === "critical" || inc.severity === "high")
        );
        setLiveHighCount(openHigh.length);

        const currentIds = new Set(openHigh.map((i) => i.id));
        if (seenHighIdsRef.current === null) {
          seenHighIdsRef.current = currentIds;
          return;
        }

        const newlyArrived = openHigh.filter((inc) => !seenHighIdsRef.current!.has(inc.id));
        seenHighIdsRef.current = currentIds;
        if (newlyArrived.length > 0) {
          playAlertTone();
          const top = newlyArrived[0];
          toast.error(
            `New ${top.severity.toUpperCase()} incident: ${formatLabel(top.incident_type)} at ${top.location}`,
            {
              duration: 10000,
              action: {
                label: "Review",
                onClick: () => navigate("/admin"),
              },
            }
          );
          queryClient.invalidateQueries({ queryKey: ["dashboard-analytics"] });
          queryClient.invalidateQueries({ queryKey: ["review-queue"] });
        }
      },
    });

    return () => unsubscribe();
  }, [authReady, isAdmin, user?.uid, navigate, queryClient]);

  const { data: analyticsData } = useQuery({
    queryKey: ["dashboard-analytics", user?.uid, isAdmin],
    enabled: Boolean(authReady && user?.uid),
    queryFn: () =>
      fetchDashboardAnalyticsFromFirestore({
        uid: user!.uid,
        isAdmin,
      }),
    staleTime: 30000,
  });

  const activeAlerts = (analyticsData?.recent_incidents || []).filter(
    (inc) => inc.status === "unresolved" || inc.status === "in_progress"
  );
  const priorityAlertCount =
    isAdmin && liveHighCount !== null
      ? liveHighCount
      : activeAlerts.filter((inc) => inc.severity === "critical" || inc.severity === "high")
          .length;

  const currentNavLabel = location.pathname.startsWith("/admin")
    ? t.nav.admin
    : (() => {
        const match = [...OPERATIONS_NAV, ...ADMIN_EXTRA_NAV].find((item) =>
          item.end ? location.pathname === item.to : location.pathname.startsWith(item.to)
        );
        return match ? t.nav[match.labelKey] || match.label : t.nav.home;
      })();

  const toggleTheme = () => {
    setTheme(resolvedTheme === "dark" ? "light" : "dark");
  };

  const handleAdminClick = () => {
    setMobileOpen(false);
    if (isAdmin) {
      navigate("/admin");
    } else {
      openAdminDialog();
    }
  };

  const handleAdminSignIn = async (email: string, password: string) => {
    await signInAdminWithEmail(email, password);
    queryClient.clear();
    navigate("/admin", { replace: true });
    toast.success("Administrator access verified.");
  };

  const handleSendAdminVerification = async (email: string, password: string) => {
    await sendAdminVerificationEmail(email, password);
    toast.success(
      "Verification email sent. Check your inbox (and spam folder), open the link, then sign in again."
    );
  };

  const handleEndGuestSession = async () => {
    setEndingGuest(true);
    try {
      await endGuestSession();
      queryClient.clear();
      setConfirmEndGuestOpen(false);
      setMobileOpen(false);
      toast.success("Guest session cleared. A fresh session has started.");
      navigate("/", { replace: true });
    } catch (err) {
      toast.error(formatUserFriendlyError(err, "Could not end guest session."));
    } finally {
      setEndingGuest(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutUser();
      queryClient.clear();
      toast.success("Signed out of administrator mode.");
      navigate("/", { replace: true });
    } catch (err) {
      toast.error(formatUserFriendlyError(err, "Failed to sign out."));
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-6">
        <div className="flex flex-col items-center gap-3 text-muted-foreground">
          <div className="h-7 w-7 rounded-full border-2 border-primary border-t-transparent animate-spin" />
          <p className="text-sm font-medium">Opening Campus Safety AI...</p>
        </div>
      </div>
    );
  }

  const initials = getInitials(user?.displayName, user?.email);

  return (
    <div className="min-h-screen flex bg-background text-foreground">
      <Sidebar
        collapsed={sidebarCollapsed}
        mobileOpen={mobileOpen}
        isAdmin={isAdmin}
        isAnonymousGuest={Boolean(guestUser?.isAnonymous)}
        isAdminPathActive={location.pathname.startsWith("/admin")}
        displayName={user?.displayName}
        email={user?.email}
        endingGuest={endingGuest}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        onCloseMobile={() => setMobileOpen(false)}
        onAdminClick={handleAdminClick}
        onSignOut={() => void handleSignOut()}
        onRequestEndGuest={() => setConfirmEndGuestOpen(true)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 border-b border-border bg-card/90 backdrop-blur-sm sticky top-0 z-30 flex items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden shrink-0"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </Button>
            <div className="flex items-center gap-2 min-w-0">
              <span className="hidden sm:inline text-sm text-muted-foreground whitespace-nowrap">
                {t.appName}
              </span>
              <span className="hidden sm:inline text-muted-foreground/50">/</span>
              <h1 className="text-sm sm:text-base font-semibold text-foreground truncate whitespace-nowrap">
                {currentNavLabel}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={toggleLang}
              aria-label="Toggle language between English and Hindi"
              className="min-h-[36px] gap-1.5 text-xs font-medium px-2.5"
            >
              <Languages className="h-3.5 w-3.5 shrink-0" />
              <span>{t.langToggleLabel}</span>
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="relative"
                  aria-label="Active incident notifications"
                >
                  <Bell className="h-4 w-4" />
                  {priorityAlertCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {priorityAlertCount > 9 ? "9+" : priorityAlertCount}
                    </span>
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80 max-w-[90vw] p-0 overflow-hidden">
                <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    {isAdmin ? "Active Incidents" : "My Open Reports"}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {activeAlerts.length} open
                    </span>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={toggleAlertSound}
                        aria-label={alertSoundEnabled ? "Mute alert sound" : "Enable alert sound"}
                        className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                      >
                        {alertSoundEnabled ? (
                          <Volume2 className="h-3.5 w-3.5 text-primary" />
                        ) : (
                          <VolumeX className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-border">
                  {activeAlerts.slice(0, 5).map((inc) => (
                    <Link
                      key={inc.id}
                      to={isAdmin ? "/admin" : "/history"}
                      className="block px-4 py-3 hover:bg-muted/60 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-xs font-semibold text-foreground truncate">
                          {formatLabel(inc.incident_type)}
                        </span>
                        <StatusBadge
                          label={formatLabel(inc.severity)}
                          className={severityBadgeClass(inc.severity)}
                        />
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {inc.location} · {formatShortDate(inc.created_at)}
                      </div>
                    </Link>
                  ))}
                  {activeAlerts.length === 0 && (
                    <div className="px-4 py-6 text-center text-xs text-muted-foreground">
                      {isAdmin ? "No open incidents right now." : "You have no open reports."}
                    </div>
                  )}
                </div>
                <div className="p-2 border-t border-border bg-muted/30">
                  <Link
                    to={isAdmin ? "/admin" : "/history"}
                    className="flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium text-primary hover:underline"
                  >
                    {isAdmin ? "Open Administrator Panel" : "View My Complaints"}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </DropdownMenuContent>
            </DropdownMenu>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={toggleTheme}
                  aria-label="Toggle theme"
                >
                  {resolvedTheme === "dark" ? (
                    <Sun className="h-4 w-4 text-primary" />
                  ) : (
                    <Moon className="h-4 w-4 text-foreground" />
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                Switch to {resolvedTheme === "dark" ? "light" : "dark"} mode
              </TooltipContent>
            </Tooltip>

            {isAdmin ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="outline" size="sm" className="gap-2 pl-2 pr-2.5">
                    <span className="h-6 w-6 rounded-md bg-beige text-beige-foreground text-[11px] font-bold flex items-center justify-center shrink-0">
                      {initials}
                    </span>
                    <span className="hidden sm:inline max-w-[130px] truncate text-xs font-medium">
                      {user?.displayName || user?.email?.split("@")[0] || "Admin"}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <div className="px-3 py-2 text-xs">
                    <div className="font-semibold text-foreground truncate">
                      {user?.displayName || "Safety Administrator"}
                    </div>
                    <div className="text-muted-foreground truncate">{user?.email}</div>
                    <div className="text-[11px] text-primary font-medium mt-1">
                      Safety Administrator
                    </div>
                  </div>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => void handleSignOut()}>
                    <LogOut className="h-3.5 w-3.5" />
                    Sign Out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              location.pathname !== "/report" && (
                <Button asChild size="sm" className="hidden sm:inline-flex">
                  <Link to="/report">
                    <FilePlus2 className="h-3.5 w-3.5" />
                    {t.nav.report}
                  </Link>
                </Button>
              )
            )}
          </div>
        </header>

        <EmergencyBar />

        {!guestUser?.uid &&
          !isAdmin &&
          sessionShortError &&
          location.pathname !== "/" &&
          location.pathname !== "/track" &&
          location.pathname !== "/report" &&
          location.pathname !== "/history" && (
            <SessionStatusBanner
              message={sessionShortError}
              retrying={retryingSession}
              onRetry={() => void retryAnonymousSession()}
            />
          )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto animate-fade-in">
          <Outlet />
        </main>
      </div>

      <AdminLoginDialog
        open={adminDialogOpen}
        signingIn={signingIn}
        sendingVerificationEmail={sendingVerificationEmail}
        authNeedsVerification={authNeedsVerification}
        authError={authError}
        onClose={closeAdminDialog}
        onClearError={clearAuthError}
        onSignIn={handleAdminSignIn}
        onSendVerification={handleSendAdminVerification}
      />

      <ConfirmDialog
        open={confirmEndGuestOpen}
        onOpenChange={setConfirmEndGuestOpen}
        title="End this guest session?"
        description="This clears your current browser session and starts a fresh guest ID. You will no longer see reports submitted under this session in Incident History on this device. Use this on shared computers."
        confirmLabel="End Guest Session"
        destructive
        busy={endingGuest}
        onConfirm={() => void handleEndGuestSession()}
      />
    </div>
  );
}
