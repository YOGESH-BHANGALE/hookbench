import { useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router';
import { api } from '../api.js';
import { RunTable } from '../components/RunTable.jsx';
import { ConfirmButton, EndpointStatus, ErrorNotice, Loaded, Notice } from '../components/ui.jsx';
import {
  describeResult,
  formatDateTime,
  formatDuration,
  formatRange,
  formatRate,
  plural,
} from '../format.js';
import { useAction } from '../hooks/useAction.js';
import { useApi } from '../hooks/useApi.js';
import { useTitle } from '../hooks/useTitle.js';

function ConnectionTest({ endpoint }) {
  const [result, setResult] = useState(null);
  const { busy, error, run } = useAction(async () => {
    setResult(null);
    const path = `/endpoints/${endpoint.id}/test-connection`;
    setResult((await api(path, { method: 'POST' })).result);
  });
  const blocked = !endpoint.active || endpoint.credentialsRequired;
  return (
    <section className="card">
      <div className="row row-between">
        <div>
          <h2>Connection test</h2>
          <p className="muted">
            Sends one signed <code>hookbench.ping</code> event. It is not saved as a test run.
          </p>
        </div>
        <button type="button" className="button" disabled={busy || blocked} onClick={() => run()}>
          {busy ? 'Sending…' : 'Test connection'}
        </button>
      </div>
      <ErrorNotice error={error} />
      {result && (
        <Notice tone={result.outcome === 'response' ? undefined : 'warning'}>
          <p>
            <strong>{describeResult(result)}</strong> after {formatDuration(result.latencyMs)}
          </p>
        </Notice>
      )}
    </section>
  );
}

function ActiveSwitch({ endpoint, onChange }) {
  const { busy, error, run } = useAction(async () => {
    const body = { version: endpoint.version, active: !endpoint.active };
    await api(`/endpoints/${endpoint.id}`, { method: 'PATCH', body });
    onChange();
  });
  return (
    <>
      <button type="button" className="button" disabled={busy} onClick={() => run()}>
        {endpoint.active ? 'Deactivate' : 'Activate'}
      </button>
      <ErrorNotice error={error} />
    </>
  );
}

export function EndpointDetail() {
  const { project } = useOutletContext();
  const { endpointId } = useParams();
  const navigate = useNavigate();
  const base = `/projects/${project.id}`;
  const request = useApi(`/endpoints/${endpointId}`);
  const analytics = useApi(`/analytics/endpoints/${endpointId}?range=30d`);
  const suites = useApi(`${base}/suites`);
  const runs = useApi(`${base}/runs?endpointId=${endpointId}`);
  useTitle(request.data?.endpoint.name ?? 'Endpoint');

  return (
    <Loaded request={request}>
      {({ endpoint }) => (
        <>
          <div className="page-header">
            <div className="stack-tight">
              <div className="row">
                <h1>{endpoint.name}</h1>
                <EndpointStatus endpoint={endpoint} />
              </div>
              <p className="mono">
                {endpoint.method} {endpoint.url}
              </p>
            </div>
            <div className="row">
              <Link className="button" to={`${base}/endpoints/${endpoint.id}/edit`}>
                Edit
              </Link>
              <ActiveSwitch endpoint={endpoint} onChange={request.reload} />
              <ConfirmButton
                label="Delete"
                confirmLabel="Delete endpoint"
                title={`Delete “${endpoint.name}”?`}
                onConfirm={async () => {
                  await api(`/endpoints/${endpoint.id}`, { method: 'DELETE' });
                  navigate(`${base}/endpoints`);
                }}
              >
                Existing reports stay available. An endpoint that is used by a test suite cannot be
                deleted.
              </ConfirmButton>
            </div>
          </div>

          {endpoint.credentialsRequired && (
            <Notice tone="warning">
              <p>
                The URL was changed, so the old signing secret and headers were removed. Nothing is
                sent until you{' '}
                <Link to={`${base}/endpoints/${endpoint.id}/edit`}>enter them again</Link> or save
                without any.
              </p>
            </Notice>
          )}

          <ConnectionTest endpoint={endpoint} />

          <section className="card">
            <h2>Configuration</h2>
            <dl className="facts">
              <div>
                <dt>Expected status</dt>
                <dd>{formatRange(endpoint.expectedStatus)}</dd>
              </div>
              <div>
                <dt>Timeout</dt>
                <dd>{formatDuration(endpoint.timeoutMs)}</dd>
              </div>
              <div>
                <dt>Signing secret</dt>
                <dd>{endpoint.hasSecret ? 'Stored, encrypted' : 'None'}</dd>
              </div>
              <div>
                <dt>Signature header</dt>
                <dd className="mono">{endpoint.signatureHeader}</dd>
              </div>
              <div>
                <dt>Custom headers</dt>
                <dd className="mono">
                  {endpoint.headers.map(({ name }) => name).join(', ') || 'None'}
                </dd>
              </div>
              <div>
                <dt>Permission confirmed</dt>
                <dd>{formatDateTime(endpoint.authorisationConfirmedAt)}</dd>
              </div>
            </dl>
          </section>

          <Loaded request={analytics}>
            {({ passRate, runs: counts, latency }) => (
              <section className="card">
                <h2>Last 30 days</h2>
                <dl className="facts">
                  <div>
                    <dt>Runs</dt>
                    <dd>{counts.total}</dd>
                  </div>
                  <div>
                    <dt>Scenario pass rate</dt>
                    <dd>{formatRate(passRate)}</dd>
                  </div>
                  <div>
                    <dt>Average response</dt>
                    <dd>{latency ? formatDuration(latency.averageMs) : 'No data'}</dd>
                  </div>
                  <div>
                    <dt>Slowest response</dt>
                    <dd>{latency ? formatDuration(latency.slowestMs) : 'No data'}</dd>
                  </div>
                </dl>
              </section>
            )}
          </Loaded>

          <section className="stack">
            <div className="row row-between">
              <h2>Test suites</h2>
              <Link
                className="button button-small"
                to={`${base}/suites/new?endpoint=${endpoint.id}`}
              >
                New suite
              </Link>
            </div>
            <Loaded request={suites}>
              {({ suites: all }) => {
                const own = all.filter((suite) => suite.endpointId === endpoint.id);
                if (own.length === 0) {
                  return <p className="muted">No test suite uses this endpoint yet.</p>;
                }
                return (
                  <ul className="card-grid">
                    {own.map((suite) => (
                      <li key={suite.id}>
                        <Link className="card card-link" to={`${base}/suites/${suite.id}`}>
                          <h3>{suite.name}</h3>
                          <p className="muted small">{plural(suite.scenarioCount, 'scenario')}</p>
                        </Link>
                      </li>
                    ))}
                  </ul>
                );
              }}
            </Loaded>
          </section>

          <section className="stack">
            <h2>Latest runs</h2>
            <Loaded request={runs}>
              {({ runs: list }) =>
                list.length === 0 ? (
                  <p className="muted">Nothing has been run against this endpoint yet.</p>
                ) : (
                  <RunTable runs={list.slice(0, 5)} />
                )
              }
            </Loaded>
          </section>
        </>
      )}
    </Loaded>
  );
}
