import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { connectDatabase } from '../src/config/db.js';

describe('GET /api/health', () => {
  const app = createApp();

  it('returns 503 when MongoDB is not connected', async () => {
    const response = await request(app).get('/api/health');

    assert.equal(response.status, 503);
    assert.equal(response.body.status, 'degraded');
    assert.equal(response.body.database, 'disconnected');
  });

  describe('with a MongoDB connection', () => {
    let mongo;

    before(async () => {
      mongo = await MongoMemoryServer.create();
      await connectDatabase(mongo.getUri());
    });

    after(async () => {
      await mongoose.disconnect();
      await mongo?.stop();
    });

    it('returns 200', async () => {
      const response = await request(app).get('/api/health');

      assert.equal(response.status, 200);
      assert.equal(response.body.status, 'ok');
      assert.equal(response.body.database, 'connected');
      assert.equal(typeof response.body.uptimeSeconds, 'number');
    });
  });
});
