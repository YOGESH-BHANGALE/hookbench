import { Link, NavLink, Outlet, useParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider.jsx';
import { useApi } from '../hooks/useApi.js';
import { ErrorNotice } from './ui.jsx';

export function Layout() {
  const { user, logout } = useAuth();
  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/" className="brand">
            HookBench
          </Link>
          <nav className="nav" aria-label="Main">
            <NavLink to="/" end>
              Dashboard
            </NavLink>
            <NavLink to="/projects">Projects</NavLink>
            <NavLink to="/settings">Settings</NavLink>
          </nav>
          <div className="row">
            <span className="muted small">{user.name}</span>
            <button type="button" className="button button-small" onClick={logout}>
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main className="page">
        <Outlet />
      </main>
    </>
  );
}

// Loads the project once for all pages below it: useOutletContext().
export function ProjectLayout() {
  const { projectId } = useParams();
  const { data, error, loading, reload } = useApi(`/projects/${projectId}`);

  if (loading) return <p className="muted">Loading…</p>;
  if (!data) {
    return (
      <div className="stack">
        <ErrorNotice error={error} onRetry={error.status === 404 ? undefined : reload} />
        <p>
          <Link to="/projects">All projects</Link>
        </p>
      </div>
    );
  }

  const base = `/projects/${projectId}`;
  return (
    <>
      <div className="stack-tight">
        <p className="small">
          <Link to="/projects">Projects</Link>
          <span className="muted"> / {data.project.name}</span>
        </p>
        <nav className="tabs" aria-label="Project">
          <NavLink to={`${base}/endpoints`}>Endpoints</NavLink>
          <NavLink to={`${base}/suites`}>Test suites</NavLink>
          <NavLink to={`${base}/runs`}>Runs</NavLink>
          <NavLink to={`${base}/settings`}>Project settings</NavLink>
        </nav>
      </div>
      <Outlet context={{ project: data.project, reloadProject: reload }} />
    </>
  );
}
