import { Router } from 'express';
import { createEndpointController } from '../controllers/endpoint.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { loadEndpoint } from '../middleware/loadEndpoint.js';
import { createDestinationRateLimit, createUserRateLimit } from '../middleware/rateLimits.js';
import { validate } from '../middleware/validate.js';
import {
  createEndpointBody,
  endpointParams,
  projectEndpointsParams,
  updateEndpointBody,
} from '../validation/endpoint.schemas.js';

const DEFAULT_LIMITS = {
  windowMs: 60 * 1000,
  urlSavesPerUser: 20,
  connectionTestsPerUser: 5,
  connectionTestsPerDestination: 10,
};

// Mounted at /api because the routes start with both /projects and /endpoints.
export function createEndpointRouter({ urlPolicy, limits }) {
  const router = Router();
  const controller = createEndpointController({ urlPolicy });
  const { windowMs, ...limit } = { ...DEFAULT_LIMITS, ...limits };

  // Saving a URL starts DNS lookups. Other edits do not, so they are not counted.
  const limitUrlSaves = createUserRateLimit({
    windowMs,
    limit: limit.urlSavesPerUser,
    skip: (req) => req.method === 'PATCH' && req.body?.url === undefined,
  });
  const limitTestsPerUser = createUserRateLimit({
    windowMs,
    limit: limit.connectionTestsPerUser,
  });
  const limitTestsPerDestination = createDestinationRateLimit({
    windowMs,
    limit: limit.connectionTestsPerDestination,
  });

  router
    .route('/projects/:projectId/endpoints')
    .get(requireAuth, validate({ params: projectEndpointsParams }), controller.list)
    .post(
      requireAuth,
      limitUrlSaves,
      validate({ params: projectEndpointsParams, body: createEndpointBody }),
      controller.create,
    );

  router
    .route('/endpoints/:endpointId')
    .get(requireAuth, validate({ params: endpointParams }), loadEndpoint, controller.get)
    .patch(
      requireAuth,
      limitUrlSaves,
      validate({ params: endpointParams, body: updateEndpointBody }),
      controller.update,
    )
    .delete(requireAuth, validate({ params: endpointParams }), controller.remove);

  // Ownership is checked before the destination limit, so nobody can use up a
  // limit by naming someone else's endpoint.
  router.post(
    '/endpoints/:endpointId/test-connection',
    requireAuth,
    limitTestsPerUser,
    validate({ params: endpointParams }),
    loadEndpoint,
    limitTestsPerDestination,
    controller.testConnection,
  );

  return router;
}
