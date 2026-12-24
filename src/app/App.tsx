import { Suspense, lazy, type ReactNode } from "react";
import { BrowserRouter, Link, Navigate, Route, Routes } from "react-router-dom";
import { ArrowLeft, Lock } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { useAuth } from "@/features/auth/FirebaseProvider";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Skeleton } from "@/components/ui/skeleton";

const HomePage = lazy(() => import("@/features/home/HomePage"));
const ReportIncidentPage = lazy(() => import("@/features/incidents/ReportIncidentPage"));
const TrackComplaintPage = lazy(() => import("@/features/tracking/TrackComplaintPage"));
const IncidentHistoryPage = lazy(() => import("@/features/history/IncidentHistoryPage"));
const HumanReviewPage = lazy(() => import("@/features/review/HumanReviewPage"));
const InsightsPage = lazy(() => import("@/features/analytics/InsightsPage"));
const AdminPanelPage = lazy(() => import("@/features/admin/AdminPanelPage"));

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

function AdminRoute({
  children,
  title,
  description,
}: {
  children: ReactNode;
  title: string;
  description: string;
}) {
  const { authReady, isAdmin, openAdminDialog } = useAuth();

  if (!authReady) {
    return <RouteFallback />;
  }

  if (!isAdmin) {
    return (
      <div className="max-w-lg mx-auto py-12 sm:py-20">
        <div className="bg-card border border-border rounded-2xl p-8 shadow-card text-center space-y-5">
          <div className="h-12 w-12 mx-auto rounded-xl bg-beige border border-border flex items-center justify-center text-primary">
            <Lock className="h-5 w-5" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-xl font-bold text-foreground tracking-tight">{title}</h2>
            <p className="text-sm text-muted-foreground leading-relaxed">{description}</p>
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 pt-1">
            <Button type="button" onClick={openAdminDialog}>
              <Lock className="h-4 w-4" />
              Administrator Sign In
            </Button>
            <Button asChild variant="outline">
              <Link to="/">
                <ArrowLeft className="h-4 w-4" />
                Back to Campus Help
              </Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

export default function App() {
  return (
    <TooltipProvider delayDuration={200}>
      <BrowserRouter>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route element={<AppShell />}>
              {/* Public emergency-ready routes backed by silent anonymous Firebase auth */}
              <Route path="/" element={<HomePage />} />
              <Route path="/report" element={<ReportIncidentPage />} />
              <Route path="/track" element={<TrackComplaintPage />} />
              <Route path="/history" element={<IncidentHistoryPage />} />

              {/* Administrator-only routes enforced in both UI and Firestore security rules */}
              <Route
                path="/admin"
                element={
                  <AdminRoute
                    title="Administrator Access Required"
                    description="Sign in with the authorized administrator email and password to manage campus incident records."
                  >
                    <AdminPanelPage />
                  </AdminRoute>
                }
              />
              <Route
                path="/review"
                element={
                  <AdminRoute
                    title="Complaint Review"
                    description="Access to the campus-wide complaint review queue is restricted to the authorised safety administrator."
                  >
                    <HumanReviewPage />
                  </AdminRoute>
                }
              />
              <Route
                path="/insights"
                element={
                  <AdminRoute
                    title="Campus Safety Insights"
                    description="Campus-wide trends and operational intelligence are restricted to the authorised safety administrator."
                  >
                    <InsightsPage />
                  </AdminRoute>
                }
              />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </Suspense>
      </BrowserRouter>
    </TooltipProvider>
  );
}
