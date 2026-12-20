import { useNavigate } from 'react-router';
import { api } from '../api.js';
import { useAction } from '../hooks/useAction.js';
import { ErrorNotice } from './ui.jsx';

// Starts a run and opens its page. The path is /suites/:id/runs for a whole
// suite or /cases/:id/retry for a single scenario.
export function RunButton({ path, projectId, disabled, small, primary, children }) {
  const navigate = useNavigate();
  const { busy, error, run } = useAction(async () => {
    const { run: created } = await api(path, { method: 'POST' });
    navigate(`/projects/${projectId}/runs/${created.id}`);
  });
  const look = `${primary ? 'button-primary' : ''} ${small ? 'button-small' : ''}`;
  return (
    <div className="stack-tight">
      <div>
        <button
          type="button"
          className={`button ${look}`}
          disabled={busy || disabled}
          onClick={() => run()}
        >
          {busy ? 'Starting…' : children}
        </button>
      </div>
      <ErrorNotice error={error} showDetails />
    </div>
  );
}
