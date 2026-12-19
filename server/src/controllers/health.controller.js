import { getDatabaseStatus } from '../config/db.js';

// 200 when the API can do useful work, 503 when MongoDB is unavailable.
export function getHealth(req, res) {
  const database = getDatabaseStatus();
  const healthy = database === 'connected';

  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'ok' : 'degraded',
    database,
    uptimeSeconds: Math.floor(process.uptime()),
  });
}
