import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useAuth } from '../auth/AuthProvider.jsx';
import { ErrorNotice, errorFor, Field, Notice } from '../components/ui.jsx';
import { useAction } from '../hooks/useAction.js';
import { useTitle } from '../hooks/useTitle.js';

// After a login, OnlyLoggedOut in App.jsx moves on to the page in "from".
function AuthPage({ title, intro, isNew, children }) {
  useTitle(title);
  const { login, register, expired } = useAuth();
  const [values, setValues] = useState({ name: '', email: '', password: '' });
  const { busy, error, run } = useAction(() => {
    const { name, ...credentials } = values;
    return isNew ? register({ name, ...credentials }) : login(credentials);
  });
  const bind = (name) => ({
    name,
    value: values[name],
    required: true,
    onChange: (event) => setValues((old) => ({ ...old, [name]: event.target.value })),
  });

  return (
    <main className="page page-narrow">
      <div className="stack-tight">
        <p className="brand">HookBench</p>
        <h1>{title}</h1>
        <p className="muted">{intro}</p>
      </div>
      {expired && !isNew && <Notice tone="warning">Your session has ended. Sign in again.</Notice>}
      <form
        className="card form"
        onSubmit={(event) => {
          event.preventDefault();
          run();
        }}
      >
        <ErrorNotice error={error} />
        {isNew && (
          <Field label="Name" error={errorFor(error, 'name')}>
            <input {...bind('name')} autoComplete="name" maxLength={100} />
          </Field>
        )}
        <Field label="Email" error={errorFor(error, 'email')}>
          <input {...bind('email')} type="email" autoComplete="email" />
        </Field>
        <Field
          label="Password"
          hint={isNew ? 'At least 8 characters' : undefined}
          error={errorFor(error, 'password')}
        >
          <input
            {...bind('password')}
            type="password"
            autoComplete={isNew ? 'new-password' : 'current-password'}
            minLength={isNew ? 8 : undefined}
          />
        </Field>
        <button className="button button-primary" disabled={busy}>
          {busy ? 'Please wait…' : title}
        </button>
      </form>
      <p>{children}</p>
    </main>
  );
}

export function Login() {
  const { state } = useLocation();
  return (
    <AuthPage title="Sign in" intro="Test how your webhook receiver behaves when things go wrong.">
      No account yet?{' '}
      <Link to="/register" state={state}>
        Create one
      </Link>
    </AuthPage>
  );
}

export function Register() {
  const { state } = useLocation();
  return (
    <AuthPage
      isNew
      title="Create account"
      intro="Your projects and reports are only visible to you."
    >
      Already registered?{' '}
      <Link to="/login" state={state}>
        Sign in
      </Link>
    </AuthPage>
  );
}
