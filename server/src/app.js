import express from 'express';
import helmet from 'helmet';
import { errorHandler, notFound } from './middleware/errors.js';
import { requireDatabase } from './middleware/requireDatabase.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { healthRouter } from './routes/health.routes.js';
import { projectRouter } from './routes/project.routes.js';

// Builds the app without opening a port, so tests can use it directly.
export function createApp({ authRateLimit = 20 } = {}) {
  const app = express();

  app.use(helmet());

  // Before requireDatabase: health must answer while MongoDB is down.
  app.use('/api/health', healthRouter);

  app.use('/api', requireDatabase);
  app.use(express.json({ limit: '100kb' }));
  app.use('/api/auth', createAuthRouter({ authRateLimit }));
  app.use('/api/projects', projectRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
