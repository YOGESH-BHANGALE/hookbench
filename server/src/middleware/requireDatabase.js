import { isDatabaseReady } from '../config/db.js';
import { HttpError } from '../utils/httpError.js';

// Without this, a query made while MongoDB is down would wait 10 seconds and fail.
export function requireDatabase(req, res, next) {
  next(isDatabaseReady() ? undefined : new HttpError(503, 'Database unavailable'));
}
