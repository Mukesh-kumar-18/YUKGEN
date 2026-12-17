import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import { ApiError, ensureAccessToken, hasInMemoryAccessToken } from "./api";
import { PageSkeleton } from "./components/Layout";
import { readSession } from "./shared";

const DashboardPage = lazy(() => import("./pages/DashboardPage"));
const TasksPage = lazy(() => import("./pages/TasksPage"));
const CalendarPage = lazy(() => import("./pages/CalendarPage"));
const ExamsPage = lazy(() => import("./pages/ExamsPage"));
const PlannerPage = lazy(() => import("./pages/PlannerPage"));
const FocusPage = lazy(() => import("./pages/FocusPage"));
const SubjectsPage = lazy(() => import("./pages/SubjectsPage"));
const NotesPage = lazy(() => import("./pages/NotesPage"));
const AnalyticsPage = lazy(() => import("./pages/AnalyticsPage"));
const ProfilePage = lazy(() => import("./pages/ProfilePage"));
const HelpPage = lazy(() => import("./pages/SecondaryPages").then((mod) => ({ default: mod.HelpPage })));
const SearchPage = lazy(() => import("./pages/SecondaryPages").then((mod) => ({ default: mod.SearchPage })));
const NotificationsPage = lazy(() => import("./pages/SecondaryPages").then((mod) => ({ default: mod.NotificationsPage })));
const Login = lazy(() => import("./pages/AuthPages").then((mod) => ({ default: mod.Login })));
const WelcomePage = lazy(() => import("./pages/AuthPages").then((mod) => ({ default: mod.WelcomePage })));

function ProtectedLayout() {
  const hasOptimisticSession = hasInMemoryAccessToken() || Boolean(readSession());
  const [status, setStatus] = useState<"checking" | "authenticated" | "unauthenticated" | "unavailable">(
    hasOptimisticSession ? "authenticated" : "checking",
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const handleExpired = () => {
      if (active) setStatus("unauthenticated");
    };
    window.addEventListener("studysync:session-expired", handleExpired);
    void ensureAccessToken()
      .then(() => {
        if (active) setStatus("authenticated");
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) setStatus("unauthenticated");
        else if (!hasInMemoryAccessToken()) setStatus("unavailable");
      });
    return () => {
      active = false;
      window.removeEventListener("studysync:session-expired", handleExpired);
    };
  }, [attempt]);

  if (status === "checking") {
    return <PageSkeleton title="Yukgen" />;
  }
  if (status === "unauthenticated") return <Navigate to="/login" replace />;
  if (status === "unavailable") {
    return (
      <main className="auth-page">
        <section className="auth-card">
          <h1>Can’t verify your session</h1>
          <p>Reconnect to StudySync and try again. Your saved login has not been removed.</p>
          <button className="primary-button auth-submit" onClick={() => setAttempt((current) => current + 1)}>Try again</button>
        </section>
      </main>
    );
  }
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Outlet />
    </Suspense>
  );
}

export default function App() {
  const destination = useMemo(() => (readSession() ? "/" : "/login"), []);
  return (
    <Suspense fallback={<main className="auth-page"><p role="status">Loading Yukgen...</p></main>}>
      <Routes>
        <Route path="/welcome" element={<WelcomePage />} />
        <Route path="/login" element={<Login />} />
        <Route element={<ProtectedLayout />}>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/tasks" element={<TasksPage />} />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/exams" element={<ExamsPage />} />
          <Route path="/planner" element={<PlannerPage />} />
          <Route path="/focus" element={<FocusPage />} />
          <Route path="/subjects" element={<SubjectsPage />} />
          <Route path="/notes" element={<NotesPage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/settings" element={<ProfilePage />} />
          <Route path="/help" element={<HelpPage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
        </Route>
        <Route path="*" element={<Navigate to={destination} replace />} />
      </Routes>
    </Suspense>
  );
}
