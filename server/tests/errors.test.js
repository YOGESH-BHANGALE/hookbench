import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { after, before, describe, it, mock } from 'node:test';
import express from 'express';
import supertest from 'supertest';
import { createApp } from '../src/app.js';
import { errorHandler } from '../src/middleware/errors.js';
import { User } from '../src/models/index.js';
import { describeError } from '../src/utils/describeError.js';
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

describe('describeError', () => {
  it('names the error code only if there is one', () => {
    const withCode = Object.assign(new Error('x'), { code: 'EBROKEN' });
    assert.match(describeError(withCode), /^Error \(EBROKEN\)\n/);
    assert.match(describeError(new TypeError('x')), /^TypeError\n/);
    assert.equal(describeError(undefined), 'Error');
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

    // Also when the app serves the client, which answers all other addresses.
    const withClient = supertest(createApp({ clientDir: import.meta.dirname }));
    for (const app of [request, withClient]) {
      const unknown = await app.get('/api/nope');
      assert.equal(unknown.status, 404);
      assert.deepEqual(unknown.body, { error: 'Not found' });
    }
  });

  it('tells browsers not to keep any API answer', async () => {
    for (const path of ['/api/health', '/api/auth/me', '/api/nope']) {
      assert.equal((await request.get(path)).headers['cache-control'], 'no-store', path);
    }
  });

  it('hides an unexpected error and logs where it happened, but not its message', async () => {
    const { auth } = await registerUser(request);
    const log = mock.method(console, 'error', () => {});
    const broken = mock.method(User, 'findById', () => {
      throw Object.assign(new Error('secret internal\n    at detail'), {
        code: 'EBROKEN',
        cause: new Error('secret cause'),
      });
    });

    const response = await request.get('/api/auth/me').set(auth);
    broken.mock.restore();
    log.mock.restore();

    assert.equal(response.status, 500);
    assert.deepEqual(response.body, { error: 'Internal server error' });
    const logged = log.mock.calls[0].arguments.map(String).join(' ');
    assert.match(logged, /GET \/api\/auth\/me failed: Error \(EBROKEN\)\n\s+at .+errors\.test\.js/);
    assert.doesNotMatch(logged, /secret|detail/);
  });

  it('logs safely even if the response has already started', async () => {
    const app = express();
    // Express itself logs errors, except in its test mode.
    app.set('env', 'development');
    app.get('/', (req, res, next) => {
      res.write('partial');
      next(new Error('secret internal detail'));
    });
    app.use(errorHandler);
    const log = mock.method(console, 'error', () => {});

    await assert.rejects(supertest(app).get('/'));
    log.mock.restore();

    assert.equal(log.mock.callCount(), 1);
    assert.doesNotMatch(String(log.mock.calls[0].arguments), /secret/);
  });

  it('sends security headers and hides the framework', async () => {
    const { headers } = await request.get('/api/health');

    assert.equal(headers['x-content-type-options'], 'nosniff');
    assert.equal(headers['x-powered-by'], undefined);
  });
});

describe('server configuration', () => {
  function start(overrides) {
    return spawnSync(
      process.execPath,
      [path.resolve(import.meta.dirname, '../src/server.js')],
      { env: { ...process.env, ...overrides }, encoding: 'utf8', timeout: 20_000 },
    );
  }

  function assertRefused(overrides, message) {
    const result = start(overrides);
    assert.equal(result.status, 1, JSON.stringify(overrides));
    assert.match(result.stderr, message);
    return result.stderr;
  }

  it('refuses to start without a strong JWT_SECRET and does not print it', () => {
    for (const JWT_SECRET of ['', 'too-short-key']) {
      const output = assertRefused({ JWT_SECRET }, /JWT_SECRET: must be at least 32 characters/);
      assert.doesNotMatch(output, /too-short-key/);
    }
  });

  it('refuses to start without a complete ENCRYPTION_KEY and does not print it', () => {
    // The last key has one wrong character. Node alone would accept it as 10 bytes.
    const keys = ['', 'cd'.repeat(16), 'cd'.repeat(32).slice(1), `${'cd'.repeat(10)}zz${'cd'.repeat(21)}`];
    for (const ENCRYPTION_KEY of keys) {
      const output = assertRefused(
        { ENCRYPTION_KEY },
        /ENCRYPTION_KEY: must be exactly 64 hexadecimal characters/,
      );
      assert.doesNotMatch(output, /cdcd/);
    }
  });

  it('refuses an unsafe DEV_ALLOWED_TARGET_ORIGIN', () => {
    const DEV_ALLOWED_TARGET_ORIGIN = 'http://127.0.0.1:4000';
    assertRefused({ DEV_ALLOWED_TARGET_ORIGIN, NODE_ENV: 'production' }, /in production/);
    assertRefused({ DEV_ALLOWED_TARGET_ORIGIN, HOST: '0.0.0.0' }, /HOST is a loopback address/);

    for (const origin of [
      'http://localhost:4000',
      'https://127.0.0.1:4000',
      'http://192.168.1.5:4000',
      'http://127.0.0.1',
      'http://127.0.0.1:4000/path',
    ]) {
      assertRefused({ DEV_ALLOWED_TARGET_ORIGIN: origin }, /must look like/);
    }

    const MONGODB_URI = 'mongodb://user:pass@127.0.0.1:4100,127.0.0.1:4200/db';
    for (const port of [4000, 4100, 4200, 27017]) {
      const output = assertRefused(
        { DEV_ALLOWED_TARGET_ORIGIN: `http://127.0.0.1:${port}`, PORT: '4000', MONGODB_URI },
        /must not use the port of HookBench or MongoDB/,
      );
      assert.doesNotMatch(output, /user|pass/);
    }
  });

  it('refuses an invalid TRUSTED_PROXIES', () => {
    for (const TRUSTED_PROXIES of ['true', '-1', '1.5']) {
      assertRefused({ TRUSTED_PROXIES }, /TRUSTED_PROXIES/);
    }
  });

  it('refuses to start in production without the built client', () => {
    const env = { NODE_ENV: 'production', CLIENT_DIR: path.join(import.meta.dirname, 'nowhere') };
    assertRefused(env, /Run "npm run build" first/);
  });

  it('refuses an invalid BLOCKED_TARGET_RANGES', () => {
    assertRefused({ BLOCKED_TARGET_RANGES: '203.0.113.0/24, nonsense' }, /BLOCKED_TARGET_RANGES/);
    assertRefused({ BLOCKED_TARGET_RANGES: '::ffff:0:0/90' }, /BLOCKED_TARGET_RANGES/);
  });
});
