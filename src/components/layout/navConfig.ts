import type { ComponentType } from "react";
import {
  FilePlus2,
  History,
  Home,
  LineChart,
  Search,
  UserCheck,
} from "lucide-react";
import type { TranslationBundle } from "@/lib/i18n/translations";

export interface NavItem {
  to: string;
  labelKey: keyof TranslationBundle["nav"];
  label: string;
  icon: ComponentType<{ className?: string }>;
  end: boolean;
}

export const OPERATIONS_NAV: NavItem[] = [
  { to: "/", labelKey: "home", label: "Campus Help", icon: Home, end: true },
  { to: "/report", labelKey: "report", label: "File a Complaint", icon: FilePlus2, end: false },
  { to: "/track", labelKey: "track", label: "Track Complaint", icon: Search, end: false },
  { to: "/history", labelKey: "history", label: "My Complaints", icon: History, end: false },
];

export const ADMIN_EXTRA_NAV: NavItem[] = [
  { to: "/review", labelKey: "review", label: "Needs Review", icon: UserCheck, end: false },
  { to: "/insights", labelKey: "insights", label: "Insights", icon: LineChart, end: false },
];
