import { Link, useOutletContext, useSearchParams } from 'react-router';
import { isUnfinished, RunTable } from '../components/RunTable.jsx';
import { Empty, Field, Loaded } from '../components/ui.jsx';
import { useApi } from '../hooks/useApi.js';
import { useTitle } from '../hooks/useTitle.js';

export function Runs() {
  useTitle('Runs');
  const { project } = useOutletContext();
  // In the address, so a reload or the back button keeps the filter.
  const [search, setSearch] = useSearchParams();
  const page = Number(search.get('page')) || 1;
  const endpointId = search.get('endpoint') ?? '';

  const base = `/projects/${project.id}`;
  const path = `${base}/runs?page=${page}${endpointId && `&endpointId=${endpointId}`}`;
  const request = useApi(path, { pollMs: 5000 });
  const endpoints = useApi(`${base}/endpoints`).data?.endpoints ?? [];

  function show(changes) {
    const next = { endpoint: endpointId, page: String(page), ...changes };
    if (!next.endpoint) delete next.endpoint;
    if (next.page === '1') delete next.page;
    setSearch(next);
  }

  return (
    <>
      <div className="page-header">
        <h1>Runs</h1>
        {endpoints.length > 1 && (
          <Field label="Endpoint">
            <select
              value={endpointId}
              onChange={(event) => show({ endpoint: event.target.value, page: '1' })}
            >
              <option value="">All endpoints</option>
              {endpoints.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      <Loaded request={request}>
        {({ runs, total, pageCount }) =>
          total === 0 ? (
            <Empty
              title="No runs yet"
              action={
                <Link className="button button-primary" to={`${base}/suites`}>
                  Go to test suites
                </Link>
              }
            >
              Run a test suite to see its report here.
            </Empty>
          ) : (
            <>
              <RunTable runs={runs} />
              {runs.some(isUnfinished) && (
                <p className="muted small">This list updates by itself.</p>
              )}
              {pageCount > 1 && (
                <nav className="row" aria-label="Pages">
                  <button
                    type="button"
                    className="button"
                    disabled={page <= 1}
                    onClick={() => show({ page: String(page - 1) })}
                  >
                    Newer
                  </button>
                  <span>
                    Page {page} of {pageCount}
                  </span>
                  <button
                    type="button"
                    className="button"
                    disabled={page >= pageCount}
                    onClick={() => show({ page: String(page + 1) })}
                  >
                    Older
                  </button>
                </nav>
              )}
            </>
          )
        }
      </Loaded>
    </>
  );
}
