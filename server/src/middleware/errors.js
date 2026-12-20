import { HttpError } from '../utils/httpError.js';

export function notFound(req, res, next) {
  next(new HttpError(404, 'Not found'));
}

// Errors raised by Express itself while reading a request.
const REQUEST_ERRORS = {
  'entity.parse.failed': 'Malformed JSON',
  'entity.too.large': 'Request body is too large',
};

function toHttpError(error) {
  if (error instanceof HttpError) return error;
  if (error?.status >= 400 && error.status < 500) {
    return new HttpError(error.status, REQUEST_ERRORS[error.type] ?? 'Invalid request');
  }
  return null;
}

// Only the kind of error and where it happened. The message is left out because
// it can contain a URL, a header value or a payload.
function describeError(error) {
  const name = error?.name ?? 'Error';
  const code = /^\w+$/.test(error?.code) ? ` (${error.code})` : '';
  const positions = String(error?.stack ?? '')
    .replace(String(error?.message), '')
    .split('\n')
    .filter((line) => /^\s+at .+:\d+:\d+\)?$/.test(line));
  return [`${name}${code}`, ...positions].join('\n');
}

// Express recognises an error handler by its four parameters.
export function errorHandler(error, req, res, next) {
  const known = toHttpError(error);
  if (!known || res.headersSent) {
    const [path] = req.originalUrl.split('?');
    console.error(`${req.method} ${path} failed: ${describeError(error)}`);
    // Too late for an error response. Not passed on to Express, which could log
    // the full error text.
    if (res.headersSent) return res.destroy();
    return res.status(500).json({ error: 'Internal server error' });
  }

  const body = { error: known.message };
  if (known.code) body.code = known.code;
  if (known.details) body.details = known.details;
  if (known.retryAfterSeconds) res.set('Retry-After', String(known.retryAfterSeconds));
  return res.status(known.status).json(body);
}
