import path from 'node:path';
import express, { Router } from 'express';
import { notFound } from '../middleware/errors.js';

// Serves the built React app. Must come after the API routes.
export function createClientRouter(folder) {
  const router = Router();

  // Vite puts a hash of the content in these names, so they never change. A
  // missing one is an error and must not be answered with the page.
  router.use(
    '/assets',
    express.static(path.join(folder, 'assets'), { immutable: true, maxAge: '1y', index: false }),
    notFound,
  );
  // The page itself is checked for a new version every time.
  const keepChecking = (res) => res.set('Cache-Control', 'no-cache');
  router.use(express.static(folder, { index: false, setHeaders: keepChecking }));

  // React Router decides what to show for every other address.
  router.get('/{*page}', (req, res) => {
    keepChecking(res);
    res.sendFile('index.html', { root: folder, cacheControl: false });
  });
  return router;
}
