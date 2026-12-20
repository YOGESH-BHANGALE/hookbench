import { useEffect, useState } from 'react';
import { api, getHealth } from '../api.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { ErrorNotice, errorFor, Field, Notice } from '../components/ui.jsx';
import { formatDateTime } from '../format.js';
import { useAction } from '../hooks/useAction.js';
import { useTitle } from '../hooks/useTitle.js';

function SystemStatus() {
  const [state, setState] = useState('Checking…');
  const [check, setCheck] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState('Checking…');
    getHealth(controller.signal)
      .then(({ database }) => setState(`Server reachable, database ${database}`))
      .catch(() => {
        if (!controller.signal.aborted) setState('Server not reachable');
      });
    return () => controller.abort();
  }, [check]);

  return (
    <section className="card">
      <h2>System status</h2>
      <div className="row row-between">
        <p role="status">{state}</p>
        <button
          type="button"
          className="button button-small"
          onClick={() => setCheck((count) => count + 1)}
        >
          Check again
        </button>
      </div>
    </section>
  );
}

export function Settings() {
  useTitle('Settings');
  const { user, setUser, logout } = useAuth();
  const [name, setName] = useState(user.name);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction(async () => {
    setSaved(false);
    const { user: updated } = await api('/auth/me', { method: 'PATCH', body: { name } });
    setUser(updated);
    setSaved(true);
  });

  return (
    <div className="page-form stack">
      <h1>Settings</h1>
      <form
        className="card form"
        onSubmit={(event) => {
          event.preventDefault();
          run();
        }}
      >
        <h2>Profile</h2>
        <ErrorNotice error={error} />
        {saved && <Notice tone="success">Saved</Notice>}
        <Field label="Name" error={errorFor(error, 'name')}>
          <input
            value={name}
            required
            maxLength={100}
            autoComplete="name"
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <dl className="facts">
          <div>
            <dt>Email</dt>
            <dd>{user.email}</dd>
          </div>
          <div>
            <dt>Registered</dt>
            <dd>{formatDateTime(user.createdAt)}</dd>
          </div>
        </dl>
        <div>
          <button className="button button-primary" disabled={busy}>
            Save changes
          </button>
        </div>
      </form>
      <SystemStatus />
      <section className="card">
        <h2>Session</h2>
        <p>You stay signed in for at most one day, or until you close this browser tab.</p>
        <div>
          <button type="button" className="button" onClick={logout}>
            Sign out
          </button>
        </div>
      </section>
    </div>
  );
}
