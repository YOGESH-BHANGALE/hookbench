import { Router } from 'express';
import * as controller from '../controllers/auth.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { createAuthRateLimit } from '../middleware/rateLimits.js';
import { validate } from '../middleware/validate.js';
import { loginBody, registerBody, updateProfileBody } from '../validation/auth.schemas.js';

// A function, so every app instance (and every test) has its own counters.
export function createAuthRouter({ authRateLimit }) {
  const router = Router();
  const limit = createAuthRateLimit(authRateLimit);

  router.post('/register', limit, validate({ body: registerBody }), controller.register);
  router.post('/login', limit, validate({ body: loginBody }), controller.login);
  router.get('/me', requireAuth, controller.me);
  router.patch('/me', requireAuth, validate({ body: updateProfileBody }), controller.updateMe);

  return router;
}
