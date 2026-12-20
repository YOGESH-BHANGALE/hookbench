import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { loadEndpoint } from '../middleware/loadEndpoint.js';
import { validate } from '../middleware/validate.js';
import { getEndpointAnalytics, getOverview } from '../services/analytics.service.js';
import { endpointParams } from '../validation/endpoint.schemas.js';

const DAYS = { '7d': 7, '30d': 30 };
const query = z.strictObject({ range: z.enum(Object.keys(DAYS)).default('7d') });

export const analyticsRouter = Router();

analyticsRouter.get('/overview', requireAuth, validate({ query }), async (req, res) => {
  const { range } = req.validated.query;
  res.json({ range, ...(await getOverview(req.user.id, DAYS[range])) });
});

analyticsRouter.get(
  '/endpoints/:endpointId',
  requireAuth,
  validate({ params: endpointParams, query }),
  loadEndpoint,
  async (req, res) => {
    const { range } = req.validated.query;
    res.json({ range, ...(await getEndpointAnalytics(req.endpoint, DAYS[range])) });
  },
);
