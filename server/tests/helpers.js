import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { buildIndexes, connectDatabase } from '../src/config/db.js';

// Starts a private MongoDB for one test file and returns a function that stops it.
export async function startTestDatabase() {
  const mongo = await MongoMemoryServer.create();
  await connectDatabase(mongo.getUri('hookbench-test'));
  await buildIndexes();

  return async function stop() {
    await mongoose.disconnect();
    await mongo.stop();
  };
}

let nextUser = 1;

// Registers a new user and returns the user, the token and a request header.
export async function registerUser(request, overrides = {}) {
  const credentials = {
    name: 'Test User',
    email: `user${nextUser++}@example.com`,
    password: 'correct horse',
    ...overrides,
  };
  const response = await request.post('/api/auth/register').send(credentials);
  if (response.status !== 201) throw new Error(`Register failed: ${response.text}`);

  const { user, token } = response.body;
  return { user, token, credentials, auth: { Authorization: `Bearer ${token}` } };
}

// Starts an HTTP server on a free local port.
export async function startServer(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    close() {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
