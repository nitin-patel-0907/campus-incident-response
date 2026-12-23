import { useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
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
} from "lucide-react";
import { ADMIN_ACCESS_DENIED_MESSAGE, useAuth } from "@/components/FirebaseProvider";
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
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/report", label: "Report Incident", icon: FilePlus2, end: false },
  { to: "/history", label: "Incident History", icon: History, end: false },
  { to: "/review", label: "Human Review", icon: UserCheck, end: false },
  { to: "/insights", label: "Insights & Simulation", icon: LineChart, end: false },
];

export function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeSignInRole, setActiveSignInRole] = useState<"user" | "admin" | null>(null);
  const { resolvedTheme, setTheme } = useTheme();
  const { user, authReady, isAdmin, signingIn, authError, signInWithRole, signOutUser } =
    useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const currentNav =
    location.pathname.startsWith("/admin")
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
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
        <div className="flex flex-col items-center gap-3 text-muted-foreground">
          <div className="h-8 w-8 rounded-full border-2 border-primary border-t-transparent animate-spin" />
          <p className="text-sm">Connecting to campus safety workspace...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-6">
        <div className="max-w-md w-full bg-card border border-border rounded-2xl p-8 shadow-xl space-y-6 text-center">
          <div className="h-14 w-14 mx-auto rounded-2xl bg-primary/15 border border-primary/30 flex items-center justify-center text-primary">
            <ShieldCheck className="h-8 w-8" />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-bold font-sora">AI For Safety</h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Sign in with Google to access persistent Cloud Firestore incident storage, human review queue, and live safety analytics.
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
              <Shield className="h-4 w-4" />
              {signingIn && activeSignInRole === "admin"
                ? "Signing in..."
                : "Continue as Administrator"}
            </Button>
          </div>
          {authError && (
            <div className="p-3 rounded-lg border border-destructive/40 bg-destructive/10 text-destructive text-xs">
              {authError}
            </div>
          )}
          <p className="text-[11px] text-muted-foreground">
            FERPA, Clery Act, and Title IX policies enforce strict access isolation on every record.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-sidebar text-sidebar-foreground border-r border-sidebar-border shrink-0">
        <div className="h-16 flex items-center gap-3 px-6 border-b border-sidebar-border">
          <div className="h-9 w-9 rounded-lg bg-sidebar-primary/15 border border-sidebar-primary/30 flex items-center justify-center text-sidebar-primary shrink-0">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="font-sora font-semibold text-sm text-white truncate">
              AI For Safety
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              Campus Incident Response
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    "flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors",
                    isActive
                      ? "bg-sidebar-accent text-white border border-sidebar-border"
                      : "text-slate-300 hover:bg-sidebar-accent/60 hover:text-white border border-transparent"
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
          {isAdmin && (
            <NavLink
              to="/admin"
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors",
                  isActive
                    ? "bg-sidebar-accent text-white border border-sidebar-border"
                    : "text-slate-300 hover:bg-sidebar-accent/60 hover:text-white border border-transparent"
                )
              }
            >
              <Shield className="h-4 w-4 shrink-0" />
              <span className="truncate">Admin Panel</span>
            </NavLink>
          )}
        </nav>

        <Separator className="bg-sidebar-border" />
        <div className="p-4 space-y-3">
          <div className="text-xs">
            <div className="font-medium text-white truncate">
              {user.displayName || user.email}
            </div>
            <div className="text-slate-400 truncate mt-0.5">
              {isAdmin ? "Campus Safety Admin" : "Campus Member"}
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleSignOut()}
            className="w-full border-sidebar-border bg-transparent text-slate-200 hover:bg-sidebar-accent hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </Button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/60" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-64 max-w-[80vw] bg-sidebar text-sidebar-foreground flex flex-col z-10 shadow-xl">
            <div className="h-16 flex items-center justify-between px-5 border-b border-sidebar-border">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-sidebar-primary/15 border border-sidebar-primary/30 flex items-center justify-center text-sidebar-primary">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <span className="font-sora font-semibold text-sm text-white">AI For Safety</span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setMobileOpen(false)}
                className="text-slate-300 hover:bg-sidebar-accent hover:text-white"
                aria-label="Close navigation"
              >
                <X className="h-5 w-5" />
              </Button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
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
                          ? "bg-sidebar-accent text-white"
                          : "text-slate-300 hover:bg-sidebar-accent/60 hover:text-white"
                      )
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
              {isAdmin && (
                <NavLink
                  to="/admin"
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors",
                      isActive
                        ? "bg-sidebar-accent text-white"
                        : "text-slate-300 hover:bg-sidebar-accent/60 hover:text-white"
                    )
                  }
                >
                  <Shield className="h-4 w-4 shrink-0" />
                  <span>Admin Panel</span>
                </NavLink>
              )}
            </nav>
            <Separator className="bg-sidebar-border" />
            <div className="p-4">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleSignOut()}
                className="w-full border-sidebar-border bg-transparent text-slate-200 hover:bg-sidebar-accent hover:text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </Button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 border-b border-border bg-card/80 backdrop-blur-sm sticky top-0 z-30 flex items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </Button>
            <h1 className="text-base sm:text-lg font-semibold truncate">
              {currentNav?.label || "Campus Incident Response"}
            </h1>
          </div>

          <div className="flex items-center gap-2">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={toggleTheme}
                  aria-label="Toggle theme"
                >
                  {resolvedTheme === "dark" ? (
                    <>
                      <Sun className="h-4 w-4 text-amber-400" />
                      <span className="hidden sm:inline">Light</span>
                    </>
                  ) : (
                    <>
                      <Moon className="h-4 w-4 text-slate-700" />
                      <span className="hidden sm:inline">Dark</span>
                    </>
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                Switch to {resolvedTheme === "dark" ? "light" : "dark"} theme
              </TooltipContent>
            </Tooltip>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" size="sm" className="hidden sm:inline-flex">
                  <span className="max-w-[140px] truncate">
                    {user.displayName || user.email?.split("@")[0] || "Account"}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <div className="px-2.5 py-1.5 text-xs">
                  <div className="font-medium truncate">{user.displayName || "Campus Member"}</div>
                  <div className="text-muted-foreground truncate">{user.email}</div>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => void handleSignOut()}>
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
