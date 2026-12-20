import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../api.js';
import { Empty, ErrorNotice, errorFor, Field, Loaded } from '../components/ui.jsx';
import { formatDateTime } from '../format.js';
import { useAction } from '../hooks/useAction.js';
import { useApi } from '../hooks/useApi.js';
import { useTitle } from '../hooks/useTitle.js';

function NewProject({ onCancel }) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const { busy, error, run } = useAction(async () => {
    const body = { name, description };
    const { project } = await api('/projects', { method: 'POST', body });
    navigate(`/projects/${project.id}/endpoints`);
  });

  return (
    <form
      className="card form"
      onSubmit={(event) => {
        event.preventDefault();
        run();
      }}
    >
      <h2>New project</h2>
      <ErrorNotice error={error} />
      <Field label="Name" error={errorFor(error, 'name')}>
        <input
          value={name}
          required
          autoFocus
          maxLength={100}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <Field label="Description (optional)" error={errorFor(error, 'description')}>
        <input
          value={description}
          maxLength={500}
          onChange={(event) => setDescription(event.target.value)}
        />
      </Field>
      <div className="row">
        <button className="button button-primary" disabled={busy}>
          Create project
        </button>
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function Projects() {
  useTitle('Projects');
  const request = useApi('/projects');
  const [adding, setAdding] = useState(false);
  const addButton = (
    <button type="button" className="button button-primary" onClick={() => setAdding(true)}>
      New project
    </button>
  );

  return (
    <>
      <div className="page-header">
        <h1>Projects</h1>
        {!adding && request.data?.projects.length > 0 && addButton}
      </div>
      {adding && <NewProject onCancel={() => setAdding(false)} />}
      <Loaded request={request}>
        {({ projects }) =>
          projects.length === 0 ? (
            !adding && (
              <Empty title="No projects yet" action={addButton}>
                A project holds the endpoints you test, their test suites and the reports.
              </Empty>
            )
          ) : (
            <ul className="card-grid">
              {projects.map((project) => (
                <li key={project.id}>
                  <Link className="card card-link" to={`/projects/${project.id}/endpoints`}>
                    <h2>{project.name}</h2>
                    {project.description && <p>{project.description}</p>}
                    <p className="muted small">Created {formatDateTime(project.createdAt)}</p>
                  </Link>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </>
  );
}
