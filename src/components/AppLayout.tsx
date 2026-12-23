import { useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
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
  LogIn,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
  Bell,
  ArrowRight,
  Lock,
  ClipboardCheck,
  Activity,
} from "lucide-react";
import { ADMIN_ACCESS_DENIED_MESSAGE, useAuth } from "@/components/FirebaseProvider";
import { fetchDashboardAnalyticsFromFirestore } from "@/lib/firestoreStore";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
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
import { cn, formatLabel, formatShortDate, severityBadgeClass } from "@/lib/utils";
import { StatusBadge } from "@/components/DashboardPrimitives";

const NAV_ITEMS = [
  { to: "/", label: "Command Center", shortLabel: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/report", label: "Report Incident", shortLabel: "Report", icon: FilePlus2, end: false },
  { to: "/history", label: "Incident History", shortLabel: "History", icon: History, end: false },
  { to: "/review", label: "Human Review", shortLabel: "Review", icon: UserCheck, end: false },
  { to: "/insights", label: "Insights & Analytics", shortLabel: "Insights", icon: LineChart, end: false },
];

function getInitials(name?: string | null, email?: string | null): string {
  const source = (name || email || "CS").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

export function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeSignInRole, setActiveSignInRole] = useState<"user" | "admin" | null>(null);
  const { resolvedTheme, setTheme } = useTheme();
  const { user, authReady, isAdmin, signingIn, authError, signInWithRole, signOutUser } =
    useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const { data: analyticsData } = useQuery({
    queryKey: ["dashboard-analytics", user?.uid, isAdmin],
    enabled: Boolean(user?.uid),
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
  const priorityAlertCount = activeAlerts.filter(
    (inc) => inc.severity === "critical" || inc.severity === "high"
  ).length;

  const currentNav = location.pathname.startsWith("/admin")
    ? { label: "Admin Panel" }
    : NAV_ITEMS.find((item) =>
        item.end ? location.pathname === item.to : location.pathname.startsWith(item.to)
      );

  const toggleTheme = () => {
    setTheme(resolvedTheme === "dark" ? "light" : "dark");
  };

  const handleSignIn = async (role: "user" | "admin") => {
    setActiveSignInRole(role);
    try {
      await signInWithRole(role);
      if (role === "admin") {
        navigate("/admin", { replace: true });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Google Sign-In failed.";
      if (msg !== ADMIN_ACCESS_DENIED_MESSAGE) {
        toast.error(msg);
      }
    } finally {
      setActiveSignInRole(null);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutUser();
      toast.success("Signed out successfully.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to sign out.");
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-6">
        <div className="flex flex-col items-center gap-3 text-muted-foreground">
          <div className="h-7 w-7 rounded-full border-2 border-primary border-t-transparent animate-spin" />
          <p className="text-sm font-medium">Opening Campus Incident Response AI...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex flex-col lg:flex-row bg-background text-foreground">
        {/* Charcoal Editorial Identity Column */}
        <div className="lg:w-[46%] xl:w-[44%] bg-sidebar text-sidebar-foreground p-8 sm:p-12 lg:p-14 flex flex-col justify-between gap-10">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-sidebar-primary/20 border border-sidebar-primary/40 flex items-center justify-center text-sidebar-primary shrink-0">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="font-semibold text-base text-sidebar-accent-foreground tracking-tight">
                Campus Incident Response AI
              </div>
              <div className="text-xs text-sidebar-muted">
                Campus Safety Operations
              </div>
            </div>
          </div>

          <div className="space-y-6 max-w-md">
            <h1 className="text-3xl sm:text-4xl font-bold text-sidebar-accent-foreground leading-[1.15] tracking-tight">
              Coordinated incident response, built for calm clarity.
            </h1>
            <p className="text-sm sm:text-base text-sidebar-muted leading-relaxed">
              Submit safety reports quickly, monitor active incidents by priority, and track every review decision in one unified workspace.
            </p>
            <div className="pt-2 space-y-4">
              <div className="flex items-start gap-3">
                <Activity className="h-4 w-4 text-sidebar-primary mt-0.5 shrink-0" />
                <div className="text-sm">
                  <div className="font-medium text-sidebar-accent-foreground">Priority-first triage</div>
                  <div className="text-xs text-sidebar-muted mt-0.5">
                    Active and high-severity reports surface immediately for review.
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <ClipboardCheck className="h-4 w-4 text-sidebar-primary mt-0.5 shrink-0" />
                <div className="text-sm">
                  <div className="font-medium text-sidebar-accent-foreground">Accountable oversight</div>
                  <div className="text-xs text-sidebar-muted mt-0.5">
                    Append-only audit records and human-in-the-loop review workflows.
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Lock className="h-4 w-4 text-sidebar-primary mt-0.5 shrink-0" />
                <div className="text-sm">
                  <div className="font-medium text-sidebar-accent-foreground">Isolated reporter privacy</div>
                  <div className="text-xs text-sidebar-muted mt-0.5">
                    Anonymous reporting and restricted private storage for identity fields.
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="text-xs text-sidebar-muted">
            Role-based access controls protect campus incident records.
          </div>
        </div>

        {/* Warm Ivory Sign-In Surface */}
        <div className="flex-1 flex items-center justify-center p-6 sm:p-10 lg:p-14">
          <div className="max-w-md w-full bg-card border border-border rounded-2xl p-8 sm:p-10 shadow-card space-y-7">
            <div className="space-y-2">
              <h2 className="text-2xl font-bold text-foreground tracking-tight">
                Sign in to your workspace
              </h2>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Select your access role to continue with Google authentication.
              </p>
            </div>

            <div className="space-y-3">
              <Button
                type="button"
                size="lg"
                disabled={signingIn}
                onClick={() => void handleSignIn("user")}
                className="w-full"
              >
                <LogIn className="h-4 w-4" />
                {signingIn && activeSignInRole === "user"
                  ? "Signing in..."
                  : "Continue as Student / Staff"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="lg"
                disabled={signingIn}
                onClick={() => void handleSignIn("admin")}
                className="w-full"
              >
                <Shield className="h-4 w-4 text-primary" />
                {signingIn && activeSignInRole === "admin"
                  ? "Signing in..."
                  : "Continue as Administrator"}
              </Button>
            </div>

            {authError && (
              <div
                role="alert"
                className="p-3.5 rounded-lg border border-destructive/30 bg-destructive/8 text-destructive text-xs leading-relaxed"
              >
                {authError}
              </div>
            )}

            <div className="pt-4 border-t border-border text-xs text-muted-foreground leading-relaxed">
              Administrator sign-in verifies your Google account against authorized campus safety administrators before granting console access.
            </div>
          </div>
        </div>
      </div>
    );
  }

  const initials = getInitials(user.displayName, user.email);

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
            <div className="px-3 pb-2 text-[11px] font-medium text-sidebar-muted">
              Operations
            </div>
          )}
          {NAV_ITEMS.map(renderDesktopNavItem)}

          {isAdmin && (
            <div className="pt-3 mt-3 border-t border-sidebar-border space-y-1">
              {!sidebarCollapsed && (
                <div className="px-3 pb-1 text-[11px] font-medium text-sidebar-muted">
                  Administration
                </div>
              )}
              {renderDesktopNavItem({
                to: "/admin",
                label: "Admin Panel",
                icon: Shield,
                end: false,
              })}
            </div>
          )}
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

          {!sidebarCollapsed && (
            <div className="px-3 py-2 rounded-lg bg-sidebar-accent/60">
              <div className="text-xs font-semibold text-sidebar-accent-foreground truncate">
                {user.displayName || user.email}
              </div>
              <div className="text-[11px] text-sidebar-muted truncate mt-0.5">
                {isAdmin ? "Safety Administrator" : "Student / Staff Member"}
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
              {NAV_ITEMS.map((item) => {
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
              {isAdmin && (
                <>
                  <Separator className="my-3 bg-sidebar-border" />
                  <NavLink
                    to="/admin"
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
                    <Shield className="h-4 w-4 shrink-0" />
                    <span>Admin Panel</span>
                  </NavLink>
                </>
              )}
            </nav>
            <div className="p-4 border-t border-sidebar-border space-y-3">
              <div className="text-xs">
                <div className="font-semibold text-sidebar-accent-foreground truncate">
                  {user.displayName || user.email}
                </div>
                <div className="text-sidebar-muted truncate mt-0.5">
                  {isAdmin ? "Safety Administrator" : "Student / Staff Member"}
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleSignOut()}
                className="w-full border-sidebar-border bg-transparent text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </Button>
            </div>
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
            {/* Real Notification Center — backed by live Firestore active incidents */}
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
                <div className="px-4 py-3 border-b border-border flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground">
                    Active Incidents
                  </span>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {activeAlerts.length} open
                  </span>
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
                      No open incidents right now.
                    </div>
                  )}
                </div>
                <div className="p-2 border-t border-border bg-muted/30">
                  <Link
                    to={isAdmin ? "/admin" : "/history"}
                    className="flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium text-primary hover:underline"
                  >
                    {isAdmin ? "Open Admin Panel" : "View Incident History"}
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

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" size="sm" className="gap-2 pl-2 pr-2.5">
                  <span className="h-6 w-6 rounded-md bg-beige text-beige-foreground text-[11px] font-bold flex items-center justify-center shrink-0">
                    {initials}
                  </span>
                  <span className="hidden sm:inline max-w-[130px] truncate text-xs font-medium">
                    {user.displayName || user.email?.split("@")[0] || "Account"}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <div className="px-3 py-2 text-xs">
                  <div className="font-semibold text-foreground truncate">
                    {user.displayName || "Campus Member"}
                  </div>
                  <div className="text-muted-foreground truncate">{user.email}</div>
                  <div className="text-[11px] text-primary font-medium mt-1">
                    {isAdmin ? "Safety Administrator" : "Student / Staff"}
                  </div>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => void handleSignOut()}>
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto animate-fade-in">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
