import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';

// Loads data from the API. With pollMs it loads again and again, waiting for
// each answer first. Pass null as the path to load nothing.
export function useApi(path, { pollMs } = {}) {
  const [state, setState] = useState({ path, data: null, error: null });
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((current) => current + 1), []);

  useEffect(() => {
    if (path === null) return undefined;
    const controller = new AbortController();
    let timer;

    async function load() {
      try {
        const data = await api(path, { signal: controller.signal });
        setState({ path, data, error: null });
      } catch (error) {
        if (controller.signal.aborted) return;
        // Keep showing the old data if only a refresh failed.
        setState((old) => ({ path, data: old.path === path ? old.data : null, error }));
      }
      if (pollMs && !controller.signal.aborted) timer = setTimeout(load, pollMs);
    }
    load();

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [path, pollMs, version]);

  // Right after a change of path, the state still belongs to the old one.
  const current = state.path === path ? state : { data: null, error: null };
  return {
    data: current.data,
    error: current.error,
    loading: path !== null && !current.data && !current.error,
    reload,
  };
}
