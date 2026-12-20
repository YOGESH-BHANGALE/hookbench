import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { requireDatabase } from './middleware/requireDatabase.js';
import { analyticsRouter } from './routes/analytics.routes.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createClientRouter } from './routes/client.routes.js';
import { createEndpointRouter } from './routes/endpoint.routes.js';
import { healthRouter } from './routes/health.routes.js';
import { projectRouter } from './routes/project.routes.js';
import { createRunRouter } from './routes/run.routes.js';
import { suiteRouter } from './routes/suite.routes.js';
import { createUrlPolicy } from './utils/safeUrl.js';

// Builds the app without opening a port, so tests can use it directly.
// clientDir is the folder with the built client, if the app should serve it.
export function createApp({
  authRateLimit = 20,
  urlPolicy = createUrlPolicy(),
  limits,
  clientDir,
  trustedProxies = env.TRUSTED_PROXIES,
} = {}) {
  const app = express();

  // Decides whose address req.ip is, which the login limit counts by.
  app.set('trust proxy', trustedProxies);

  // Browsers would otherwise load the scripts over HTTPS even if the page was
  // opened over HTTP, for example on a local network. All of them come from the
  // same address as the page, so HTTPS pages need no such rule.
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }));

  // Answers are private to one user, so browsers must not keep them.
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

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
  app.use('/api', notFound);

  if (clientDir) app.use(createClientRouter(clientDir));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
