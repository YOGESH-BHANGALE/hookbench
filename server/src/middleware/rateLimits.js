import { rateLimit } from 'express-rate-limit';
import { HttpError } from '../utils/httpError.js';

// Slows down password guessing. Counts are kept in memory, per IP address, so
// they reset on restart and are not shared between server processes.
export function createAuthRateLimit(limit) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res, next) => next(new HttpError(429, 'Too many attempts, try again later')),
  });
}
