import { rateLimit } from 'express-rate-limit';
import { HttpError, tooManyRequests } from '../utils/httpError.js';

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

// Counts requests per key, such as a user ID. Rejected requests count as well.
function createRateLimit({ limit, windowMs, key, skip = () => false }) {
  return rateLimit({
    windowMs,
    limit,
    skip,
    keyGenerator: key,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res, next) => next(tooManyRequests()),
  });
}

// Must run after requireAuth.
export function createUserRateLimit(options) {
  return createRateLimit({ ...options, key: (req) => req.user.id });
}

// Must run after the endpoint has been loaded.
export function createEndpointRateLimit(options) {
  return createRateLimit({ ...options, key: (req) => req.endpoint.id });
}

// Shared by all users, so together they cannot flood one host. Different ports
// and paths share a limit. Must run after the endpoint has been loaded.
export function createDestinationRateLimit(options) {
  return createRateLimit({ ...options, key: (req) => new URL(req.endpoint.origin).hostname });
}
