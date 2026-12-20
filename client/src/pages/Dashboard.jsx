import { useState } from 'react';
import { Link } from 'react-router';
import { DayChart } from '../components/DayChart.jsx';
import { Empty, Loaded } from '../components/ui.jsx';
import {
  describeReason,
  formatDateTime,
  formatDuration,
  formatRate,
  plural,
  typeBesideName,
} from '../format.js';
import { useApi } from '../hooks/useApi.js';
import { useTitle } from '../hooks/useTitle.js';

const RANGES = { '7d': '7 days', '30d': '30 days' };

function Tile({ label, value, note }) {
  return (
    <div className="card tile">
      <dt className="muted">{label}</dt>
      <dd className="tile-value">{value}</dd>
      <dd className="muted small">{note}</dd>
    </div>
  );
}

function RecentFailures({ failures }) {
  if (failures.length === 0) return <p className="muted">No scenario has failed in this period.</p>;
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Scenario</th>
            <th>What happened</th>
            <th>Endpoint</th>
            <th>Run</th>
          </tr>
        </thead>
        <tbody>
          {failures.map((failure) => (
            <tr key={failure.caseId}>
              <td>
                {failure.scenarioName}
                <div className="muted small">
                  {typeBesideName(failure.scenarioType, failure.scenarioName)}
                </div>
              </td>
              <td>{describeReason(failure.reason)}</td>
              <td>{failure.endpointName}</td>
              <td>
                <Link to={`/projects/${failure.projectId}/runs/${failure.runId}`}>
                  {formatDateTime(failure.createdAt)}
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Dashboard() {
  useTitle('Dashboard');
  const [range, setRange] = useState('7d');
  const request = useApi(`/analytics/overview?range=${range}`);

  return (
    <>
      <div className="page-header">
        <h1>Dashboard</h1>
        <div className="segmented" role="group" aria-label="Period">
          {Object.entries(RANGES).map(([value, label]) => (
            <button
              type="button"
              key={value}
              aria-pressed={range === value}
              onClick={() => setRange(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <Loaded request={request}>
        {({
          projectCount,
          endpointCount,
          runs,
          cases,
          passRate,
          latency,
          byDay,
          recentFailures,
        }) =>
          projectCount === 0 ? (
            <Empty
              title="Start with a project"
              action={
                <Link className="button button-primary" to="/projects">
                  Go to projects
                </Link>
              }
            >
              Create a project, add the URL of your webhook receiver, and run a test suite. The
              results appear here.
            </Empty>
          ) : (
            <>
              <dl className="tiles">
                <Tile
                  label="Endpoints"
                  value={endpointCount}
                  note={`in ${plural(projectCount, 'project')}`}
                />
                <Tile
                  label="Runs"
                  value={runs.total}
                  note={`${runs.queued + runs.running} unfinished, ${runs.cancelled} cancelled`}
                />
                <Tile
                  label="Scenario pass rate"
                  value={formatRate(passRate)}
                  note={`${cases.passed} passed, ${cases.failed} failed. ${cases.inconclusive} inconclusive not counted`}
                />
                <Tile
                  label="Average response"
                  value={latency ? formatDuration(latency.averageMs) : 'No data'}
                  note={
                    latency ? `from ${plural(latency.responses, 'response')}` : 'No responses yet'
                  }
                />
              </dl>
              <section className="card">
                <h2>Scenario results per day</h2>
                {byDay.some((day) => day.runs > 0) ? (
                  <DayChart days={byDay} />
                ) : (
                  <p className="muted">No run has finished in the last {RANGES[range]}.</p>
                )}
              </section>
              <section className="stack">
                <h2>Latest failures</h2>
                <RecentFailures failures={recentFailures} />
              </section>
            </>
          )
        }
      </Loaded>
    </>
  );
}
