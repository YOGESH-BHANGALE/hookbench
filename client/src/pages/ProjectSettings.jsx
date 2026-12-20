import { useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router';
import { api } from '../api.js';
import { ConfirmButton, ErrorNotice, errorFor, Field, Notice } from '../components/ui.jsx';
import { useAction } from '../hooks/useAction.js';
import { useTitle } from '../hooks/useTitle.js';

export function ProjectSettings() {
  useTitle('Project settings');
  const { project, reloadProject } = useOutletContext();
  const navigate = useNavigate();
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction(async () => {
    setSaved(false);
    await api(`/projects/${project.id}`, { method: 'PATCH', body: { name, description } });
    setSaved(true);
    reloadProject();
  });

  return (
    <div className="page-form stack">
      <h1>Project settings</h1>
      <form
        className="card form"
        onSubmit={(event) => {
          event.preventDefault();
          run();
        }}
      >
        <ErrorNotice error={error} />
        {saved && <Notice tone="success">Saved</Notice>}
        <Field label="Name" error={errorFor(error, 'name')}>
          <input
            value={name}
            required
            maxLength={100}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <Field label="Description" error={errorFor(error, 'description')}>
          <textarea
            value={description}
            rows={3}
            maxLength={500}
            onChange={(event) => setDescription(event.target.value)}
          />
        </Field>
        <div>
          <button className="button button-primary" disabled={busy}>
            Save changes
          </button>
        </div>
      </form>
      <section className="card">
        <h2>Delete project</h2>
        <p>Removes the project with all its endpoints, test suites and reports.</p>
        <div>
          <ConfirmButton
            label="Delete project"
            title={`Delete “${project.name}”?`}
            onConfirm={async () => {
              await api(`/projects/${project.id}`, { method: 'DELETE' });
              navigate('/projects');
            }}
          >
            All endpoints, test suites and reports in it are removed. This cannot be undone.
          </ConfirmButton>
        </div>
      </section>
    </div>
  );
}
