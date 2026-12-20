import { useEffect, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router';
import { api } from '../api.js';
import { AttemptInspector } from '../components/AttemptInspector.jsx';
import { RunButton } from '../components/RunButton.jsx';
import { isUnfinished } from '../components/RunTable.jsx';
import { ErrorNotice, Loaded, Notice, Status } from '../components/ui.jsx';
import {
  describeReason,
  formatDateTime,
  formatDuration,
  plural,
  SCENARIO_TYPES,
  typeBesideName,
} from '../format.js';
import { useAction } from '../hooks/useAction.js';
import { useApi } from '../hooks/useApi.js';
import { useTitle } from '../hooks/useTitle.js';

const CHECK_RESULTS = { true: 'passed', false: 'failed', null: 'inconclusive' };

function Checks({ checks }) {
  if (checks.length === 0) return null;
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Check</th>
            <th>Expected</th>
            <th>Actual</th>
            <th>Result</th>
          </tr>
        </thead>
        <tbody>
          {checks.map((check, index) => (
            <tr key={index}>
              <td>{check.name}</td>
              <td className="mono">{check.expected}</td>
              <td className="mono">{check.actual}</td>
              <td>
                <Status value={CHECK_RESULTS[check.passed ?? null]} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CaseRow({ result, projectId, finished }) {
  const [open, setOpen] = useState(false);
  const attempts = useApi(open ? `/cases/${result.id}/attempts` : null);
  return (
    <details className="case" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <Status value={result.status} />
        <span className="case-name">
          <strong>{result.name}</strong>
          <span className="muted small" style={{ display: 'block' }}>
            {[typeBesideName(result.type, result.name), describeReason(result.reason)]
              .filter(Boolean)
              .join('. ')}
          </span>
        </span>
        <span className="muted small">
          {plural(result.attemptCount, 'request')} · {formatDuration(result.durationMs)}
        </span>
      </summary>
      {open && (
        <div className="case-body">
          <p className="muted">{SCENARIO_TYPES[result.type].description}</p>
          <Checks checks={result.checks} />
          <Loaded request={attempts}>
            {({ attempts: list }) => <AttemptInspector attempts={list} />}
          </Loaded>
          <RunButton
            small
            path={`/cases/${result.id}/retry`}
            projectId={projectId}
            disabled={!finished}
          >
            Run this scenario again
          </RunButton>
        </div>
      )}
    </details>
  );
}

// A re-run uses the current suite, which may differ from the first run's.
function RerunNotice({ run }) {
  const original = useApi(`/runs/${run.retryOf.runId}`).data?.run;
  return (
    <Notice>
      <p>
        This is a re-run of one scenario from an{' '}
        <Link to={`/projects/${run.projectId}/runs/${run.retryOf.runId}`}>earlier run</Link>.
        {original &&
          original.suiteVersion !== run.suiteVersion &&
          ' The suite was edited in between, so the two reports are not directly comparable.'}
      </p>
    </Notice>
  );
}

function CancelButton({ run, onDone }) {
  const {
    busy,
    error,
    run: cancel,
  } = useAction(async () => {
    try {
      await api(`/runs/${run.id}/cancel`, { method: 'POST' });
    } finally {
      // If it is too late to cancel, show that the run has started.
      onDone();
    }
  });
  return (
    <>
      <button type="button" className="button" disabled={busy} onClick={() => cancel()}>
        Cancel run
      </button>
      <ErrorNotice error={error} />
    </>
  );
}

export function RunDetail() {
  const { project } = useOutletContext();
  const { runId } = useParams();
  const [polling, setPolling] = useState(true);
  // Changing pollMs loads once more, so the last results are never missed.
  const pollMs = polling ? 1000 : undefined;
  const request = useApi(`/runs/${runId}`, { pollMs });
  const casesRequest = useApi(`/runs/${runId}/cases`, { pollMs });
  const run = request.data?.run;
  const cases = casesRequest.data?.cases ?? [];
  useTitle(run ? `Run of ${run.suiteName}` : 'Run');

  useEffect(() => setPolling(true), [runId]);
  useEffect(() => {
    if (run && !isUnfinished(run)) setPolling(false);
  }, [run]);
  useEffect(() => {
    if (request.error?.status === 404) setPolling(false);
  }, [request.error]);

  return (
    <Loaded request={request}>
      {() => {
        const finished = !isUnfinished(run);
        const done = new Set(cases.map(({ id }) => id));
        const waiting = run.scenarios.filter(({ caseId }) => !done.has(caseId));
        // The run can be finished a moment before its last results are loaded.
        const waitingStatus = ['queued', 'cancelled'].includes(run.status) ? run.status : 'running';
        const count = (status) =>
          finished
            ? run.summary[status]
            : cases.filter((result) => result.status === status).length;
        return (
          <>
            <div className="page-header">
              <div className="stack-tight">
                <div className="row">
                  <h1>{run.suiteName}</h1>
                  <span role="status">
                    <Status value={run.status} />
                  </span>
                </div>
                <p className="muted">
                  {run.endpoint.name} <span className="mono">{run.endpoint.url}</span>
                </p>
              </div>
              <div className="row">
                {run.status === 'queued' && <CancelButton run={run} onDone={request.reload} />}
                {finished && (
                  <Link className="button" to={`/projects/${project.id}/suites/${run.suiteId}`}>
                    Open suite
                  </Link>
                )}
              </div>
            </div>

            {run.retryOf && <RerunNotice run={run} />}
            {run.failureReason && <Notice>{describeReason(run.failureReason)}.</Notice>}

            <dl className="tiles">
              {['passed', 'failed', 'inconclusive'].map((status) => (
                <div className="card tile" key={status}>
                  <dt>
                    <Status value={status} />
                  </dt>
                  <dd className="tile-value">{count(status)}</dd>
                  <dd className="muted small">of {plural(run.summary.total, 'scenario')}</dd>
                </div>
              ))}
              <div className="card tile">
                <dt className="muted">Duration</dt>
                <dd className="tile-value">
                  {run.startedAt && run.completedAt
                    ? formatDuration(new Date(run.completedAt) - new Date(run.startedAt))
                    : '–'}
                </dd>
                <dd className="muted small">Created {formatDateTime(run.createdAt)}</dd>
              </div>
            </dl>

            <section className="stack">
              <h2>Scenarios</h2>
              <ErrorNotice error={casesRequest.error} />
              {cases.map((result) => (
                <CaseRow
                  key={result.id}
                  result={result}
                  projectId={project.id}
                  finished={finished}
                />
              ))}
              {casesRequest.data &&
                waiting.map((scenario) => (
                  <div className="card" key={scenario.caseId}>
                    <div className="row">
                      <Status value={waitingStatus} />
                      <strong>{scenario.name}</strong>
                    </div>
                  </div>
                ))}
            </section>
          </>
        );
      }}
    </Loaded>
  );
}
