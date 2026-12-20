import {
  createBrowserRouter,
  createRoutesFromElements,
  Link,
  Navigate,
  Outlet,
  Route,
  RouterProvider,
  useLocation,
} from 'react-router';
import { AuthProvider, useAuth } from './auth/AuthProvider.jsx';
import { Layout, ProjectLayout } from './components/Layout.jsx';
import { ErrorNotice } from './components/ui.jsx';
import { Dashboard } from './pages/Dashboard.jsx';
import { EndpointDetail } from './pages/EndpointDetail.jsx';
import { EndpointEditor } from './pages/EndpointEditor.jsx';
import { Endpoints } from './pages/Endpoints.jsx';
import { Login, Register } from './pages/Login.jsx';
import { Projects } from './pages/Projects.jsx';
import { ProjectSettings } from './pages/ProjectSettings.jsx';
import { RunDetail } from './pages/RunDetail.jsx';
import { Runs } from './pages/Runs.jsx';
import { Settings } from './pages/Settings.jsx';
import { SuiteBuilder } from './pages/SuiteBuilder.jsx';
import { Suites } from './pages/Suites.jsx';

// Only decides what is shown. The server checks every request itself.
function RequireLogin() {
  const { status, error, check } = useAuth();
  const location = useLocation();
  if (status === 'out') return <Navigate to="/login" replace state={{ from: location }} />;
  if (status === 'in') return <Outlet />;
  return (
    <main className="page">
      {status === 'error' ? (
        <ErrorNotice error={error} onRetry={check} />
      ) : (
        <p className="muted">Loading…</p>
      )}
    </main>
  );
}

function OnlyLoggedOut() {
  const { status } = useAuth();
  const { state } = useLocation();
  return status === 'out' ? <Outlet /> : <Navigate to={state?.from ?? '/'} replace />;
}

function NotFound() {
  return (
    <>
      <div className="page-header">
        <h1>Page not found</h1>
      </div>
      <p>The address may be wrong, or the page no longer exists.</p>
      <Link to="/">Go to the dashboard</Link>
    </>
  );
}

// Created once, outside React, so the page on screen survives every update.
const router = createBrowserRouter(
  createRoutesFromElements(
    <>
      <Route element={<OnlyLoggedOut />}>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
      </Route>
      <Route element={<RequireLogin />}>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="projects" element={<Projects />} />
          <Route path="projects/:projectId" element={<ProjectLayout />}>
            <Route index element={<Navigate to="endpoints" replace />} />
            <Route path="endpoints" element={<Endpoints />} />
            <Route path="endpoints/new" element={<EndpointEditor />} />
            <Route path="endpoints/:endpointId" element={<EndpointDetail />} />
            <Route path="endpoints/:endpointId/edit" element={<EndpointEditor />} />
            <Route path="suites" element={<Suites />} />
            <Route path="suites/new" element={<SuiteBuilder />} />
            <Route path="suites/:suiteId" element={<SuiteBuilder />} />
            <Route path="runs" element={<Runs />} />
            <Route path="runs/:runId" element={<RunDetail />} />
            <Route path="settings" element={<ProjectSettings />} />
          </Route>
          <Route path="settings" element={<Settings />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>
    </>,
  ),
);

export function App() {
  return (
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  );
}
