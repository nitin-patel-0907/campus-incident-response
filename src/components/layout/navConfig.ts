import type { ComponentType } from "react";
import {
  FilePlus2,
  History,
  LayoutDashboard,
  LineChart,
  UserCheck,
} from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  end: boolean;
}

export const OPERATIONS_NAV: NavItem[] = [
  { to: "/", label: "Campus Safety Dashboard", icon: LayoutDashboard, end: true },
  { to: "/report", label: "Submit a Complaint", icon: FilePlus2, end: false },
  { to: "/history", label: "My Complaints", icon: History, end: false },
];

export const ADMIN_EXTRA_NAV: NavItem[] = [
  { to: "/review", label: "Complaint Review", icon: UserCheck, end: false },
  { to: "/insights", label: "Campus Safety Insights", icon: LineChart, end: false },
];
