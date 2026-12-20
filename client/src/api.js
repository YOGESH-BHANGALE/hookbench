// sessionStorage: the login survives a reload and ends when the tab is closed.
const TOKEN_KEY = 'hookbench.token';

export const getToken = () => sessionStorage.getItem(TOKEN_KEY);
export const setToken = (token) => sessionStorage.setItem(TOKEN_KEY, token);
export const clearToken = () => sessionStorage.removeItem(TOKEN_KEY);

// "details" lists the invalid fields: [{ path: 'url', message: '...' }].
export class ApiError extends Error {
  constructor(status, { error, details = [], code } = {}, retryAfter) {
    super(error ?? `The server answered with an unexpected error (${status})`);
    this.status = status;
    this.details = details;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

// Fired when the server no longer accepts the token, for example because it has
// expired. AuthProvider then shows the login page.
export const SESSION_ENDED = 'hookbench:session-ended';

export async function api(path, { method = 'GET', body, signal } = {}) {
  const token = getToken();
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      signal,
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError(0, { error: 'The server cannot be reached. Check that it is running.' });
  }

  if (response.status === 204) return null;
  const data = await response.json().catch(() => undefined);
  if (response.ok && data !== undefined) return data;

  if (response.status === 401 && token) window.dispatchEvent(new Event(SESSION_ENDED));
  throw new ApiError(response.status, data, response.headers.get('Retry-After'));
}

export async function getHealth(signal) {
  const response = await fetch('/api/health', { signal });
  // 503 is an expected answer: its JSON body says the database is unavailable.
  if (!response.ok && response.status !== 503) {
    throw new Error(`Health check failed with HTTP ${response.status}`);
  }
  return response.json();
}
