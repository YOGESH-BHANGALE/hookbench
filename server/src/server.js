import { existsSync } from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { createApp } from './app.js';
import { buildIndexes, connectDatabase } from './config/db.js';
import { env } from './config/env.js';
import { createUrlPolicy } from './utils/safeUrl.js';
import { createRunWorker } from './workers/runWorker.js';

// In development, Vite serves the client.
const clientDir = env.NODE_ENV === 'production' ? env.CLIENT_DIR : undefined;
if (clientDir && !existsSync(path.join(clientDir, 'index.html'))) {
  console.error('The built client is missing. Run "npm run build" first.');
  process.exit(1);
}

const urlPolicy = createUrlPolicy();
const worker = createRunWorker({ urlPolicy });

// Express 5 passes startup errors, such as a port already in use, to this callback.
const server = createApp({ urlPolicy, clientDir }).listen(env.PORT, env.HOST, (error) => {
  if (error) throw error;
  console.log(`API listening on http://${env.HOST}:${env.PORT} (${env.NODE_ENV})`);
});

// Ctrl+C and a normal stop: take no new work, let the current run finish within
// the grace period, then exit. A second signal exits at once.
let stopping = false;
async function shutDown() {
  if (stopping) process.exit(1);
  stopping = true;
  console.log('Stopping');
  server.close();
  const finished = await worker.stop();
  if (!finished) console.log('A test run was interrupted. It is closed after the next start');
  await mongoose.disconnect();
  process.exit(0);
}
process.on('SIGINT', shutDown);
process.on('SIGTERM', shutDown);

// Listen first: /api/health can then report a database outage instead of being unreachable.
await connectDatabase(env.MONGODB_URI);

try {
  await buildIndexes();
  console.log('Database ready');
} catch (error) {
  console.error(`Could not build the database indexes: ${error.message}`);
  process.exit(1);
}

if (!stopping) worker.start();
