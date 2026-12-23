import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import {
  Shield,
  ShieldCheck,
  LayoutDashboard,
  FilePlus2,
  History,
  UserCheck,
  LineChart,
  Sun,
  Moon,
  Menu,
  X,
  LogOut,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
  Bell,
  ArrowRight,
  Lock,
  AlertCircle,
  Eye,
  EyeOff,
  Loader2,
  UserX,
  RefreshCw,
  Volume2,
  VolumeX,
  Mail,
} from "lucide-react";
import { useAuth } from "@/components/FirebaseProvider";
import {
  fetchDashboardAnalyticsFromFirestore,
  subscribeToAllIncidents,
} from "@/lib/firestoreStore";
import { EmergencyBar } from "@/components/EmergencyBar";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  cn,
  formatLabel,
  formatShortDate,
  formatUserFriendlyError,
  severityBadgeClass,
} from "@/lib/utils";
import { StatusBadge } from "@/components/DashboardPrimitives";

const OPERATIONS_NAV = [
  { to: "/", label: "Command Center", icon: LayoutDashboard, end: true },
  { to: "/report", label: "Report Incident", icon: FilePlus2, end: false },
  { to: "/history", label: "Incident History", icon: History, end: false },
];

const ADMIN_EXTRA_NAV = [
  { to: "/review", label: "Human Review", icon: UserCheck, end: false },
  { to: "/insights", label: "Insights & Analytics", icon: LineChart, end: false },
];

