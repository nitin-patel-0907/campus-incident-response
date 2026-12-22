import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppLayout } from "@/components/AppLayout";
import DashboardPage from "@/pages/DashboardPage";
import ReportIncidentPage from "@/pages/ReportIncidentPage";
import IncidentHistoryPage from "@/pages/IncidentHistoryPage";
import HumanReviewPage from "@/pages/HumanReviewPage";
import InsightsPage from "@/pages/InsightsPage";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/report" element={<ReportIncidentPage />} />
          <Route path="/history" element={<IncidentHistoryPage />} />
          <Route path="/review" element={<HumanReviewPage />} />
          <Route path="/insights" element={<InsightsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
