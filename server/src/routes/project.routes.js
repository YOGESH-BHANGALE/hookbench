import { Router } from 'express';
import * as controller from '../controllers/project.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  createProjectBody,
  projectParams,
  updateProjectBody,
} from '../validation/project.schemas.js';

export const projectRouter = Router();

projectRouter.use(requireAuth);

projectRouter.get('/', controller.list);
projectRouter.post('/', validate({ body: createProjectBody }), controller.create);
projectRouter.get('/:projectId', validate({ params: projectParams }), controller.get);
projectRouter.patch(
  '/:projectId',
  validate({ params: projectParams, body: updateProjectBody }),
  controller.update,
);
projectRouter.delete('/:projectId', validate({ params: projectParams }), controller.remove);
