import { Link } from 'react-router';
import { formatDateTime } from '../format.js';
import { Status } from './ui.jsx';

export function RunTable({ runs }) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Created</th>
            <th>Suite</th>
            <th>Endpoint</th>
            <th>Result</th>
            <th className="number">Passed</th>
            <th className="number">Failed</th>
            <th className="number">Inconclusive</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <tr key={run.id}>
              <td>
                <Link to={`/projects/${run.projectId}/runs/${run.id}`}>
                  {formatDateTime(run.createdAt)}
                </Link>
                {run.retryOf && <div className="muted small">Re-run of one scenario</div>}
              </td>
              <td>{run.suiteName}</td>
              <td>{run.endpoint.name}</td>
              <td>
                <Status value={run.status} />
              </td>
              <td className="number">{run.summary.passed}</td>
              <td className="number">{run.summary.failed}</td>
              <td className="number">{run.summary.inconclusive}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const isUnfinished = ({ status }) => status === 'queued' || status === 'running';
