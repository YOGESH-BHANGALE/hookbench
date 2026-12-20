import { cloneElement, useEffect, useId, useRef, useState } from 'react';
import { useAction } from '../hooks/useAction.js';

// ---------- Messages

export function Notice({ tone, children }) {
  return (
    <div className={`notice ${tone ? `notice-${tone}` : ''}`} role={tone ? 'status' : undefined}>
      {children}
    </div>
  );
}

// "showDetails" is for forms that do not show the errors next to their fields.
export function ErrorNotice({ error, onRetry, showDetails }) {
  if (!error) return null;
  return (
    <div className="notice notice-error" role="alert">
      <p>
        {error.details?.length > 0 && !showDetails
          ? `${error.message}. Check the marked fields.`
          : error.message}
      </p>
      {showDetails && error.details?.length > 0 && (
        <ul>
          {error.details.map(({ path, message }) => (
            <li key={path + message}>
              <code>{path}</code>: {message}
            </li>
          ))}
        </ul>
      )}
      {error.status === 429 && error.retryAfter && <p>Try again in {error.retryAfter} seconds.</p>}
      {onRetry && (
        <p>
          <button type="button" className="button button-small" onClick={onRetry}>
            Try again
          </button>
        </p>
      )}
    </div>
  );
}

// Shows "loading" or the error until there is data.
export function Loaded({ request, children }) {
  const { data, error, loading, reload } = request;
  if (loading) {
    return (
      <p className="muted" role="status">
        Loading…
      </p>
    );
  }
  return (
    <>
      <ErrorNotice error={error} onRetry={error?.status === 404 ? undefined : reload} />
      {data && children(data)}
    </>
  );
}

export function Empty({ title, children, action }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {children && <p className="muted">{children}</p>}
      {action}
    </div>
  );
}

// ---------- Status

const STATUSES = {
  queued: { icon: '○', label: 'Queued' },
  running: { icon: '●', label: 'Running', tone: 'running' },
  passed: { icon: '✓', label: 'Passed', tone: 'passed' },
  failed: { icon: '✕', label: 'Failed', tone: 'failed' },
  inconclusive: { icon: '?', label: 'Inconclusive' },
  cancelled: { icon: '–', label: 'Cancelled' },
  active: { icon: '●', label: 'Active', tone: 'passed' },
  inactive: { icon: '○', label: 'Inactive' },
  credentials: { icon: '!', label: 'Credentials needed', tone: 'warning' },
};

export function Status({ value }) {
  const { icon, label, tone } = STATUSES[value];
  return (
    <span className={`badge ${tone ? `badge-${tone}` : ''}`}>
      <span className="icon" aria-hidden="true">
        {icon}
      </span>
      {label}
    </span>
  );
}

export function EndpointStatus({ endpoint }) {
  if (endpoint.credentialsRequired) return <Status value="credentials" />;
  return <Status value={endpoint.active ? 'active' : 'inactive'} />;
}

// ---------- Forms

// The message for one field. Errors inside a list belong to the list's path.
export function errorFor(error, path) {
  return error?.details?.find((item) => item.path === path || item.path.startsWith(`${path}.`))
    ?.message;
}

// Connects the label, hint and error with the input for screen readers.
export function Field({ label, hint, error, children }) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      {cloneElement(children, {
        id,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': describedBy || undefined,
      })}
      {hint && (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {error && (
        <p className="field-error" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}

export function Checkbox({ checked, onChange, error, children }) {
  return (
    <div className="field">
      <label className="check">
        <input
          type="checkbox"
          checked={checked}
          aria-invalid={error ? true : undefined}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span>{children}</span>
      </label>
      {error && <p className="field-error">{error}</p>}
    </div>
  );
}

// Moves an item in a list. At the end of the list it does nothing, but it is not
// "disabled": the browser would take the keyboard focus away from it.
export function MoveButton({ text, about, atEnd, onClick }) {
  return (
    <button
      type="button"
      className="button button-small"
      aria-label={about && `${text}: ${about}`}
      aria-disabled={atEnd || undefined}
      onClick={atEnd ? undefined : onClick}
    >
      {text}
    </button>
  );
}

// ---------- Confirmation

// A button that asks before it does something that cannot be undone.
export function ConfirmButton({ label, title, children, confirmLabel = label, onConfirm, small }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef(null);
  const titleId = useId();
  const { busy, error, run } = useAction(async () => {
    await onConfirm();
    setOpen(false);
  });

  useEffect(() => {
    // showModal() keeps the focus inside the dialog and closes it on Escape.
    if (open) dialog.current.showModal();
  }, [open]);

  return (
    <>
      <button
        type="button"
        className={`button button-danger ${small ? 'button-small' : ''}`}
        onClick={() => setOpen(true)}
      >
        {label}
      </button>
      {open && (
        <dialog ref={dialog} aria-labelledby={titleId} onClose={() => setOpen(false)}>
          <div className="stack">
            <h2 id={titleId}>{title}</h2>
            <div>{children}</div>
            <ErrorNotice error={error} showDetails />
            <div className="row">
              <button
                type="button"
                className="button button-danger"
                disabled={busy}
                onClick={() => run()}
              >
                {busy ? 'Please wait…' : confirmLabel}
              </button>
              <button type="button" className="button" onClick={() => dialog.current.close()}>
                Keep it
              </button>
            </div>
          </div>
        </dialog>
      )}
    </>
  );
}
