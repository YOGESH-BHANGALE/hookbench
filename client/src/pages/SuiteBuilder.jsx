import { useEffect, useRef, useState } from 'react';
import {
  Link,
  useBlocker,
  useNavigate,
  useOutletContext,
  useParams,
  useSearchParams,
} from 'react-router';
import { api } from '../api.js';
import { RunButton } from '../components/RunButton.jsx';
import { ScenarioEditor } from '../components/ScenarioEditor.jsx';
import {
  Checkbox,
  ConfirmButton,
  Empty,
  ErrorNotice,
  errorFor,
  Field,
  Loaded,
  Notice,
} from '../components/ui.jsx';
import { SCENARIO_TYPES, typeBesideName } from '../format.js';
import { useAction } from '../hooks/useAction.js';
import { useApi } from '../hooks/useApi.js';
import { useTitle } from '../hooks/useTitle.js';
import { errorsOfScenario, fromApi, moveItem, newScenario, toRequest } from '../scenarioDraft.js';

const MAX_SCENARIOS = 20;

const toDraft = ({ name, endpointId, scenarios }) => ({
  name,
  endpointId,
  scenarios: scenarios.map(fromApi),
});
const toBody = ({ name, endpointId, scenarios }) => ({
  name,
  endpointId,
  scenarios: scenarios.map(toRequest),
});

// Asks before unsaved changes are lost, inside the app and when closing the tab.
// "leaving" is a ref that is set before a page change that is meant to happen.
function useLeaveWarning(active, leaving) {
  const blocker = useBlocker(() => active && !leaving.current);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm('Leave without saving your changes?')) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
  useEffect(() => {
    if (!active) return undefined;
    const warn = (event) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [active]);
}

function ScenarioCard({ scenario, index, count, errors, onChange, onMove, onRemove }) {
  const { label, description } = SCENARIO_TYPES[scenario.type];
  const [open, setOpen] = useState(!scenario.id);
  // A closed card would hide its error messages.
  useEffect(() => {
    if (errors.length > 0) setOpen(true);
  }, [errors.length]);

  const general = errors.filter(({ path }) => path === 'type' || path === 'enabled');
  return (
    <details className="case" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <span className="case-name">
          <strong>
            {index + 1}. {scenario.name || label}
          </strong>
          <span className="muted small" style={{ display: 'block' }}>
            {[typeBesideName(scenario.type, scenario.name), !scenario.enabled && 'Disabled']
              .filter(Boolean)
              .join('. ')}
          </span>
        </span>
      </summary>
      <div className="case-body">
        <p className="muted">{description}</p>
        {general.map(({ message }) => (
          <Notice tone="error" key={message}>
            {message}
          </Notice>
        ))}
        <ScenarioEditor scenario={scenario} errors={errors} onChange={onChange} />
        <Checkbox
          checked={scenario.enabled}
          onChange={(enabled) => onChange({ ...scenario, enabled })}
        >
          Enabled. Disabled scenarios are skipped when the suite runs.
        </Checkbox>
        <div className="row">
          <button
            type="button"
            className="button button-small"
            disabled={index === 0}
            onClick={() => onMove(-1)}
          >
            Move up
          </button>
          <button
            type="button"
            className="button button-small"
            disabled={index === count - 1}
            onClick={() => onMove(1)}
          >
            Move down
          </button>
          <button type="button" className="button button-small button-danger" onClick={onRemove}>
            Remove scenario
          </button>
        </div>
      </div>
    </details>
  );
}

