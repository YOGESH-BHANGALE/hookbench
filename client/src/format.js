const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const time = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  fractionalSecondDigits: 3,
});

export const formatDateTime = (value) => (value ? dateTime.format(new Date(value)) : '–');
export const formatTime = (value) => (value ? time.format(new Date(value)) : '–');

export function formatDuration(ms) {
  if (ms === undefined || ms === null) return '–';
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

// No data is not the same as 0%.
export const formatRate = (rate) => (rate === null ? 'No data' : `${Math.round(rate * 100)}%`);

export const formatRange = ({ min, max }) => (min === max ? String(min) : `${min}–${max}`);

export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

export const SCENARIO_TYPES = {
  valid: {
    label: 'Valid event',
    description: 'One correctly signed event. The receiver should accept it.',
  },
  invalid_signature: {
    label: 'Invalid signature',
    description: 'The signature is wrong. The receiver should refuse the event.',
  },
  missing_signature: {
    label: 'Missing signature',
    description: 'There is no signature. The receiver should refuse the event.',
  },
  duplicate: {
    label: 'Duplicate delivery',
    description: 'The same event is delivered several times with the same event ID.',
  },
  retry: {
    label: 'Retry and recovery',
    description: 'The receiver fails at first. HookBench tries again until it accepts the event.',
  },
  timeout: {
    label: 'Timeout',
    description: 'Checks whether the receiver answers within the time limit.',
  },
  out_of_order: {
    label: 'Out of order',
    description: 'Several events arrive in a different order than they happened.',
  },
};

// Empty if the name already says the type, as it does until someone changes it.
export function typeBesideName(type, name) {
  const { label } = SCENARIO_TYPES[type];
  return label === name ? null : label;
}

// What the result codes of the server mean, in plain words.
const REASONS = {
  unexpected_response: 'The response did not match what was expected',
  timeout: 'The receiver did not answer in time',
  response_received: 'The receiver answered, but a timeout was expected',
  retries_exhausted: 'The receiver still failed after the last attempt',
  retry_not_exercised: 'The first attempt succeeded, so no retry was tested',
  not_connected: 'No connection was made, so the timeout says nothing about the receiver',
  response_too_large: 'The response was too large to check its JSON',
  destination_unavailable: 'The address could not be found or may not be used',
  connection_refused: 'The receiver refused the connection',
  connection_closed: 'The receiver closed the connection without answering',
  host_unreachable: 'The receiver could not be reached',
  tls_error: 'No secure connection could be made',
  network_error: 'A network error occurred',
  run_stopped: 'The run was stopped',
  run_time_limit: 'The run reached its time limit of 120 seconds',
  worker_lost: 'The server stopped during the run',
  credentials_unreadable: 'The stored credentials could not be read. Enter them again',
  internal_error: 'HookBench could not complete this scenario',
  cancelled_by_user: 'Cancelled before it started',
  endpoint_inactive: 'The endpoint was deactivated or deleted before the run started',
  project_deleted: 'The project was being deleted',
};

export const describeReason = (code) => (code ? (REASONS[code.toLowerCase()] ?? code) : null);

export function describeResult({ outcome, status, errorCode }) {
  if (outcome === 'response') return `HTTP ${status}`;
  if (outcome === 'timeout') return 'Timeout';
  return describeReason(errorCode) ?? 'No response';
}
