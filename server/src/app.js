import express from 'express';
import helmet from 'helmet';
import { errorHandler, notFound } from './middleware/errors.js';
import { requireDatabase } from './middleware/requireDatabase.js';
import { analyticsRouter } from './routes/analytics.routes.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createEndpointRouter } from './routes/endpoint.routes.js';
import { healthRouter } from './routes/health.routes.js';
import { projectRouter } from './routes/project.routes.js';
import { createRunRouter } from './routes/run.routes.js';
import { suiteRouter } from './routes/suite.routes.js';
import { createUrlPolicy } from './utils/safeUrl.js';

// Builds the app without opening a port, so tests can use it directly.
export function createApp({ authRateLimit = 20, urlPolicy = createUrlPolicy(), limits } = {}) {
  const app = express();

  app.use(helmet());

  // Before requireDatabase: health must answer while MongoDB is down.
  app.use('/api/health', healthRouter);

  app.use('/api', requireDatabase);
  // Before the general JSON parser, because suites may have larger bodies.
  app.use('/api', suiteRouter);
  app.use(express.json({ limit: '100kb' }));
  app.use('/api/auth', createAuthRouter({ authRateLimit }));
  app.use('/api', createEndpointRouter({ urlPolicy, limits }));
  app.use('/api', createRunRouter({ limits }));
  app.use('/api/projects', projectRouter);
  app.use('/api/analytics', analyticsRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
