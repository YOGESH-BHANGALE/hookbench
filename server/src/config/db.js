import { setTimeout as delay } from 'node:timers/promises';
import mongoose from 'mongoose';

const SERVER_SELECTION_TIMEOUT_MS = 5000;
const RETRY_DELAY_MS = 5000;

// Mongoose reconnects by itself after a dropped connection, but it does not
// retry a failed first connection, so keep trying until MongoDB is reachable.
export async function connectDatabase(uri) {
  for (;;) {
    try {
      await mongoose.connect(uri, {
        serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS,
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

// One of: disconnected, connected, connecting, disconnecting.
export function getDatabaseStatus() {
  return mongoose.STATES[mongoose.connection.readyState];
}