function SuiteForm({ initial, endpoints, base }) {
  const navigate = useNavigate();
  const [suite, setSuite] = useState(initial);
  const [draft, setDraft] = useState(() => toDraft(initial));
  const [type, setType] = useState('valid');
  const leaving = useRef(false);

  const { scenarios } = draft;
  const isNew = !suite.id;
  const dirty = JSON.stringify(toBody(draft)) !== JSON.stringify(toBody(toDraft(suite)));
  useLeaveWarning(dirty, leaving);

  const set = (change) => setDraft((old) => ({ ...old, ...change }));
  const endpoint = endpoints.find(({ id }) => id === draft.endpointId);

  const { busy, error, run } = useAction(async () => {
    const body = toBody(draft);
    if (isNew) {
      const { suite: created } = await api(`${base}/suites`, { method: 'POST', body });
      leaving.current = true;
      navigate(`${base}/suites/${created.id}`, { replace: true });
      return;
    }
    const { suite: saved } = await api(`/suites/${suite.id}`, {
      method: 'PATCH',
      body: { ...body, version: suite.version },
    });
    setSuite(saved);
    setDraft(toDraft(saved));
  });
  // Errors of the whole list, such as too many requests in one run.
  const listErrors = (error?.details ?? []).filter(({ path }) => path === 'scenarios');

  return (
    <>
      <div className="page-header">
        <h1>{isNew ? 'New test suite' : suite.name}</h1>
        {!isNew && (
          <ConfirmButton
            label="Delete suite"
            title={`Delete “${suite.name}”?`}
            onConfirm={async () => {
              await api(`/suites/${suite.id}`, { method: 'DELETE' });
              leaving.current = true;
              navigate(`${base}/suites`);
            }}
          >
            The scenarios are removed. Reports of earlier runs stay available.
          </ConfirmButton>
        )}
      </div>
      <form
        className="stack"
        // The server checks everything and says which field is wrong. The
        // browser cannot point at a field inside a closed card.
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          run();
        }}
      >
        <div className="card">
          <div className="field-row">
            <Field label="Suite name" error={errorFor(error, 'name')}>
              <input
                value={draft.name}
                maxLength={100}
                onChange={(event) => set({ name: event.target.value })}
              />
            </Field>
            <Field label="Endpoint" error={errorFor(error, 'endpointId')}>
              <select
                value={draft.endpointId}
                onChange={(event) => set({ endpointId: event.target.value })}
              >
                {endpoints.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {endpoint && !endpoint.hasSecret && (
            <p className="hint">
              This endpoint has no signing secret, so requests are not signed and signature
              scenarios are not possible.{' '}
              <Link to={`${base}/endpoints/${endpoint.id}/edit`}>Add a secret</Link>
            </p>
          )}
        </div>

        <h2>Scenarios</h2>
        {scenarios.length === 0 && <p className="muted">Add the first scenario below.</p>}
        {scenarios.map((scenario, index) => (
          <ScenarioCard
            key={scenario.key}
            scenario={scenario}
            index={index}
            count={scenarios.length}
            errors={errorsOfScenario(error, index)}
            onChange={(next) =>
              set({ scenarios: scenarios.map((item) => (item.key === next.key ? next : item)) })
            }
            onMove={(offset) => set({ scenarios: moveItem(scenarios, index, offset) })}
            onRemove={() => set({ scenarios: scenarios.filter((item) => item !== scenario) })}
          />
        ))}
        <div className="card">
          <Field label="Add a scenario" hint={SCENARIO_TYPES[type].description}>
            <select value={type} onChange={(event) => setType(event.target.value)}>
              {Object.entries(SCENARIO_TYPES).map(([value, { label }]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <div>
            <button
              type="button"
              className="button"
              disabled={scenarios.length >= MAX_SCENARIOS}
              onClick={() => set({ scenarios: [...scenarios, newScenario(type)] })}
            >
              Add scenario
            </button>
          </div>
        </div>

        <ErrorNotice error={error} />
        {listErrors.map(({ message }) => (
          <p className="field-error" key={message}>
            {message}
          </p>
        ))}
        <div className="row">
          <button className="button button-primary" disabled={busy || !dirty}>
            {busy ? 'Saving…' : isNew ? 'Create suite' : 'Save changes'}
          </button>
          <span className="muted" role="status">
            {dirty ? 'Unsaved changes' : 'All changes saved'}
          </span>
        </div>
      </form>
      {!isNew && (
        <section className="card">
          <h2>Run this suite</h2>
          <p className="muted">
            Sends real requests to {endpoint?.name ?? 'the endpoint'}.
            {dirty && ' Save your changes first.'}
          </p>
          <RunButton
            primary
            path={`/suites/${suite.id}/runs`}
            projectId={suite.projectId}
            disabled={dirty || !scenarios.some(({ enabled }) => enabled)}
          >
            Run suite
          </RunButton>
        </section>
      )}
    </>
  );
}

export function SuiteBuilder() {
  const { project } = useOutletContext();
  const { suiteId } = useParams();
  const [search] = useSearchParams();
  useTitle(suiteId ? 'Test suite' : 'New test suite');
  const base = `/projects/${project.id}`;
  const endpointsRequest = useApi(`${base}/endpoints`);
  const suiteRequest = useApi(suiteId ? `/suites/${suiteId}` : null);

  return (
    <Loaded request={endpointsRequest}>
      {({ endpoints }) => {
        if (endpoints.length === 0) {
          return (
            <Empty
              title="Add an endpoint first"
              action={
                <Link className="button button-primary" to={`${base}/endpoints/new`}>
                  Add endpoint
                </Link>
              }
            >
              A test suite needs a webhook receiver to send its events to.
            </Empty>
          );
        }
        if (suiteId) {
          return (
            <Loaded request={suiteRequest}>
              {({ suite }) => (
                <SuiteForm key={suite.id} initial={suite} endpoints={endpoints} base={base} />
              )}
            </Loaded>
          );
        }
        const chosen = endpoints.find(({ id }) => id === search.get('endpoint')) ?? endpoints[0];
        return (
          <SuiteForm
            key="new"
            initial={{ name: '', endpointId: chosen.id, scenarios: [] }}
            endpoints={endpoints}
            base={base}
          />
        );
      }}
    </Loaded>
  );
}
