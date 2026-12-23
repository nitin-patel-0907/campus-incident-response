import { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppLayout } from "@/components/AppLayout";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Skeleton } from "@/components/ui/skeleton";

const DashboardPage = lazy(() => import("@/pages/DashboardPage"));
const ReportIncidentPage = lazy(() => import("@/pages/ReportIncidentPage"));
const IncidentHistoryPage = lazy(() => import("@/pages/IncidentHistoryPage"));
const HumanReviewPage = lazy(() => import("@/pages/HumanReviewPage"));
const InsightsPage = lazy(() => import("@/pages/InsightsPage"));
const AdminPanelPage = lazy(() => import("@/pages/AdminPanelPage"));

function RouteFallback() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-28 w-full rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-80 w-full rounded-xl" />
    </div>
  );
}

export default function App() {
  return (
    <TooltipProvider delayDuration={200}>
      <BrowserRouter>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route element={<AppLayout />}>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/report" element={<ReportIncidentPage />} />
              <Route path="/history" element={<IncidentHistoryPage />} />
              <Route path="/review" element={<HumanReviewPage />} />
              <Route path="/insights" element={<InsightsPage />} />
              <Route path="/admin" element={<AdminPanelPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </Suspense>
      </BrowserRouter>
    </TooltipProvider>
  );
}
