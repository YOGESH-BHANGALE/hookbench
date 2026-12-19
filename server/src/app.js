import express from 'express';
import { healthRouter } from './routes/health.routes.js';

// Builds the app without opening a port, so tests can use it directly.
export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.use('/api/health', healthRouter);

  return app;
}
