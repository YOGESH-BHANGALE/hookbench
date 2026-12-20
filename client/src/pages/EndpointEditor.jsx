import { useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router';
import { api } from '../api.js';
import { Checkbox, ErrorNotice, errorFor, Field, Loaded, Notice } from '../components/ui.jsx';
import { useAction } from '../hooks/useAction.js';
import { useApi } from '../hooks/useApi.js';
import { useTitle } from '../hooks/useTitle.js';

const NEW_ENDPOINT = {
  name: '',
  headers: [],
  hasSecret: false,
  signatureHeader: 'X-HookBench-Signature',
  credentialsRequired: false,
  timeoutMs: 5000,
  expectedStatus: { min: 200, max: 299 },
  active: true,
};

let nextKey = 1;

function HeaderRows({ rows, keepStored, onChange, error }) {
  const update = (key, change) =>
    onChange(rows.map((row) => (row.key === key ? { ...row, ...change } : row)));

  return (
    <fieldset className="stack-tight">
      <legend>Custom headers</legend>
      <p className="hint">
        Sent with every request, for example an API key. Values are stored encrypted and never shown
        again.
      </p>
      {rows.map(({ key, name, value, hasStoredValue }, index) => {
        const stored = hasStoredValue && keepStored;
        return (
          <div className="header-row" key={key}>
            <input
              aria-label={`Header ${index + 1} name`}
              placeholder="Name"
              value={name}
              required
              // A stored value belongs to its name, so a stored header is removed
              // and added again instead of being renamed.
              disabled={stored}
              onChange={(event) => update(key, { name: event.target.value })}
            />
            <input
              aria-label={`Header ${index + 1} value`}
              placeholder={stored ? 'Unchanged' : 'Value'}
              value={value}
              required={!stored}
              type="password"
              // Browsers ignore "off" here and would fill in a saved password.
              autoComplete="new-password"
              onChange={(event) => update(key, { value: event.target.value })}
            />
            <button
              type="button"
              className="button"
              onClick={() => onChange(rows.filter((row) => row.key !== key))}
            >
              Remove
            </button>
          </div>
        );
      })}
      {error && <p className="field-error">{error}</p>}
      <div>
        <button
          type="button"
          className="button button-small"
          disabled={rows.length >= 10}
          onClick={() => onChange([...rows, { key: nextKey++, name: '', value: '' }])}
        >
          Add header
        </button>
      </div>
    </fieldset>
  );
}

function EndpointForm({ endpoint, base }) {
  const isNew = !endpoint.id;
  const navigate = useNavigate();
  const [values, setValues] = useState({
    name: endpoint.name,
    url: '',
    secret: '',
    signatureHeader: endpoint.signatureHeader,
    timeoutSeconds: endpoint.timeoutMs / 1000,
    min: endpoint.expectedStatus.min,
    max: endpoint.expectedStatus.max,
    active: endpoint.active,
    authorised: false,
    removeSecret: false,
  });
  const [headers, setHeaders] = useState(() =>
    endpoint.headers.map(({ name }) => ({ key: nextKey++, name, value: '', hasStoredValue: true })),
  );

  const set = (change) => setValues((old) => ({ ...old, ...change }));
  const bind = (name) => ({
    value: values[name],
    onChange: (event) => set({ [name]: event.target.value }),
  });
  const urlEntered = values.url.trim() !== '';
  // A new URL must never receive credentials that were entered for another one.
  const credentialsAgain = !isNew && (urlEntered || endpoint.credentialsRequired);

  const { busy, error, run } = useAction(async () => {
    const body = {
      name: values.name,
      signatureHeader: values.signatureHeader,
      timeoutMs: Math.round(Number(values.timeoutSeconds) * 1000),
      expectedStatus: { min: Number(values.min), max: Number(values.max) },
      active: values.active,
      // Without a value, the server keeps the stored one.
      headers: headers.map(({ name, value }) => (value ? { name, value } : { name })),
      ...(urlEntered && { url: values.url, authorisationConfirmed: values.authorised }),
    };
    if (values.secret) body.signingSecret = values.secret;
    else if (isNew || credentialsAgain || values.removeSecret) body.signingSecret = null;

    const { endpoint: saved } = isNew
      ? await api(base, { method: 'POST', body })
      : await api(`/endpoints/${endpoint.id}`, {
          method: 'PATCH',
          body: { ...body, version: endpoint.version },
        });
    navigate(`${base}/${saved.id}`);
  });

  return (
    <form
      className="card form"
      onSubmit={(event) => {
        event.preventDefault();
        run();
      }}
    >
      <ErrorNotice error={error} />
      <Field label="Name" error={errorFor(error, 'name')}>
        <input {...bind('name')} required maxLength={100} />
      </Field>
      <Field
        label="URL"
        hint={
          isNew
            ? 'HTTPS is required. During development, the address set in DEV_ALLOWED_TARGET_ORIGIN also works.'
            : `Now: ${endpoint.url}. The path is hidden because it may contain a token. Leave empty to keep it.`
        }
        error={errorFor(error, 'url')}
      >
        <input
          value={values.url}
          required={isNew}
          maxLength={2048}
          placeholder="https://api.example.com/webhooks"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => set({ url: event.target.value, authorised: false })}
        />
      </Field>
      {(isNew || urlEntered) && (
        <Checkbox
          checked={values.authorised}
          error={errorFor(error, 'authorisationConfirmed')}
          onChange={(authorised) => set({ authorised })}
        >
          I own this URL or have permission to send test requests to it.
        </Checkbox>
      )}

      {credentialsAgain && (
        <Notice tone="warning">
          <p>
            The stored signing secret and header values belong to the previous URL and are not sent
            to the new one. Enter what the new URL needs. Whatever you leave empty is removed.
          </p>
        </Notice>
      )}
      <Field
        label="Signing secret"
        hint={
          endpoint.hasSecret && !credentialsAgain
            ? 'A secret is stored. Leave empty to keep it.'
            : 'Used to sign each request with HMAC-SHA256. Needed for signature scenarios. Optional otherwise.'
        }
        error={errorFor(error, 'signingSecret')}
      >
        <input
          {...bind('secret')}
          type="password"
          minLength={8}
          maxLength={256}
          autoComplete="new-password"
          disabled={values.removeSecret}
        />
      </Field>
      {endpoint.hasSecret && !credentialsAgain && (
        <Checkbox
          checked={values.removeSecret}
          onChange={(removeSecret) => set({ removeSecret, secret: '' })}
        >
          Remove the stored secret
        </Checkbox>
      )}
      <Field
        label="Signature header"
        hint="The header in which your receiver expects the signature."
        error={errorFor(error, 'signatureHeader')}
      >
        <input {...bind('signatureHeader')} required maxLength={100} spellCheck={false} />
      </Field>
      <HeaderRows
        rows={headers}
        keepStored={!credentialsAgain}
        onChange={setHeaders}
        error={errorFor(error, 'headers')}
      />

      <div className="field-row">
        <Field label="Timeout in seconds" hint="1 to 10" error={errorFor(error, 'timeoutMs')}>
          <input {...bind('timeoutSeconds')} type="number" min={1} max={10} step={0.1} required />
        </Field>
        <Field label="Lowest expected status" error={errorFor(error, 'expectedStatus')}>
          <input {...bind('min')} type="number" min={100} max={599} required />
        </Field>
        <Field label="Highest expected status">
          <input {...bind('max')} type="number" min={100} max={599} required />
        </Field>
      </div>
      <Checkbox checked={values.active} onChange={(active) => set({ active })}>
        Active. Nothing is sent to an inactive endpoint.
      </Checkbox>

      <div className="row">
        <button className="button button-primary" disabled={busy}>
          {isNew ? 'Add endpoint' : 'Save changes'}
        </button>
        <Link className="button" to={isNew ? base : `${base}/${endpoint.id}`}>
          Cancel
        </Link>
      </div>
    </form>
  );
}

export function EndpointEditor() {
  const { project } = useOutletContext();
  const { endpointId } = useParams();
  const base = `/projects/${project.id}/endpoints`;
  const title = endpointId ? 'Edit endpoint' : 'Add endpoint';
  useTitle(title);
  const request = useApi(endpointId ? `/endpoints/${endpointId}` : null);

  return (
    <div className="page-form stack">
      <h1>{title}</h1>
      {endpointId ? (
        <Loaded request={request}>
          {({ endpoint }) => (
            <EndpointForm key={endpoint.version} endpoint={endpoint} base={base} />
          )}
        </Loaded>
      ) : (
        <EndpointForm endpoint={NEW_ENDPOINT} base={base} />
      )}
    </div>
  );
}
