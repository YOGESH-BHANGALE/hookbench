import { Link, useOutletContext } from 'react-router';
import { RunButton } from '../components/RunButton.jsx';
import { Empty, Loaded } from '../components/ui.jsx';
import { formatDateTime } from '../format.js';
import { useApi } from '../hooks/useApi.js';
import { useTitle } from '../hooks/useTitle.js';

export function Suites() {
  useTitle('Test suites');
  const { project } = useOutletContext();
  const base = `/projects/${project.id}`;
  const suitesRequest = useApi(`${base}/suites`);
  const endpointsRequest = useApi(`${base}/endpoints`);
  const endpoints = endpointsRequest.data?.endpoints;

  const action =
    endpoints?.length === 0 ? (
      <Link className="button button-primary" to={`${base}/endpoints/new`}>
        Add an endpoint first
      </Link>
    ) : (
      <Link className="button button-primary" to={`${base}/suites/new`}>
        New suite
      </Link>
    );

  return (
    <>
      <div className="page-header">
        <h1>Test suites</h1>
        {suitesRequest.data?.suites.length > 0 && action}
      </div>
      <Loaded request={suitesRequest}>
        {({ suites }) =>
          suites.length === 0 ? (
            <Empty title="No test suites yet" action={endpoints && action}>
              A suite is a list of scenarios, such as a duplicate delivery or a wrong signature,
              that are run against one endpoint.
            </Empty>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Endpoint</th>
                    <th className="number">Enabled scenarios</th>
                    <th>Last change</th>
                    <th>
                      <span className="visually-hidden">Run</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {suites.map((suite) => (
                    <tr key={suite.id}>
                      <td>
                        <Link to={`${base}/suites/${suite.id}`}>{suite.name}</Link>
                      </td>
                      <td>{endpoints?.find(({ id }) => id === suite.endpointId)?.name ?? '–'}</td>
                      <td className="number">
                        {suite.enabledCount} of {suite.scenarioCount}
                      </td>
                      <td>{formatDateTime(suite.updatedAt)}</td>
                      <td>
                        <RunButton
                          small
                          path={`/suites/${suite.id}/runs`}
                          projectId={project.id}
                          disabled={suite.enabledCount === 0}
                        >
                          Run
                        </RunButton>
                      </td>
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
