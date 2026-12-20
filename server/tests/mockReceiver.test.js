import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createMockReceiver } from '../scripts/mock-receiver.js';
import { startServer } from './helpers.js';

const SECRET = 'mock-test-secret';

describe('mock receiver', () => {
  let receiver;

  const post = (route, { body = '{}', headers = {} } = {}) =>
    fetch(receiver.origin + route, { method: 'POST', body, headers });
  const withEvent = (id) => ({ headers: { 'X-HookBench-Event-Id': id } });

  before(async () => {
    receiver = await startServer(createMockReceiver({ secret: SECRET }));
  });
  after(() => receiver.close());

  it('accepts a valid signature and reports repeated events', async () => {
    const body = '{"a":1}';
    const digest = createHmac('sha256', SECRET).update(body).digest('hex');
    const headers = { 'X-HookBench-Signature': `sha256=${digest}`, 'X-HookBench-Event-Id': 'e1' };

    const first = await post('/webhook', { body, headers });
    const second = await post('/webhook', { body, headers });

    assert.equal(first.status, 200);
    assert.equal((await first.json()).duplicate, false);
    assert.equal((await second.json()).duplicate, true);
    assert.equal((await post('/webhook', { body: '{"a":2}', headers })).status, 401);
  });

  it('answers 401 to missing, short and malformed signatures and keeps running', async () => {
    for (const value of ['', 'sha256=', 'sha256=abcd', `sha256=${'z'.repeat(64)}`, 'a'.repeat(64)]) {
      const response = await post('/webhook', { headers: { 'X-HookBench-Signature': value } });
      assert.equal(response.status, 401, value);
    }
    assert.equal((await post('/webhook')).status, 401);
    assert.equal((await post('/ok')).status, 200);
  });

  it('gives fixed answers', async () => {
    assert.equal((await post('/unauthorized')).status, 401);
    assert.equal((await post('/error')).status, 500);
    assert.equal((await post('/nothing')).status, 404);
  });

  it('fails the first attempts of each event, five at most', async () => {
    const statuses = async (route, id, count) => {
      const list = [];
      for (let n = 0; n < count; n += 1) list.push((await post(route, withEvent(id))).status);
      return list;
    };

    assert.deepEqual(await statuses('/flaky?failures=2', 'a', 3), [503, 503, 200]);
    assert.deepEqual(await statuses('/flaky?failures=0', 'b', 1), [200]);
    const capped = await statuses('/flaky?failures=99', 'c', 6);
    assert.deepEqual(capped, [503, 503, 503, 503, 503, 200]);
  });

  it('can leave the first attempts without an answer', async () => {
    const attempt = () =>
      fetch(`${receiver.origin}/flaky?failures=1&mode=timeout`, {
        method: 'POST',
        signal: AbortSignal.timeout(150),
        ...withEvent('silent'),
      });

    await assert.rejects(attempt(), { name: 'TimeoutError' });
    assert.equal((await attempt()).status, 200);
  });

  it('survives an invalid address', async () => {
    const { port } = new URL(receiver.origin);
    const status = await new Promise((resolve, reject) => {
      const request = http.request({ port, host: '127.0.0.1', method: 'POST', path: '//' });
      request.setTimeout(2000, () => request.destroy(new Error('no answer')));
      request.on('response', (response) => resolve(response.statusCode)).on('error', reject).end();
    });

    assert.equal(status, 400);
    assert.equal((await post('/ok')).status, 200);
  });

  it('answers slowly when asked', async () => {
    const started = performance.now();
    const response = await post('/slow?ms=150');

    assert.equal(response.status, 200);
    assert.ok(performance.now() - started >= 140);
  });

  it('refuses a body over 256 KB', async () => {
    assert.equal((await post('/ok', { body: 'a'.repeat(256 * 1024) })).status, 200);
    const refused = await post('/ok', { body: 'a'.repeat(300 * 1024) }).catch(() => null);
    // The connection may close before the client has read the answer.
    if (refused) assert.equal(refused.status, 413);
    assert.equal((await post('/ok')).status, 200);
  });

  it('forgets the oldest of more than 1,000 events', async () => {
    await post('/flaky?failures=1', withEvent('oldest'));
    for (let n = 0; n < 1000; n += 50) {
      await Promise.all(
        Array.from({ length: 50 }, (_, i) => post('/flaky?failures=1', withEvent(`e${n + i}`))),
      );
    }
    // Remembered events would answer 200 on their second attempt.
    assert.equal((await post('/flaky?failures=1', withEvent('oldest'))).status, 503);
    assert.equal((await post('/flaky?failures=1', withEvent('e999'))).status, 200);
  });
});
