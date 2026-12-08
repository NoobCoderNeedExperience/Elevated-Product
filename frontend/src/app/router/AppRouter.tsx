import * as React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from '@/app/providers/auth-context';
import { LoadingBlock } from '@/components/feedback/StateViews';
import { AppShell } from '@/components/layout/AppShell';

const LoginPage = React.lazy(() =>
  import('@/features/auth/LoginPage').then((m) => ({ default: m.LoginPage })),
);
const DashboardPage = React.lazy(() =>
  import('@/features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const MonitoringPage = React.lazy(() =>
  import('@/features/monitoring/MonitoringPage').then((m) => ({ default: m.MonitoringPage })),
);
const FeedingPage = React.lazy(() =>
  import('@/features/feeding/FeedingPage').then((m) => ({ default: m.FeedingPage })),
);
const SchedulesPage = React.lazy(() =>
  import('@/features/schedules/SchedulesPage').then((m) => ({ default: m.SchedulesPage })),
);
const AlertsPage = React.lazy(() =>
  import('@/features/alerts/AlertsPage').then((m) => ({ default: m.AlertsPage })),
);
const SettingsPage = React.lazy(() =>
  import('@/features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const MotionLabPage = import.meta.env.DEV
  ? React.lazy(() =>
      import('@/features/dev/MotionLabPage').then((m) => ({ default: m.MotionLabPage })),
    )
  : null;

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, isInitializing } = useAuth();
  const location = useLocation();

  if (isInitializing) {
    return (
      <div className="mx-auto max-w-lg p-8">
        <LoadingBlock label="Đang khôi phục phiên đăng nhập..." />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <>{children}</>;
}

export function AppRoutes() {
  return (
    <React.Suspense
      fallback={
        <div className="mx-auto max-w-lg p-8">
          <LoadingBlock label="Đang tải trang..." />
        </div>
      }
    >
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          element={
            <ProtectedRoute>
              <AppShell />
            </ProtectedRoute>
          }
        >
          <Route path="/" element={<DashboardPage />} />
          <Route path="/monitoring" element={<MonitoringPage />} />
          <Route path="/feeding" element={<FeedingPage />} />
          <Route path="/schedules" element={<SchedulesPage />} />
          <Route path="/alerts" element={<AlertsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          {import.meta.env.DEV && MotionLabPage && (
            <Route path="/dev/motion-lab" element={<MotionLabPage />} />
          )}
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </React.Suspense>
  );
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