function getInitials(name?: string | null, email?: string | null): string {
  const source = (name || email || "SA").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

export function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [endingGuest, setEndingGuest] = useState(false);
  const [confirmEndGuestOpen, setConfirmEndGuestOpen] = useState(false);
  const { resolvedTheme, setTheme } = useTheme();
  const queryClient = useQueryClient();
  const {
    user,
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
      toast.success(next ? "High/critical alert sound enabled." : "High/critical alert sound muted.");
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
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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

    const unsubscribe = subscribeToAllIncidents(
      "all",
      (rows) => {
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
      () => {
        // Leave badge unchanged on transient subscription failure
      }
    );

    return () => {
      unsubscribe();
    };
  }, [authReady, isAdmin, user?.uid, navigate, queryClient]);

  // Strictly scoped to current user's UID when not admin; never exposes campus-wide data to guests.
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
      : activeAlerts.filter((inc) => inc.severity === "critical" || inc.severity === "high").length;

  const currentNav = location.pathname.startsWith("/admin")
    ? { label: "Admin Panel" }
    : [...OPERATIONS_NAV, ...ADMIN_EXTRA_NAV].find((item) =>
        item.end ? location.pathname === item.to : location.pathname.startsWith(item.to)
      );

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

  const handleCloseAdminDialog = () => {
    setAdminPassword("");
    setShowAdminPassword(false);
    closeAdminDialog();
  };

  const handleAdminSignIn = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await signInAdminWithEmail(adminEmail, adminPassword);
      setAdminPassword("");
      setShowAdminPassword(false);
      navigate("/admin", { replace: true });
      toast.success("Administrator access verified.");
    } catch {
      // Inline error alert inside dialog displays the exact verification diagnostic.
    }
  };

  const handleSendAdminVerification = async () => {
    try {
      await sendAdminVerificationEmail(adminEmail, adminPassword);
      toast.success(
        "Verification email sent. Check your inbox (and spam folder), open the link, then sign in again."
      );
    } catch {
      // Inline error alert displays any error cleanly.
    }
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

  const renderDesktopNavItem = (item: {
    to: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    end: boolean;
  }) => {
    const Icon = item.icon;
    const link = (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.end}
        className={({ isActive }) =>
          cn(
            "flex items-center gap-3 rounded-lg text-sm font-medium transition-colors duration-150 whitespace-nowrap",
            sidebarCollapsed ? "justify-center h-10 w-10 mx-auto px-0" : "px-3 py-2.5",
            isActive
              ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-sm"
              : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          )
        }
      >
        <Icon className="h-4 w-4 shrink-0" />
        {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
      </NavLink>
    );

    if (sidebarCollapsed) {
      return (
        <Tooltip key={item.to}>
          <TooltipTrigger asChild>{link}</TooltipTrigger>
          <TooltipContent side="right">{item.label}</TooltipContent>
        </Tooltip>
      );
    }

    return link;
  };

  const isAdminPathActive = location.pathname.startsWith("/admin");

  const adminPanelButton = (
    <button
      type="button"
      onClick={handleAdminClick}
      aria-label={isAdmin ? "Admin Panel" : "Admin Panel (Administrator sign-in required)"}
      className={cn(
        "w-full flex items-center gap-3 rounded-lg text-sm font-medium transition-colors duration-150 whitespace-nowrap",
        sidebarCollapsed ? "justify-center h-10 w-10 mx-auto px-0" : "px-3 py-2.5",
        isAdminPathActive
          ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-sm"
          : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
      )}
    >
      <Shield className="h-4 w-4 shrink-0" />
      {!sidebarCollapsed && (
        <>
          <span className="truncate flex-1 text-left">Admin Panel</span>
          {!isAdmin && (
            <Lock
              className={cn(
                "h-3.5 w-3.5 shrink-0",
                isAdminPathActive ? "text-sidebar-primary-foreground/85" : "text-sidebar-muted"
              )}
              aria-hidden="true"
            />
          )}
        </>
      )}
    </button>
  );

  return (
    <div className="min-h-screen flex bg-background text-foreground">
      {/* Desktop Deep Charcoal Sidebar */}
      <aside
        className={cn(
          "hidden lg:flex lg:flex-col bg-sidebar text-sidebar-foreground border-r border-sidebar-border shrink-0 transition-[width] duration-200 ease-out sticky top-0 h-screen",
          sidebarCollapsed ? "lg:w-[72px]" : "lg:w-64"
        )}
      >
        <div
          className={cn(
            "h-16 flex items-center border-b border-sidebar-border",
            sidebarCollapsed ? "justify-center px-2" : "justify-between px-4"
          )}
        >
          <Link
            to="/"
            className={cn(
              "flex items-center gap-3 min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring rounded-lg",
              sidebarCollapsed && "justify-center"
            )}
          >
            <div className="h-9 w-9 rounded-lg bg-sidebar-primary/18 border border-sidebar-primary/40 flex items-center justify-center text-sidebar-primary shrink-0">
              <ShieldCheck className="h-5 w-5" />
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="font-bold text-sm text-sidebar-accent-foreground truncate tracking-tight">
                  Campus Safety AI
                </div>
                <div className="text-[11px] text-sidebar-muted truncate">
                  Incident Response
                </div>
              </div>
            )}
          </Link>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Main navigation">
          {!sidebarCollapsed && (
            <div className="px-3 pb-2 text-[11px] font-medium tracking-wider uppercase text-sidebar-muted">
              Operations
            </div>
          )}
          {OPERATIONS_NAV.map(renderDesktopNavItem)}

          <div className="pt-4 mt-4 border-t border-sidebar-border space-y-1">
            {!sidebarCollapsed && (
              <div className="px-3 pb-2 text-[11px] font-medium tracking-wider uppercase text-sidebar-muted">
                Administration
              </div>
            )}

            {sidebarCollapsed ? (
              <Tooltip>
                <TooltipTrigger asChild>{adminPanelButton}</TooltipTrigger>
                <TooltipContent side="right">
                  {isAdmin ? "Admin Panel" : "Admin Panel (Locked)"}
                </TooltipContent>
              </Tooltip>
            ) : (
              adminPanelButton
            )}

            {isAdmin && ADMIN_EXTRA_NAV.map(renderDesktopNavItem)}
          </div>
        </nav>

        <div className="p-3 border-t border-sidebar-border space-y-2">
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={cn(
              "w-full flex items-center gap-2.5 rounded-lg py-2 text-xs font-medium text-sidebar-muted hover:text-sidebar-accent-foreground hover:bg-sidebar-accent transition-colors",
              sidebarCollapsed ? "justify-center px-0" : "px-3"
            )}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4 shrink-0" />
            ) : (
              <>
                <PanelLeftClose className="h-4 w-4 shrink-0" />
                <span>Collapse Sidebar</span>
              </>
            )}
          </button>

          {isAdmin ? (
            <>
              {!sidebarCollapsed && (
                <div className="px-3 py-2 rounded-lg bg-sidebar-accent/60">
                  <div className="text-xs font-semibold text-sidebar-accent-foreground truncate">
                    {user?.displayName || user?.email}
                  </div>
                  <div className="text-[11px] text-sidebar-muted truncate mt-0.5">
                    Safety Administrator
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleSignOut()}
                aria-label="Sign out"
                className={cn(
                  "w-full flex items-center gap-2.5 rounded-lg py-2 text-xs font-medium text-sidebar-foreground/80 hover:text-sidebar-accent-foreground hover:bg-sidebar-accent border border-sidebar-border transition-colors",
                  sidebarCollapsed ? "justify-center px-0" : "px-3 justify-center"
                )}
              >
                <LogOut className="h-3.5 w-3.5 shrink-0" />
                {!sidebarCollapsed && <span>Sign Out</span>}
              </button>
            </>
          ) : (
            user?.isAnonymous && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    disabled={endingGuest}
                    onClick={() => setConfirmEndGuestOpen(true)}
                    aria-label="End guest session"
                    className={cn(
                      "w-full flex items-center gap-2.5 rounded-lg py-2 text-xs font-medium text-sidebar-muted hover:text-sidebar-accent-foreground hover:bg-sidebar-accent border border-sidebar-border/80 transition-colors disabled:opacity-50",
                      sidebarCollapsed ? "justify-center px-0" : "px-3 justify-center"
                    )}
                  >
                    <UserX className="h-3.5 w-3.5 shrink-0" />
                    {!sidebarCollapsed && (
                      <span>{endingGuest ? "Clearing..." : "End Guest Session"}</span>
                    )}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right">
                  Clear this browser&apos;s guest session (for shared computers)
                </TooltipContent>
              </Tooltip>
            )
          )}
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative w-72 max-w-[82vw] bg-sidebar text-sidebar-foreground flex flex-col z-10 shadow-elevated">
            <div className="h-16 flex items-center justify-between px-4 border-b border-sidebar-border">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-sidebar-primary/18 border border-sidebar-primary/40 flex items-center justify-center text-sidebar-primary">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <span className="font-bold text-sm text-sidebar-accent-foreground tracking-tight">
                  Campus Safety AI
                </span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setMobileOpen(false)}
                className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                aria-label="Close navigation"
              >
                <X className="h-5 w-5" />
              </Button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Mobile navigation">
              <div className="px-3 pb-1.5 text-[11px] font-medium tracking-wider uppercase text-sidebar-muted">
                Operations
              </div>
              {OPERATIONS_NAV.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        "flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors",
                        isActive
                          ? "bg-sidebar-primary text-sidebar-primary-foreground"
                          : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                      )
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}

              <Separator className="my-4 bg-sidebar-border" />
              <div className="px-3 pb-1.5 text-[11px] font-medium tracking-wider uppercase text-sidebar-muted">
                Administration
              </div>

              <button
                type="button"
                onClick={handleAdminClick}
                className={cn(
                  "w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors",
                  isAdminPathActive
                    ? "bg-sidebar-primary text-sidebar-primary-foreground"
                    : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                )}
              >
                <Shield className="h-4 w-4 shrink-0" />
                <span className="flex-1 text-left">Admin Panel</span>
                {!isAdmin && (
                  <Lock className="h-3.5 w-3.5 shrink-0 text-sidebar-muted" aria-hidden="true" />
                )}
              </button>

              {isAdmin &&
                ADMIN_EXTRA_NAV.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      onClick={() => setMobileOpen(false)}
                      className={({ isActive }) =>
                        cn(
                          "flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors",
                          isActive
                            ? "bg-sidebar-primary text-sidebar-primary-foreground"
                            : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                        )
                      }
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </NavLink>
                  );
                })}
            </nav>

            {isAdmin ? (
              <div className="p-4 border-t border-sidebar-border space-y-3">
                <div className="text-xs">
                  <div className="font-semibold text-sidebar-accent-foreground truncate">
                    {user?.displayName || user?.email}
                  </div>
                  <div className="text-sidebar-muted truncate mt-0.5">
                    Safety Administrator
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleSignOut()}
                  className="w-full min-h-[44px] border-sidebar-border bg-transparent text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </Button>
              </div>
            ) : (
              user?.isAnonymous && (
                <div className="p-4 border-t border-sidebar-border">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={endingGuest}
                    onClick={() => {
                      setMobileOpen(false);
                      setConfirmEndGuestOpen(true);
                    }}
                    className="w-full min-h-[44px] border-sidebar-border bg-transparent text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                  >
                    <UserX className="h-3.5 w-3.5" />
                    {endingGuest ? "Clearing..." : "End Guest Session"}
                  </Button>
                </div>
              )
            )}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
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
                Campus Incident Response
              </span>
              <span className="hidden sm:inline text-muted-foreground/50">/</span>
              <h1 className="text-sm sm:text-base font-semibold text-foreground truncate whitespace-nowrap">
                {currentNav?.label || "Command Center"}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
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
                    {isAdmin ? "Open Admin Panel" : "View My Reports"}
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
                    Report Incident
                  </Link>
                </Button>
              )
            )}
          </div>
        </header>

        <EmergencyBar />

        {!user?.uid &&
          sessionShortError &&
          location.pathname !== "/report" &&
          location.pathname !== "/history" && (
            <div className="border-b border-warning/30 bg-warning/8 px-4 sm:px-6 lg:px-8 py-2">
              <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-foreground">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle className="h-3.5 w-3.5 text-[#8C5B12] dark:text-[#F2C882] shrink-0" />
                  <span className="truncate">{sessionShortError}</span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={retryingSession}
                  onClick={() => void retryAnonymousSession()}
                  className="h-7 px-2.5 text-[11px] shrink-0"
                >
                  {retryingSession ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3 w-3" />
                  )}
                  {retryingSession ? "Retrying..." : "Retry Session"}
                </Button>
              </div>
            </div>
          )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto animate-fade-in">
          <Outlet />
        </main>
      </div>

      {/* Email/Password Admin-Only Login Dialog (no self-registration) */}
      <Dialog
        open={adminDialogOpen}
        onOpenChange={(open) => {
          if (!open) handleCloseAdminDialog();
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

          <form onSubmit={(e) => void handleAdminSignIn(e)} className="p-6 pt-2 space-y-4">
            {authError && (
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
                    onClick={() => void handleSendAdminVerification()}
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
                  if (authError) clearAuthError();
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
                    if (authError) clearAuthError();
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

            <Button
              type="submit"
              size="lg"
              disabled={signingIn}
              className="w-full"
            >
              {signingIn ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              {signingIn ? "Verifying administrator..." : "Sign In to Admin Panel"}
            </Button>

            <div className="flex items-center justify-between pt-2 border-t border-border">
              <span className="text-[11px] text-muted-foreground">
                Email, verification &amp; custom claim enforced
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleCloseAdminDialog}
                className="text-xs"
              >
                Cancel
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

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
