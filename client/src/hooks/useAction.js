import { useRef, useState } from 'react';

// For buttons and forms: runs an async function and keeps track of "busy" and
// the error. A second click while it is busy does nothing.
export function useAction(action) {
  const [state, setState] = useState({ busy: false, error: null });
  const running = useRef(false);

  async function run(...args) {
    if (running.current) return;
    running.current = true;
    setState({ busy: true, error: null });
    try {
      await action(...args);
      setState({ busy: false, error: null });
    } catch (error) {
      setState({ busy: false, error });
    } finally {
      running.current = false;
    }
  }

  return { ...state, run };
}
