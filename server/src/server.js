import { createApp } from './app.js';
import { buildIndexes, connectDatabase } from './config/db.js';
import { env } from './config/env.js';

const app = createApp();

// Express 5 passes startup errors, such as a port already in use, to this callback.
app.listen(env.PORT, env.HOST, (error) => {
  if (error) throw error;
  console.log(`API listening on http://${env.HOST}:${env.PORT} (${env.NODE_ENV})`);
});

// Listen first: /api/health can then report a database outage instead of being unreachable.
await connectDatabase(env.MONGODB_URI);

try {
  await buildIndexes();
  console.log('Database ready');
} catch (error) {
  console.error(`Could not build the database indexes: ${error.message}`);
  process.exit(1);
}
