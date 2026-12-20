import { Router } from 'express';
import * as controller from '../controllers/run.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { loadCaseForRerun, loadSuiteForRun } from '../middleware/loadRunInput.js';
import {
  createDestinationRateLimit,
  createEndpointRateLimit,
  createUserRateLimit,
} from '../middleware/rateLimits.js';
import { validate } from '../middleware/validate.js';
import { caseParams, listRunsQuery, runParams } from '../validation/run.schemas.js';
import { projectSuitesParams, suiteParams } from '../validation/suite.schemas.js';

const DEFAULT_LIMITS = {
  windowMs: 60 * 1000,
  runsPerUser: 10,
  runsPerEndpoint: 10,
  runsPerDestination: 20,
};

// Mounted at /api because the routes start with several different names.
export function createRunRouter({ limits }) {
  const router = Router();
  const { windowMs, ...limit } = { ...DEFAULT_LIMITS, ...limits };

  // Shared by new runs and re-runs, so a re-run is no way around a limit.
  const limitPerUser = createUserRateLimit({ windowMs, limit: limit.runsPerUser });
  const limitPerEndpoint = createEndpointRateLimit({ windowMs, limit: limit.runsPerEndpoint });
  const limitPerDestination = createDestinationRateLimit({
    windowMs,
    limit: limit.runsPerDestination,
  });

  router.post(
    '/suites/:suiteId/runs',
    requireAuth,
    limitPerUser,
    validate({ params: suiteParams }),
    loadSuiteForRun,
    limitPerEndpoint,
    limitPerDestination,
    controller.create,
  );
  router.post(
    '/cases/:caseId/retry',
    requireAuth,
    limitPerUser,
    validate({ params: caseParams }),
    loadCaseForRerun,
    limitPerEndpoint,
    limitPerDestination,
    controller.create,
  );

  const byRun = [requireAuth, validate({ params: runParams })];
  const byCase = [requireAuth, validate({ params: caseParams })];

  router.get(
    '/projects/:projectId/runs',
    requireAuth,
    validate({ params: projectSuitesParams, query: listRunsQuery }),
    controller.list,
  );
  router.get('/runs/:runId', byRun, controller.get);
  router.get('/runs/:runId/cases', byRun, controller.listCases);
  router.post('/runs/:runId/cancel', byRun, controller.cancel);
  router.get('/cases/:caseId/attempts', byCase, controller.listAttempts);

  return router;
}
