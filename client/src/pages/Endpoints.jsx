import { Link, useOutletContext } from 'react-router';
import { Empty, EndpointStatus, Loaded } from '../components/ui.jsx';
import { formatDuration, formatRange } from '../format.js';
import { useApi } from '../hooks/useApi.js';
import { useTitle } from '../hooks/useTitle.js';

export function Endpoints() {
  useTitle('Endpoints');
  const { project } = useOutletContext();
  const base = `/projects/${project.id}/endpoints`;
  const request = useApi(base);
  const addLink = (
    <Link className="button button-primary" to={`${base}/new`}>
      Add endpoint
    </Link>
  );

  return (
    <>
      <div className="page-header">
        <h1>Endpoints</h1>
        {request.data?.endpoints.length > 0 && addLink}
      </div>
      <Loaded request={request}>
        {({ endpoints }) =>
          endpoints.length === 0 ? (
            <Empty title="No endpoints yet" action={addLink}>
              An endpoint is the URL of a webhook receiver that you are allowed to test.
            </Empty>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>URL</th>
                    <th>Status</th>
                    <th>Signed</th>
                    <th className="number">Expects</th>
                    <th className="number">Timeout</th>
                  </tr>
                </thead>
                <tbody>
                  {endpoints.map((endpoint) => (
                    <tr key={endpoint.id}>
                      <td>
                        <Link to={`${base}/${endpoint.id}`}>{endpoint.name}</Link>
                      </td>
                      <td className="mono">{endpoint.url}</td>
                      <td>
                        <EndpointStatus endpoint={endpoint} />
                      </td>
                      <td>{endpoint.hasSecret ? 'Yes' : 'No'}</td>
                      <td className="number">{formatRange(endpoint.expectedStatus)}</td>
                      <td className="number">{formatDuration(endpoint.timeoutMs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </Loaded>
    </>
  );
}
