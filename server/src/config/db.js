import { setTimeout as delay } from 'node:timers/promises';
import mongoose from 'mongoose';
import '../models/index.js';

const SERVER_SELECTION_TIMEOUT_MS = 5000;
const RETRY_DELAY_MS = 5000;

let indexesReady = false;

// Mongoose reconnects by itself after a dropped connection, but it does not
// retry a failed first connection, so keep trying until MongoDB is reachable.
export async function connectDatabase(uri) {
  for (;;) {
    try {
      await mongoose.connect(uri, {
        serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS,
        // buildIndexes() does this explicitly, so the app can wait for it.
        autoIndex: false,
      });
      console.log('MongoDB connected');
      return;
    } catch (error) {
      console.error(
        `MongoDB connection failed: ${error.message}. Retrying in ${RETRY_DELAY_MS / 1000}s.`,
      );
      await delay(RETRY_DELAY_MS);
    }
  }
}

// Unique indexes must exist before the first write. Otherwise two identical
// emails could be saved, and the index could then never be built.
export async function buildIndexes() {
  await Promise.all(Object.values(mongoose.models).map((model) => model.createIndexes()));
  indexesReady = true;
}

export function isDatabaseReady() {
  return indexesReady && mongoose.connection.readyState === mongoose.STATES.connected;
}

// One of: disconnected, connected, connecting, disconnecting.
export function getDatabaseStatus() {
  return mongoose.STATES[mongoose.connection.readyState];
}
