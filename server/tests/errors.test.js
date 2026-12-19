import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { after, before, describe, it, mock } from 'node:test';
import supertest from 'supertest';
import { createApp } from '../src/app.js';
import { User } from '../src/models/index.js';
import { registerUser, startTestDatabase } from './helpers.js';

const request = supertest(createApp({ authRateLimit: 1000 }));

describe('without a database', () => {
  it('answers 503 at once, while health still responds', async () => {
    const started = Date.now();
    const response = await request.get('/api/projects');

    assert.equal(response.status, 503);
    assert.deepEqual(response.body, { error: 'Database unavailable' });
    assert.ok(Date.now() - started < 1000);
    assert.equal((await request.get('/api/health')).body.status, 'degraded');
  });
});

describe('error responses', () => {
  let stopDatabase;

  before(async () => {
    stopDatabase = await startTestDatabase();
  });
  after(() => stopDatabase?.());

  it('returns JSON for malformed JSON, oversized bodies and unknown routes', async () => {
    const post = (body) =>
      request.post('/api/auth/login').set('Content-Type', 'application/json').send(body);

    const malformed = await post('{"email":');
    assert.equal(malformed.status, 400);
    assert.deepEqual(malformed.body, { error: 'Malformed JSON' });

    const oversized = await post(JSON.stringify({ email: 'a'.repeat(101 * 1024) }));
    assert.equal(oversized.status, 413);
    assert.deepEqual(oversized.body, { error: 'Request body is too large' });

    const unknown = await request.get('/api/nope');
    assert.equal(unknown.status, 404);
    assert.deepEqual(unknown.body, { error: 'Not found' });
  });

  it('logs an unexpected error but does not reveal it', async () => {
    const { auth } = await registerUser(request);
    const log = mock.method(console, 'error', () => {});
    const broken = mock.method(User, 'findById', () => {
      throw new Error('secret internal detail');
    });

    const response = await request.get('/api/auth/me').set(auth);
    broken.mock.restore();
    log.mock.restore();

    assert.equal(response.status, 500);
    assert.deepEqual(response.body, { error: 'Internal server error' });
    assert.match(String(log.mock.calls[0].arguments[1]), /secret internal detail/);
  });

  it('sends security headers and hides the framework', async () => {
    const { headers } = await request.get('/api/health');

    assert.equal(headers['x-content-type-options'], 'nosniff');
    assert.equal(headers['x-powered-by'], undefined);
  });
});

describe('server configuration', () => {
  it('refuses to start without a strong JWT_SECRET and does not print it', () => {
    for (const JWT_SECRET of ['', 'too-short-key']) {
      const result = spawnSync(
        process.execPath,
        [path.resolve(import.meta.dirname, '../src/server.js')],
        { env: { ...process.env, JWT_SECRET }, encoding: 'utf8', timeout: 20_000 },
      );

      assert.equal(result.status, 1);
      assert.match(result.stderr, /JWT_SECRET: must be at least 32 characters/);
      assert.doesNotMatch(result.stderr, /too-short-key/);
    }
  });
});
