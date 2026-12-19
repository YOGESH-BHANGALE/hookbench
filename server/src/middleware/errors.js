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

// Express recognises an error handler by its four parameters.
export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);

  const known = toHttpError(error);
  if (!known) {
    // Details go to the server log only.
    console.error(`${req.method} ${req.path} failed:`, error);
    return res.status(500).json({ error: 'Internal server error' });
  }

  const body = { error: known.message };
  if (known.details) body.details = known.details;
  return res.status(known.status).json(body);
}
