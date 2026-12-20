import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { api, clearToken, getToken, SESSION_ENDED, setToken } from '../api.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

// status: 'loading' while a stored login is checked, then 'in', 'out' or 'error'.
export function AuthProvider({ children }) {
  const [state, setState] = useState(() => ({
    status: getToken() ? 'loading' : 'out',
    user: null,
    expired: false,
  }));

  const actions = useMemo(() => {
    async function check() {
      setState({ status: 'loading', user: null, expired: false });
      try {
        const { user } = await api('/auth/me');
        setState({ status: 'in', user, expired: false });
      } catch (error) {
        // 401 is handled by the SESSION_ENDED event. Anything else, such as a
        // stopped server, is no reason to log out.
        if (error.status !== 401) setState({ status: 'error', user: null, error });
      }
    }
    async function enter(path, credentials) {
      const { user, token } = await api(path, { method: 'POST', body: credentials });
      setToken(token);
      setState({ status: 'in', user, expired: false });
    }
    return {
      check,
      login: (credentials) => enter('/auth/login', credentials),
      register: (details) => enter('/auth/register', details),
      logout() {
        clearToken();
        setState({ status: 'out', user: null, expired: false });
      },
      setUser: (user) => setState((old) => ({ ...old, user })),
    };
  }, []);

  useEffect(() => {
    function endSession() {
      clearToken();
      setState({ status: 'out', user: null, expired: true });
    }
    window.addEventListener(SESSION_ENDED, endSession);
    if (getToken()) actions.check();
    return () => window.removeEventListener(SESSION_ENDED, endSession);
  }, [actions]);

  const value = useMemo(() => ({ ...state, ...actions }), [state, actions]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
