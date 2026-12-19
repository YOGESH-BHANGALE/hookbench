import { useEffect, useState } from 'react';
import { getHealth } from './api.js';

export function App() {
  const [health, setHealth] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    getHealth()
      .then(setHealth)
      .catch(() => setFailed(true));
  }, []);

  let api = 'checking';
  if (failed) api = 'unreachable';
  if (health) api = 'reachable';

  return (
    <main>
      <h1>HookBench</h1>
      <p>Webhook reliability testbench</p>
      <dl>
        <dt>API</dt>
        <dd>{api}</dd>
        <dt>Database</dt>
        <dd>{health?.database ?? 'unknown'}</dd>
      </dl>
    </main>
  );
}
