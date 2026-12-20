import express, { Router } from 'express';
import * as controller from '../controllers/suite.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  createSuiteBody,
  projectSuitesParams,
  suiteParams,
  updateSuiteBody,
} from '../validation/suite.schemas.js';

// Payloads may total 256 KB, and JSON inside JSON needs room for escaping. Runs
// after requireAuth, so only logged-in users can send bodies this large.
const largeJson = express.json({ limit: '1mb' });

// Mounted at /api because the routes start with both /projects and /suites.
export const suiteRouter = Router();

suiteRouter
  .route('/projects/:projectId/suites')
  .get(requireAuth, validate({ params: projectSuitesParams }), controller.list)
  .post(
    requireAuth,
    largeJson,
    validate({ params: projectSuitesParams, body: createSuiteBody }),
    controller.create,
  );

suiteRouter
  .route('/suites/:suiteId')
  .get(requireAuth, validate({ params: suiteParams }), controller.get)
  .patch(
    requireAuth,
    largeJson,
    validate({ params: suiteParams, body: updateSuiteBody }),
    controller.update,
  )
  .delete(requireAuth, validate({ params: suiteParams }), controller.remove);
