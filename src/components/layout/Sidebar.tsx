import type { ComponentType } from "react";
import { Link, NavLink } from "react-router-dom";
import {
  FilePlus2,
  History,
  LayoutDashboard,
  LineChart,
  Lock,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Shield,
  ShieldCheck,
  UserCheck,
  UserX,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils/cn";

export interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  end: boolean;
}

export const OPERATIONS_NAV: NavItem[] = [
  { to: "/", label: "Command Centre", icon: LayoutDashboard, end: true },
  { to: "/report", label: "Submit Complaint", icon: FilePlus2, end: false },
  { to: "/history", label: "Complaint History", icon: History, end: false },
];

export const ADMIN_EXTRA_NAV: NavItem[] = [
  { to: "/review", label: "Human Review", icon: UserCheck, end: false },
  { to: "/insights", label: "Insights & Analytics", icon: LineChart, end: false },
];

interface SidebarProps {
  collapsed: boolean;
  mobileOpen: boolean;
  isAdmin: boolean;
  isAnonymousGuest: boolean;
  isAdminPathActive: boolean;
  displayName?: string | null;
  email?: string | null;
  endingGuest: boolean;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onAdminClick: () => void;
  onSignOut: () => void;
  onRequestEndGuest: () => void;
}

export function Sidebar({
  collapsed,
  mobileOpen,
  isAdmin,
  isAnonymousGuest,
  isAdminPathActive,
  displayName,
  email,
  endingGuest,
  onToggleCollapse,
  onCloseMobile,
  onAdminClick,
  onSignOut,
  onRequestEndGuest,
}: SidebarProps) {
  const renderDesktopNavItem = (item: NavItem) => {
    const Icon = item.icon;
    const link = (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.end}
        className={({ isActive }) =>
          cn(
            "flex items-center gap-3 rounded-lg text-sm font-medium transition-colors duration-150 whitespace-nowrap",
            collapsed ? "justify-center h-10 w-10 mx-auto px-0" : "px-3 py-2.5",
            isActive
              ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-sm"
              : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          )
        }
      >
        <Icon className="h-4 w-4 shrink-0" />
        {!collapsed && <span className="truncate">{item.label}</span>}
      </NavLink>
    );

    if (collapsed) {
      return (
        <Tooltip key={item.to}>
          <TooltipTrigger asChild>{link}</TooltipTrigger>
          <TooltipContent side="right">{item.label}</TooltipContent>
        </Tooltip>
      );
    }

    return link;
  };

  const adminPanelButton = (
    <button
      type="button"
      onClick={onAdminClick}
      aria-label={isAdmin ? "Admin Panel" : "Admin Panel (Administrator sign-in required)"}
      className={cn(
        "w-full flex items-center gap-3 rounded-lg text-sm font-medium transition-colors duration-150 whitespace-nowrap",
        collapsed ? "justify-center h-10 w-10 mx-auto px-0" : "px-3 py-2.5",
        isAdminPathActive
          ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-sm"
          : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
      )}
    >
      <Shield className="h-4 w-4 shrink-0" />
      {!collapsed && (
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
    <>
      <aside
        className={cn(
          "hidden lg:flex lg:flex-col bg-sidebar text-sidebar-foreground border-r border-sidebar-border shrink-0 transition-[width] duration-200 ease-out sticky top-0 h-screen",
          collapsed ? "lg:w-[72px]" : "lg:w-64"
        )}
      >
        <div
          className={cn(
            "h-16 flex items-center border-b border-sidebar-border",
            collapsed ? "justify-center px-2" : "justify-between px-4"
          )}
        >
          <Link
            to="/"
            className={cn(
              "flex items-center gap-3 min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring rounded-lg",
              collapsed && "justify-center"
            )}
          >
            <div className="h-9 w-9 rounded-lg bg-sidebar-primary/18 border border-sidebar-primary/40 flex items-center justify-center text-sidebar-primary shrink-0">
              <ShieldCheck className="h-5 w-5" />
            </div>
            {!collapsed && (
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
          {!collapsed && (
            <div className="px-3 pb-2 text-[11px] font-medium tracking-wider uppercase text-sidebar-muted">
              Operations
            </div>
          )}
          {OPERATIONS_NAV.map(renderDesktopNavItem)}

          <div className="pt-4 mt-4 border-t border-sidebar-border space-y-1">
            {!collapsed && (
              <div className="px-3 pb-2 text-[11px] font-medium tracking-wider uppercase text-sidebar-muted">
                Administration
              </div>
            )}

            {collapsed ? (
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
            onClick={onToggleCollapse}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={cn(
              "w-full flex items-center gap-2.5 rounded-lg py-2 text-xs font-medium text-sidebar-muted hover:text-sidebar-accent-foreground hover:bg-sidebar-accent transition-colors",
              collapsed ? "justify-center px-0" : "px-3"
            )}
          >
            {collapsed ? (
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
              {!collapsed && (
                <div className="px-3 py-2 rounded-lg bg-sidebar-accent/60">
                  <div className="text-xs font-semibold text-sidebar-accent-foreground truncate">
                    {displayName || email}
                  </div>
                  <div className="text-[11px] text-sidebar-muted truncate mt-0.5">
                    Safety Administrator
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={onSignOut}
                aria-label="Sign out"
                className={cn(
                  "w-full flex items-center gap-2.5 rounded-lg py-2 text-xs font-medium text-sidebar-foreground/80 hover:text-sidebar-accent-foreground hover:bg-sidebar-accent border border-sidebar-border transition-colors",
                  collapsed ? "justify-center px-0" : "px-3 justify-center"
                )}
              >
                <LogOut className="h-3.5 w-3.5 shrink-0" />
                {!collapsed && <span>Sign Out</span>}
              </button>
            </>
          ) : (
            isAnonymousGuest && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    disabled={endingGuest}
                    onClick={onRequestEndGuest}
                    aria-label="End guest session"
                    className={cn(
                      "w-full flex items-center gap-2.5 rounded-lg py-2 text-xs font-medium text-sidebar-muted hover:text-sidebar-accent-foreground hover:bg-sidebar-accent border border-sidebar-border/80 transition-colors disabled:opacity-50",
                      collapsed ? "justify-center px-0" : "px-3 justify-center"
                    )}
                  >
                    <UserX className="h-3.5 w-3.5 shrink-0" />
                    {!collapsed && (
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

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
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
                onClick={onCloseMobile}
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
                    onClick={onCloseMobile}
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
                onClick={onAdminClick}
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
                      onClick={onCloseMobile}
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
                    {displayName || email}
                  </div>
                  <div className="text-sidebar-muted truncate mt-0.5">
                    Safety Administrator
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onSignOut}
                  className="w-full min-h-[44px] border-sidebar-border bg-transparent text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </Button>
              </div>
            ) : (
              isAnonymousGuest && (
                <div className="p-4 border-t border-sidebar-border">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={endingGuest}
                    onClick={() => {
                      onCloseMobile();
                      onRequestEndGuest();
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
    </>
  );
}
