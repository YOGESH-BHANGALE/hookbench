import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import mongoose from 'mongoose';
import supertest from 'supertest';
import { createMockReceiver } from '../scripts/mock-receiver.js';
import { createApp } from '../src/app.js';
import {
  DeliveryAttempt,
  Project,
  TestCaseResult,
  TestRun,
  TestSuite,
  WebhookEndpoint,
} from '../src/models/index.js';
import { claimNextRun, closeRun, recoverLostRuns } from '../src/services/run.service.js';
import { executeRun } from '../src/services/runExecutor.js';
import { createUrlPolicy } from '../src/utils/safeUrl.js';
import { createRunWorker } from '../src/workers/runWorker.js';
import { registerUser, startServer, startTestDatabase } from './helpers.js';

const SECRET = 'run-test-secret';
const MASK = '••••••';
const NO_LIMITS = {
  urlSavesPerUser: 1000,
  runsPerUser: 1000,
  runsPerEndpoint: 1000,
  runsPerDestination: 1000,
};
const newId = () => new mongoose.Types.ObjectId().toString();
const event = (payloadJson = '{"id":1}') => ({ eventType: 'order.paid', payloadJson });

const scenario = (type, overrides) => ({
  name: type,
  type,
  events:
    type === 'out_of_order'
      ? [event('{"n":1}'), event('{"n":2}'), event('{"n":3}')]
      : [event()],
  ...(type === 'timeout' && { expectedOutcome: 'timeout' }),
  ...(type === 'retry' && { retryDelaysMs: [20, 20] }),
  timeoutMs: 1000,
  ...overrides,
});

describe('test runs', () => {
  let stopDatabase;
  let receiver;
  let requests;
  let handlers;
  let names;
  let policy;
  let request;
  let worker;
  let alice;
  let bob;
  let project;

  // ---------- Helpers

  const get = (path, user = alice) => request.get(`/api${path}`).set(user.auth);
  async function post(path, body, user = alice) {
    return request.post(`/api${path}`).set(user.auth).send(body);
  }

  async function createEndpoint(route, overrides, user = alice, projectId = project.id) {
    const response = await post(
      `/projects/${projectId}/endpoints`,
      {
        name: 'Receiver',
        url: route.startsWith('http') ? route : receiver.origin + route,
        authorisationConfirmed: true,
        signingSecret: SECRET,
        timeoutMs: 1000,
        ...overrides,
      },
      user,
    );
    assert.equal(response.status, 201, response.text);
    return response.body.endpoint;
  }

  async function createSuite(endpoint, scenarios, user = alice) {
    const response = await post(
      `/projects/${endpoint.projectId}/suites`,
      { name: 'Suite', endpointId: endpoint.id, scenarios },
      user,
    );
    assert.equal(response.status, 201, response.text);
    return response.body.suite;
  }

  async function queueRun(suite, user = alice) {
    const response = await post(`/suites/${suite.id}/runs`, undefined, user);
    assert.equal(response.status, 202, response.text);
    return response.body.run;
  }

  // Everything the API shows about a run.
  async function report(runId) {
    const { body } = await get(`/runs/${runId}`);
    const { cases } = (await get(`/runs/${runId}/cases`)).body;
    const attempts = [];
    for (const { id } of cases) attempts.push((await get(`/cases/${id}/attempts`)).body.attempts);
    return { run: body.run, cases, attempts };
  }

  async function execute(route, scenarios, overrides) {
    const endpoint = await createEndpoint(route, overrides);
    const suite = await createSuite(endpoint, [scenarios].flat());
    const run = await queueRun(suite);
    assert.equal(await worker.runOnce(), true);
    return { endpoint, suite, ...(await report(run.id)) };
  }

  // Runs one scenario and returns [status, reason].
  async function verdict(route, testScenario, overrides) {
    const { cases, attempts } = await execute(route, testScenario, overrides);
    const [{ status, reason, checks }] = cases;
    return { result: [status, reason], checks, attempts: attempts[0] };
  }

  const reply =
    (status, body = '', headers = {}) =>
    (req, res) =>
      res.writeHead(status, headers).end(body);

  // Counts the calls per event and passes the count to the handler.
  function counting(handler) {
    const counts = new Map();
    return (req, res) => {
      const id = req.headers['x-hookbench-event-id'];
      counts.set(id, (counts.get(id) ?? 0) + 1);
      handler(req, res, counts.get(id));
    };
  }

  before(async () => {
    stopDatabase = await startTestDatabase();
    const standard = createMockReceiver({ secret: SECRET });
    receiver = await startServer(
      http.createServer((req, res) => {
        const chunks = [];
        req.on('data', (chunk) => chunks.push(chunk));
        req.on('end', () => {
          requests.push({
            url: req.url,
            headers: req.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
        const handler = handlers[req.url.split('?')[0]];
        if (handler) req.on('end', () => handler(req, res));
        else standard.emit('request', req, res);
      }),
    );
    policy = createUrlPolicy({
      allowedOrigin: receiver.origin,
      blockedRanges: [],
      ownAddresses: () => [],
      resolve: async (hostname) => names[hostname] ?? [],
    });
    request = supertest(createApp({ authRateLimit: 1000, urlPolicy: policy, limits: NO_LIMITS }));
    worker = createRunWorker({ urlPolicy: policy, pollMs: 10 });
    names = {};
    alice = await registerUser(request);
    bob = await registerUser(request);
  });
  after(async () => {
    await receiver?.close();
    await stopDatabase?.();
  });

  beforeEach(async () => {
    requests = [];
    handlers = {};
    names = {};
    const models = [Project, WebhookEndpoint, TestSuite, TestRun, TestCaseResult, DeliveryAttempt];
    await Promise.all(models.map((model) => model.deleteMany()));
    project = (await post('/projects', { name: 'Project' })).body.project;
  });

  // ---------- Tests

  it('runs every scenario type against the mock receiver', async () => {
    const { run, cases, attempts } = await execute('/webhook', [
      scenario('valid'),
      scenario('invalid_signature'),
      scenario('missing_signature'),
      scenario('duplicate', { duplicateCount: 3 }),
      scenario('out_of_order'),
    ]);

    assert.equal(run.status, 'passed');
    assert.deepEqual(run.summary, { total: 5, passed: 5, failed: 0, inconclusive: 0 });
    assert.deepEqual(cases.map(({ status }) => status), Array(5).fill('passed'));
    assert.deepEqual(cases.map(({ position }) => position), [0, 1, 2, 3, 4]);
    assert.deepEqual(attempts.map((list) => list.length), [1, 1, 1, 3, 3]);
    assert.deepEqual(attempts[1].map(({ response }) => response.status), [401]);
    assert.deepEqual(attempts[2].map(({ response }) => response.status), [401]);
  });

  describe('what is sent', () => {
    it('sends every payload byte for byte with a matching signature', async () => {
      const payloads = [
        '{"data":{},"n":null}',
        '{}',
        '{"b":1,"2":"x","1":"y"}',
        '{"id":12345678901234567890}',
        '{ "amount" : 10.00 }\n',
        '{"__proto__":{"a":1},"b":2}',
        '{"name":"नमस्ते 😀"}',
      ];
      await execute(
        '/ok',
        payloads.map((payload) => scenario('valid', { events: [event(payload)] })),
      );

      assert.deepEqual(requests.map(({ body }) => body).sort(), [...payloads].sort());
      for (const { body, headers } of requests) {
        const digest = createHmac('sha256', SECRET).update(body).digest('hex');
        assert.equal(headers['x-hookbench-signature'], `sha256=${digest}`);
        assert.equal(headers['x-hookbench-event-type'], 'order.paid');
      }
    });

    it('uses the configured signature header in every signature scenario', async () => {
      await execute(
        '/ok',
        [scenario('valid'), scenario('invalid_signature'), scenario('missing_signature')],
        { signatureHeader: 'X-Custom-Signature' },
      );

      const digest = createHmac('sha256', SECRET).update('{"id":1}').digest('hex');
      const sent = requests.map(({ headers }) => headers['x-custom-signature']);
      assert.ok(requests.every(({ headers }) => !('x-hookbench-signature' in headers)));
      assert.equal(sent.filter((value) => value === undefined).length, 1);
      assert.equal(sent.filter((value) => value === `sha256=${digest}`).length, 1);
      const wrong = sent.find((value) => value && value !== `sha256=${digest}`);
      assert.match(wrong, /^sha256=[0-9a-f]{64}$/);
    });

    it('repeats a duplicate with the same event ID and a new delivery ID', async () => {
      const { attempts } = await execute('/ok', scenario('duplicate', { duplicateCount: 3 }));

      const ids = (header) => new Set(requests.map(({ headers }) => headers[header]));
      assert.equal(requests.length, 3);
      assert.equal(ids('x-hookbench-event-id').size, 1);
      assert.equal(ids('x-hookbench-delivery-id').size, 3);
      assert.equal(new Set(requests.map(({ body }) => body)).size, 1);
      assert.deepEqual(attempts[0].map(({ deliveryIndex }) => deliveryIndex), [0, 1, 2]);
    });

    it('sends events in the chosen order, one after another', async () => {
      let open = 0;
      handlers['/order'] = (req, res) => {
        open += 1;
        assert.equal(open, 1, 'the previous request has finished');
        setTimeout(() => {
          open -= 1;
          res.end();
        }, 30);
      };
      const { attempts } = await execute('/order', scenario('out_of_order', { sequenceOrder: [2, 3, 1] }));

      assert.deepEqual(requests.map(({ body }) => body), ['{"n":2}', '{"n":3}', '{"n":1}']);
      const sequence = requests.map(({ headers }) => headers['x-hookbench-sequence']);
      assert.deepEqual(sequence, ['2', '3', '1']);
      assert.deepEqual(attempts[0].map((attempt) => attempt.sequence), [2, 3, 1]);
      const eventIds = requests.map(({ headers }) => headers['x-hookbench-event-id']);
      assert.equal(new Set(eventIds).size, 3);
    });

    it('sends at most 5 requests at once and leaves out disabled scenarios', async () => {
      let open = 0;
      let most = 0;
      handlers['/slowly'] = (req, res) => {
        open += 1;
        most = Math.max(most, open);
        setTimeout(() => {
          open -= 1;
          res.end();
        }, 50);
      };
      const { run } = await execute('/slowly', [
        ...Array(8).fill(scenario('valid')),
        scenario('valid', { enabled: false }),
      ]);

      assert.equal(most, 5);
      assert.equal(requests.length, 8);
      assert.equal(run.summary.total, 8);
    });
  });

  describe('results', () => {
    it('compares the status with the scenario, or else with the endpoint', async () => {
      handlers['/204'] = reply(204);
      const wide = { expectedStatus: { min: 200, max: 500 } };

      const cases = [
        ['/ok', {}, undefined, 'passed'],
        ['/error', {}, undefined, 'failed'],
        ['/error', {}, wide, 'passed'],
        ['/error', { expectedStatuses: [{ min: 200, max: 200 }] }, wide, 'failed'],
        ['/204', { expectedStatuses: [{ min: 204, max: 204 }] }, undefined, 'passed'],
      ];
      for (const [route, overrides, endpoint, expected] of cases) {
        const { result } = await verdict(route, scenario('valid', overrides), endpoint);
        assert.equal(result[0], expected, `${route} ${JSON.stringify(overrides)}`);
      }
      const { checks } = await verdict('/error', scenario('valid'));
      assert.deepEqual(checks, [
        { name: 'Status', passed: false, expected: '200-299', actual: '500' },
      ]);
    });

    it('compares each delivery with its own expected status', async () => {
      handlers['/once'] = counting((req, res, count) => res.writeHead(count === 1 ? 200 : 409).end());
      const ok = { min: 200, max: 299 };
      const conflict = { min: 409, max: 409 };

      const separate = scenario('duplicate', { expectedStatuses: [ok, conflict] });
      assert.equal((await verdict('/once', separate)).result[0], 'passed');

      const { result, checks } = await verdict('/once', scenario('duplicate'));
      assert.deepEqual(result, ['failed', 'unexpected_response']);
      assert.deepEqual(checks.map(({ name, passed }) => [name, passed]), [
        ['Delivery 1: Status', true],
        ['Delivery 2: Status', false],
      ]);
    });

    it('checks latency, headers and JSON values', async () => {
      handlers['/json'] = reply(
        200,
        '{"ok":true,"n":1,"none":null,"data":{"items":[{"id":"a"}]}}',
        { 'X-Reply': 'yes' },
      );
      handlers['/text'] = reply(200, 'plain');
      const json = (path, expected) => ({ type: 'json_path_equals', path, expected });
      const header = (path, expected) => ({ type: 'header_equals', path, expected });

      const table = [
        [json('ok', 'true'), true, 'true'],
        [json('n', '1'), true, '1'],
        [json('n', '"1"'), false, '1'],
        [json('none', 'null'), true, 'null'],
        [json('data.items[0].id', '"a"'), true, '"a"'],
        [json('data.items[1].id', '"a"'), false, 'missing'],
        [json('__proto__.__proto__', 'null'), false, 'missing'],
        [json('data', '"a"'), false, '{"items":[{"id":"a"}]}'],
        [header('x-reply', 'yes'), true, 'yes'],
        [header('X-Reply', 'no'), false, 'yes'],
        [header('X-Other', 'yes'), false, 'missing'],
      ];
      const { checks } = await verdict(
        '/json',
        // Two scenarios would be needed for more than 10 checks.
        scenario('valid', { assertions: table.slice(0, 10).map(([assertion]) => assertion) }),
      );
      for (const [n, [assertion, passed, actual]] of table.slice(0, 10).entries()) {
        const { passed: wasPassed, actual: wasActual } = checks[n + 1];
        assert.deepEqual([wasPassed, wasActual], [passed, actual], JSON.stringify(assertion));
      }
      const missing = await verdict('/json', scenario('valid', { assertions: [table[10][0]] }));
      assert.equal(missing.checks[1].actual, 'missing');

      const text = await verdict('/text', scenario('valid', { assertions: [json('ok', 'true')] }));
      assert.equal(text.checks[1].actual, 'response is not JSON');

      const fast = { type: 'max_latency', expected: '900' };
      const slow = { type: 'max_latency', expected: '50' };
      const delayed = (assertion) =>
        verdict('/slow?ms=200', scenario('valid', { assertions: [assertion] }));
      assert.equal((await delayed(fast)).result[0], 'passed');
      assert.equal((await delayed(slow)).result[0], 'failed');
    });

    it('cannot judge a JSON value in a response that is too large', async () => {
      handlers['/large'] = reply(200, JSON.stringify({ ok: true, fill: 'x'.repeat(40_000) }));
      const assertions = [{ type: 'json_path_equals', path: 'ok', expected: 'true' }];

      const { result, attempts } = await verdict('/large', scenario('valid', { assertions }));
      assert.deepEqual(result, ['inconclusive', 'response_too_large']);
      assert.equal(attempts[0].response.truncated, true);
      assert.equal(attempts[0].response.body.length, 8 * 1024);

      // A wrong status is a failure whatever the body contains.
      const wrong = scenario('valid', { assertions, expectedStatuses: [{ min: 400, max: 400 }] });
      assert.equal((await verdict('/large', wrong)).result[0], 'failed');
    });

    it('records a redirect as the response and does not follow it', async () => {
      handlers['/move'] = reply(302, '', { Location: `${receiver.origin}/ok?token=SENTINEL` });

      const { result, attempts } = await verdict('/move', scenario('valid'));

      assert.equal(result[0], 'failed');
      assert.equal(requests.length, 1);
      const location = attempts[0].response.headers.find(({ name }) => name === 'location');
      assert.equal(location.value, receiver.origin);
    });

    it('treats an unexpected timeout as a failure', async () => {
      const stalled = (req, res) => res.writeHead(200).write('partial');
      handlers['/stall'] = stalled;

      for (const route of ['/slow?ms=5000', '/stall']) {
        const { result, checks, attempts } = await verdict(route, scenario('valid'));
        assert.deepEqual(result, ['failed', 'timeout'], route);
        assert.deepEqual(checks[0].actual, 'timeout', route);
        assert.equal(attempts[0].outcome, 'timeout', route);
        assert.equal(attempts[0].response, null, route);
      }
    });

    it('is inconclusive when the receiver cannot be reached', async () => {
      const closed = await startServer(http.createServer());
      await closed.close();
      const closedPolicy = createUrlPolicy({ allowedOrigin: closed.origin });
      const local = supertest(
        createApp({ authRateLimit: 1000, urlPolicy: closedPolicy, limits: NO_LIMITS }),
      );
      const created = await local
        .post(`/api/projects/${project.id}/endpoints`)
        .set(alice.auth)
        .send({ name: 'Closed', url: `${closed.origin}/`, authorisationConfirmed: true });
      await queueRun(await createSuite(created.body.endpoint, [scenario('valid'), scenario('timeout')]));
      await createRunWorker({ urlPolicy: closedPolicy }).runOnce();
      const refused = await TestCaseResult.find().sort({ position: 1 });
      for (const { status, reason } of refused) {
        assert.deepEqual([status, reason], ['inconclusive', 'connection_refused']);
      }

      // A name that has disappeared and one that has become private look the same.
      const { port } = new URL(receiver.origin);
      for (const [host, later] of [
        ['gone.example', []],
        ['private.example', ['127.0.0.1']],
      ]) {
        names[host] = ['93.184.215.14'];
        const endpoint = await createEndpoint(`https://${host}:${port}/`);
        const suite = await createSuite(endpoint, [
          scenario('valid'),
          scenario('retry'),
          scenario('timeout'),
        ]);
        names[host] = later;
        const { id } = await queueRun(suite);
        await worker.runOnce();

        const { run, cases, attempts } = await report(id);
        assert.equal(run.status, 'inconclusive', host);
        for (const [n, { status, reason }] of cases.entries()) {
          assert.deepEqual([status, reason], ['inconclusive', 'destination_unavailable'], host);
          assert.equal(attempts[n].length, 1, host);
          assert.equal(attempts[n][0].errorCode, 'DESTINATION_UNAVAILABLE', host);
        }
      }
      assert.equal(requests.length, 0);
    });

    it('judges timeout scenarios by what was expected', async () => {
      const expects = (expectedOutcome) => scenario('timeout', { expectedOutcome });
      const slow = '/slow?ms=5000';

      assert.deepEqual((await verdict(slow, expects('timeout'))).result, ['passed', undefined]);
      assert.deepEqual((await verdict(slow, expects('response'))).result, ['failed', 'timeout']);
      assert.deepEqual((await verdict('/ok', expects('timeout'))).result, [
        'failed',
        'response_received',
      ]);
      assert.deepEqual((await verdict('/ok', expects('response'))).result, ['passed', undefined]);
      assert.equal((await verdict('/error', expects('response'))).result[0], 'failed');
    });

    it('does not count a timeout without a connection as a slow receiver', async (t) => {
      // Accepts the connection but never completes the secure handshake, so
      // nothing can be delivered.
      const sockets = [];
      const mute = net.createServer((socket) => sockets.push(socket.on('error', () => {})));
      await new Promise((resolve) => mute.listen(0, '127.0.0.1', resolve));
      t.after(() => {
        for (const socket of sockets) socket.destroy();
        mute.close();
      });

      names['tls.example'] = ['93.184.215.14'];
      const endpoint = await createEndpoint(`https://tls.example:${mute.address().port}/`);
      const suite = await createSuite(endpoint, [
        scenario('timeout'),
        scenario('timeout', { expectedOutcome: 'response' }),
      ]);
      const { id } = await queueRun(suite);
      const toMute = {
        ...policy,
        lookup: (name, options, done) => done(null, [{ address: '127.0.0.1', family: 4 }]),
      };
      await createRunWorker({ urlPolicy: toMute }).runOnce();

      const { cases } = await report(id);
      assert.deepEqual(
        cases.map(({ status, reason }) => [status, reason]),
        [
          ['inconclusive', 'not_connected'],
          ['failed', 'timeout'],
        ],
      );
    });

    it('judges retry scenarios by whether the receiver recovered', async () => {
      handlers['/429'] = counting((req, res, count) => res.writeHead(count === 1 ? 429 : 200).end());
      handlers['/drop'] = counting((req, res, count) =>
        count === 1 ? req.socket.destroy() : res.end(),
      );
      handlers['/always-drop'] = (req) => req.socket.destroy();
      handlers['/400'] = reply(400);

      const table = [
        ['/flaky?failures=2', ['passed', undefined], 3],
        ['/flaky?failures=1', ['passed', undefined], 2],
        ['/flaky?failures=1&mode=timeout', ['passed', undefined], 2],
        ['/429', ['passed', undefined], 2],
        ['/drop', ['passed', undefined], 2],
        ['/ok', ['inconclusive', 'retry_not_exercised'], 1],
        ['/error', ['failed', 'retries_exhausted'], 3],
        ['/slow?ms=5000', ['failed', 'timeout'], 3],
        ['/400', ['failed', 'unexpected_response'], 1],
        ['/always-drop', ['inconclusive', 'connection_closed'], 3],
      ];
      for (const [route, expected, count] of table) {
        requests = [];
        const { result, attempts } = await verdict(route, scenario('retry'));
        assert.deepEqual(result, expected, route);
        assert.equal(attempts.length, count, route);
        assert.equal(requests.length, count, route);
      }
    });

    it('keeps the event, body and signature in a retry and checks only the last attempt', async () => {
      const { attempts, checks } = await verdict(
        '/flaky?failures=2',
        scenario('retry', {
          assertions: [{ type: 'json_path_equals', path: 'attempt', expected: '3' }],
        }),
      );

      const all = (header) => requests.map(({ headers }) => headers[header]);
      assert.equal(new Set(all('x-hookbench-event-id')).size, 1);
      assert.equal(new Set(all('x-hookbench-signature')).size, 1);
      assert.equal(new Set(requests.map(({ body }) => body)).size, 1);
      assert.equal(new Set(all('x-hookbench-delivery-id')).size, 3);
      assert.deepEqual(all('x-hookbench-attempt'), ['1', '2', '3']);
      assert.deepEqual(attempts.map(({ attemptNumber }) => attemptNumber), [1, 2, 3]);
      assert.deepEqual(checks.map(({ passed }) => passed), [true, true]);
    });

    it('waits between attempts as configured', async () => {
      const { attempts } = await verdict(
        '/flaky?failures=2',
        scenario('retry', { retryDelaysMs: [100, 300] }),
      );
      const times = attempts.map(({ sentAt }) => new Date(sentAt).getTime());
      assert.ok(times[1] - times[0] >= 95);
      assert.ok(times[2] - times[1] >= 295);
    });

    it('lets a failure outweigh an inconclusive case, and that a pass', async () => {
      const mixed = [scenario('valid'), scenario('retry')];
      const first = await execute('/ok', mixed);
      assert.equal(first.run.status, 'inconclusive');
      assert.deepEqual(first.run.summary, { total: 2, passed: 1, failed: 0, inconclusive: 1 });

      const failing = scenario('valid', { expectedStatuses: [{ min: 500, max: 500 }] });
      const second = await execute('/ok', [...mixed, failing]);
      assert.equal(second.run.status, 'failed');
      assert.deepEqual(second.run.summary, { total: 3, passed: 1, failed: 1, inconclusive: 1 });
    });
  });

  describe('secrets', () => {
    it('stores and shows none of them, wherever the receiver repeats them', async () => {
      const header = 'Bearer HEADERTOKEN/"x"';
      handlers['/hook/PATHTOKEN-LONG-ENOUGH'] = (req, res) => {
        const token = 'HEADERTOKEN/"x"';
        const signature = req.headers['x-hookbench-signature'];
        res.writeHead(302, {
          Location: `https://b.example/PATHTOKEN-LONG-ENOUGH?t=${encodeURIComponent(token)}`,
          'X-Echo': header,
          'Retry-After': 'HEADERTOKEN/"x"',
          'Set-Cookie': 'session=COOKIETOKEN',
        });
        res.end(
          JSON.stringify({
            all: req.headers,
            token,
            url: req.url,
            encoded: encodeURIComponent(token),
            signature,
            digest: signature.slice(7),
            secret: SECRET,
            fill: 'y'.repeat(7600),
            atTheCut: token.repeat(60),
          }),
        );
      };
      const json = (path) => ({ type: 'json_path_equals', path, expected: '"x"' });
      const { endpoint, run, attempts } = await execute(
        '/hook/PATHTOKEN-LONG-ENOUGH?token=QUERYTOKEN',
        scenario('valid', {
          events: [event('{"mine":"HEADERTOKEN/\\"x\\""}')],
          assertions: [
            json('token'),
            json('url'),
            json('encoded'),
            json('signature'),
            json('digest'),
            json('secret'),
            { type: 'header_equals', path: 'X-Echo', expected: header },
            { type: 'header_equals', path: 'Location', expected: 'x' },
          ],
        }),
        { headers: [{ name: 'Authorization', value: header }, { name: 'X-Flag', value: '1' }] },
      );

      const digest = requests[0].headers['x-hookbench-signature'].slice(7);
      const stored = JSON.stringify([
        await TestRun.find().select('+execution').lean(),
        await TestCaseResult.find().lean(),
        await DeliveryAttempt.find().lean(),
      ]);
      const shown = JSON.stringify(await report(run.id));
      // The expected value of one check contains the token too, because the user
      // typed it there. It may stay in the suite and in the run's copy of it.
      const copies = (await get(`/runs/${run.id}`)).body.run.scenarios;
      const typed = JSON.stringify(copies).match(/HEADERTOKEN/g).length;

      for (const text of [stored, shown]) {
        assert.doesNotMatch(text, /PATHTOKEN|QUERYTOKEN|COOKIETOKEN|run-test-secret/);
        assert.ok(!text.includes(digest));
        assert.equal(text.match(/HEADERTOKEN/g).length, typed);
      }

      const [{ request: sent, response }] = attempts[0];
      const value = (list, name) => list.find((item) => item.name.toLowerCase() === name)?.value;
      assert.equal(value(sent.headers, 'authorization'), MASK);
      assert.equal(value(sent.headers, 'x-flag'), MASK);
      assert.equal(value(sent.headers, 'x-hookbench-signature'), MASK);
      assert.equal(sent.body, '{"mine":"[redacted]"}');
      assert.equal(value(response.headers, 'location'), 'https://b.example');
      const names_ = response.headers.map(({ name }) => name).sort();
      assert.deepEqual(names_, ['date', 'location', 'retry-after']);
      assert.ok(endpoint.url.endsWith(MASK));
    });

    it('leaves no part of a secret where the stored preview ends', async () => {
      handlers['/long'] = reply(200, 'x'.repeat(8 * 1024 - 10) + SECRET + 'y'.repeat(500));
      const { attempts } = await verdict('/long', scenario('valid'));

      const { body, truncated } = attempts[0].response;
      assert.match(body, /^x+\[redacted\]$/);
      assert.equal(truncated, true);
    });

    it('removes the encrypted credentials when a run ends', async () => {
      const execution = async (id) =>
        (await TestRun.findById(id).select('+execution +claimToken').lean());
      const endpoint = await createEndpoint('/ok');
      const suite = await createSuite(endpoint, [scenario('valid')]);

      const finished = await queueRun(suite);
      assert.ok((await execution(finished.id)).execution.encryptedUrl);
      assert.doesNotMatch(JSON.stringify(finished), /execution|encrypted|v1:/);
      await worker.runOnce();
      const cancelled = await queueRun(suite);
      await post(`/runs/${cancelled.id}/cancel`);

      for (const { id } of [finished, cancelled]) {
        const raw = await execution(id);
        for (const field of ['execution', 'claimToken', 'leaseExpiresAt']) {
          assert.equal(raw[field], undefined, field);
        }
      }
    });

    it('sends nothing if the credentials cannot be read', async () => {
      const endpoint = await createEndpoint('/ok');
      const { id } = await queueRun(await createSuite(endpoint, [scenario('valid')]));
      await TestRun.updateOne({ _id: id }, { $set: { 'execution.encryptedSecret': 'broken' } });

      await worker.runOnce();

      const { run, cases } = await report(id);
      assert.equal(run.status, 'inconclusive');
      assert.equal(run.failureReason, 'credentials_unreadable');
      assert.equal(cases[0].reason, 'credentials_unreadable');
      assert.equal(requests.length, 0);
    });
  });

  describe('creating a run', () => {
    it('answers 202 and sends nothing until the worker takes it', async () => {
      const suite = await createSuite(await createEndpoint('/ok'), [scenario('valid')]);
      const run = await queueRun(suite);

      assert.equal(run.status, 'queued');
      assert.deepEqual(run.summary, { total: 1, passed: 0, failed: 0, inconclusive: 0 });
      assert.equal(run.endpoint.url, `${receiver.origin}/${MASK}`);
      assert.equal(requests.length, 0);
    });

    it('is not affected by later edits', async () => {
      const endpoint = await createEndpoint('/webhook?v=old');
      const suite = await createSuite(endpoint, [
        scenario('valid', { events: [event('{"v":"old"}')] }),
      ]);
      const { id } = await queueRun(suite);

      const edits = await Promise.all([
        request
          .patch(`/api/endpoints/${endpoint.id}`)
          .set(alice.auth)
          .send({
            version: 1,
            url: `${receiver.origin}/error?v=new`,
            authorisationConfirmed: true,
            signingSecret: 'another-secret',
            headers: [],
          }),
        request
          .patch(`/api/suites/${suite.id}`)
          .set(alice.auth)
          .send({ version: 1, scenarios: [scenario('valid', { events: [event('{"v":"new"}')] })] }),
      ]);
      assert.deepEqual(edits.map(({ status }) => status), [200, 200]);
      await worker.runOnce();

      const { run } = await report(id);
      // Passing proves that the old secret was used for the old URL.
      assert.equal(run.status, 'passed');
      assert.equal(run.suiteVersion, 1);
      assert.equal(requests[0].url, '/webhook?v=old');
      assert.equal(requests[0].body, '{"v":"old"}');
    });

    it("uses the endpoint's timeout if the scenario has none", async () => {
      const endpoint = await createEndpoint('/ok', { timeoutMs: 4321 });
      const suite = await createSuite(endpoint, [scenario('valid', { timeoutMs: undefined })]);
      assert.equal((await queueRun(suite)).scenarios[0].timeoutMs, 4321);
    });

    it('leaves no run behind if the project is deleted at the same moment', async (t) => {
      const suite = await createSuite(await createEndpoint('/ok'), [scenario('valid')]);
      const original = TestRun.create;
      const create = t.mock.method(TestRun, 'create', async function createLate(document) {
        await Project.updateOne({ _id: project.id }, { $set: { deletingAt: new Date() } });
        return original.call(this, document);
      });
      assert.equal((await post(`/suites/${suite.id}/runs`)).status, 409);
      assert.equal(create.mock.callCount(), 1);
      assert.equal(await TestRun.countDocuments(), 0);
    });

    it('refuses a suite that cannot be run', async () => {
      const start = async (suite) => (await post(`/suites/${suite.id}/runs`)).status;
      const endpoint = await createEndpoint('/ok');
      const suite = await createSuite(endpoint, [scenario('valid')]);
      const edit = (changes) => WebhookEndpoint.updateOne({ _id: endpoint.id }, changes);

      assert.equal(await start(await createSuite(endpoint, [])), 409);
      const disabled = [scenario('valid', { enabled: false })];
      assert.equal(await start(await createSuite(endpoint, disabled)), 409);

      await edit({ $set: { active: false } });
      assert.equal(await start(suite), 409);
      await edit({ $set: { active: true, credentialsRequired: true } });
      assert.equal(await start(suite), 409);
      await edit({ $set: { credentialsRequired: false } });

      // The endpoint's timeout was raised after the suite was saved.
      const { timeoutMs, ...many } = scenario('duplicate', { duplicateCount: 20 });
      const long = await createSuite(endpoint, [many]);
      await edit({ $set: { timeoutMs: 5000 } });
      assert.equal(await start(long), 409);

      const signed = await createSuite(endpoint, [scenario('missing_signature')]);
      await edit({ $unset: { encryptedSecret: 1 } });
      assert.equal(await start(signed), 409);

      await Project.updateOne({ _id: project.id }, { $set: { deletingAt: new Date() } });
      assert.equal(await start(suite), 409);
      assert.equal(await TestRun.countDocuments(), 0);
    });

    it('allows at most 5 queued runs per user, also for simultaneous requests', async () => {
      const suite = await createSuite(await createEndpoint('/ok'), [scenario('valid')]);
      const responses = await Promise.all(
        Array.from({ length: 12 }, () => post(`/suites/${suite.id}/runs`)),
      );

      const statuses = new Set(responses.map(({ status }) => status));
      assert.ok(statuses.has(429));
      assert.ok((await TestRun.countDocuments({ status: 'queued' })) <= 5);

      while ((await TestRun.countDocuments({ status: 'queued' })) < 5) await queueRun(suite);
      const sixth = await post(`/suites/${suite.id}/runs`);
      assert.equal(sixth.status, 429);
      assert.ok(sixth.headers['retry-after']);

      await worker.runOnce();
      await queueRun(suite);
    });

    it('limits new runs and re-runs per minute', async () => {
      const client = (limits) =>
        supertest(createApp({ authRateLimit: 1000, urlPolicy: policy, limits }));
      const endpoint = await createEndpoint('/ok');
      const suite = await createSuite(endpoint, [scenario('valid')]);
      const start = async (app, path, user = alice) =>
        (await app.post(`/api${path}`).set(user.auth)).status;

      // The real limits: 10 per user, even if every run finishes at once.
      const real = client();
      for (let n = 0; n < 9; n += 1) {
        assert.equal(await start(real, `/suites/${suite.id}/runs`), 202);
        await worker.runOnce();
      }
      const [{ _id: caseId }] = await TestCaseResult.find();
      assert.equal(await start(real, `/cases/${caseId}/retry`), 202);
      await worker.runOnce();
      assert.equal(await start(real, `/cases/${caseId}/retry`), 429);
      assert.equal(await start(real, `/suites/${suite.id}/runs`), 429);

      const oneEach = client({ ...NO_LIMITS, runsPerUser: 1 });
      assert.equal(await start(oneEach, `/cases/${caseId}/retry`), 202);
      assert.equal(await start(oneEach, `/cases/${caseId}/retry`), 429);

      const perEndpoint = client({ ...NO_LIMITS, runsPerEndpoint: 1 });
      assert.equal(await start(perEndpoint, `/suites/${suite.id}/runs`), 202);
      assert.equal(await start(perEndpoint, `/suites/${suite.id}/runs`), 429);

      // Bob and Alice share the limit of one host. Failed attempts of a stranger
      // to use an endpoint do not count.
      const perHost = client({ ...NO_LIMITS, runsPerDestination: 1 });
      const bobsProject = (await post('/projects', { name: 'Bob' }, bob)).body.project;
      const bobsEndpoint = await createEndpoint('/webhook', {}, bob, bobsProject.id);
      const bobsSuite = await createSuite(bobsEndpoint, [scenario('valid')], bob);
      assert.equal(await start(perHost, `/suites/${suite.id}/runs`, bob), 404);
      assert.equal(await start(perHost, `/suites/${suite.id}/runs`), 202);
      assert.equal(await start(perHost, `/suites/${bobsSuite.id}/runs`, bob), 429);
    });
  });

  describe('cancelling', () => {
    it('cancels a queued run, which then sends nothing', async () => {
      const suite = await createSuite(await createEndpoint('/ok'), [scenario('valid')]);
      const { id } = await queueRun(suite);

      const { status, body } = await post(`/runs/${id}/cancel`);

      assert.equal(status, 200);
      assert.equal(body.run.status, 'cancelled');
      assert.equal(body.run.failureReason, 'cancelled_by_user');
      assert.equal(await worker.runOnce(), false);
      assert.equal(requests.length, 0);
      assert.equal((await post(`/runs/${id}/cancel`)).status, 409);
    });

    it('lets either the cancellation or the worker win, never both', async () => {
      const suite = await createSuite(await createEndpoint('/ok'), [scenario('valid')]);
      for (let n = 0; n < 20; n += 1) {
        const { id } = await queueRun(suite);
        const [cancelled, claimed] = await Promise.all([
          post(`/runs/${id}/cancel`),
          claimNextRun(60_000),
        ]);
        assert.notEqual(cancelled.status === 200, claimed !== null);
        if (claimed) await closeRun(claimed, { missingReason: 'test' });
      }
    });

    it('sends nothing if the endpoint or project was switched off meanwhile', async () => {
      const changes = {
        endpoint_inactive: (endpoint) =>
          WebhookEndpoint.updateOne({ _id: endpoint.id }, { $set: { active: false } }),
        project_deleted: () =>
          Project.updateOne({ _id: project.id }, { $set: { deletingAt: new Date() } }),
      };
      for (const [reason, change] of Object.entries(changes)) {
        const endpoint = await createEndpoint('/ok');
        const { id } = await queueRun(await createSuite(endpoint, [scenario('valid')]));
        await change(endpoint);
        await worker.runOnce();

        const { run } = await report(id);
        assert.deepEqual([run.status, run.failureReason], ['cancelled', reason]);
      }
      assert.equal(requests.length, 0);
    });

    it('never sends for a project that was deleted at the same moment', async () => {
      for (let n = 0; n < 15; n += 1) {
        const own = (await post('/projects', { name: 'Race' })).body.project;
        const endpoint = await createEndpoint('/ok', {}, alice, own.id);
        await queueRun(await createSuite(endpoint, [scenario('valid')]));
        requests = [];

        const [deleted] = await Promise.all([
          request.delete(`/api/projects/${own.id}`).set(alice.auth),
          worker.runOnce(),
        ]);
        // 204: deleted, so nothing was sent. 409: the run was already running.
        if (deleted.status === 204) assert.equal(requests.length, 0);
        else assert.equal(deleted.status, 409);
      }
    });
  });

  describe('claiming', () => {
    it('never gives one run to two workers', async () => {
      for (let n = 0; n < 5; n += 1) {
        await queueRun(await createSuite(await createEndpoint('/ok'), [scenario('valid')]));
      }
      const claimed = await Promise.all(Array.from({ length: 20 }, () => claimNextRun(60_000)));
      const ids = claimed.filter(Boolean).map(({ id }) => id);
      assert.equal(new Set(ids).size, ids.length);
      assert.ok(ids.length > 0);
    });

    it('lets two workers compete for one endpoint without an error', async () => {
      const suite = await createSuite(await createEndpoint('/ok'), [scenario('valid')]);
      for (let n = 0; n < 5; n += 1) await queueRun(suite);
      const claimed = await Promise.all(Array.from({ length: 20 }, () => claimNextRun(60_000)));
      assert.equal(claimed.filter(Boolean).length, 1);
    });

    it('runs one run per endpoint at a time without holding up other endpoints', async () => {
      const busy = await createSuite(await createEndpoint('/ok'), [scenario('valid')]);
      const free = await createSuite(await createEndpoint('/ok'), [scenario('valid')]);
      const [first, second, other] = [
        await queueRun(busy),
        await queueRun(busy),
        await queueRun(free),
      ];

      const claims = [await claimNextRun(60_000), await claimNextRun(60_000)];
      assert.deepEqual(claims.map(({ id }) => id), [first.id, other.id]);
      assert.equal(await claimNextRun(60_000), null);

      await closeRun(claims[0], { missingReason: 'test' });
      assert.equal((await claimNextRun(60_000)).id, second.id);
    });
  });

  describe('when something goes wrong', () => {
    const snapshot = async () =>
      JSON.stringify([
        await TestRun.find().select('+execution +claimToken').lean(),
        await TestCaseResult.find().lean(),
        await DeliveryAttempt.find().lean(),
      ]);

    // The state that a crash in the middle of the second scenario leaves behind.
    async function crash() {
      const suite = await createSuite(await createEndpoint('/ok'), [
        scenario('valid'),
        scenario('duplicate'),
        scenario('valid'),
      ]);
      const { id } = await queueRun(suite);
      const run = await claimNextRun(60_000);
      const [first, second] = run.scenarios;
      await TestCaseResult.create({
        _id: first.caseResultId,
        run: id,
        scenarioId: first._id,
        position: 0,
        scenarioName: 'valid',
        scenarioType: 'valid',
        status: 'passed',
        attemptCount: 1,
      });
      await DeliveryAttempt.create({
        run: id,
        caseResult: second.caseResultId,
        deliveryIndex: 0,
        attemptNumber: 1,
        eventId: 'e',
        deliveryId: 'd',
        outcome: 'timeout',
      });
      return { id, run, suite };
    }
    const expireLease = (id) =>
      TestRun.updateOne({ _id: id }, { $set: { leaseExpiresAt: new Date(Date.now() - 1) } });

    it('closes a run after a crash without sending anything again', async () => {
      const { id, suite } = await crash();
      assert.equal(await recoverLostRuns(), 0);
      await expireLease(id);

      const next = await queueRun(suite);
      assert.equal(await worker.runOnce(), true);

      const { run, cases, attempts } = await report(id);
      assert.equal(run.status, 'inconclusive');
      assert.equal(run.failureReason, 'worker_lost');
      assert.deepEqual(run.summary, { total: 3, passed: 1, failed: 0, inconclusive: 2 });
      assert.deepEqual(
        cases.map(({ status, reason, attemptCount }) => [status, reason, attemptCount]),
        [
          ['passed', undefined, 1],
          ['inconclusive', 'worker_lost', 1],
          ['inconclusive', 'worker_lost', 0],
        ],
      );
      assert.equal(attempts[1].length, 1);
      // Only the next run sent requests, and the endpoint is free again.
      assert.equal((await report(next.id)).run.status, 'passed');
      assert.equal(requests.length, 4);

      const before = await snapshot();
      assert.equal(await recoverLostRuns(), 0);
      assert.equal(await snapshot(), before);
    });

    it('closes a damaged run too, so it cannot hold up all the others', async (t) => {
      const damaged = await crash();
      const other = await crash();
      // For example a run that an older version of HookBench had saved.
      await TestRun.collection.updateOne(
        { _id: new mongoose.Types.ObjectId(damaged.id) },
        { $unset: { 'scenarios.1.name': 1 } },
      );
      await Promise.all([damaged, other].map(({ id }) => expireLease(id)));
      const log = t.mock.method(console, 'error', () => {});

      assert.equal(await recoverLostRuns(), 2);
      for (const { id } of [damaged, other]) {
        const { run } = await report(id);
        assert.equal(run.status, 'inconclusive');
        assert.equal(run.failureReason, 'worker_lost');
      }
      assert.equal(log.mock.callCount(), 1);
      assert.equal(await recoverLostRuns(), 0);
      assert.equal(await TestRun.countDocuments({ execution: { $exists: true } }), 0);
    });

    it('can repeat a recovery that was interrupted', async () => {
      const { id } = await crash();
      await expireLease(id);
      // Whichever step the connection is lost in, the run must stay open.
      for (const [model, step] of [
        [TestRun, 'updateOne'],
        [TestCaseResult, 'distinct'],
      ]) {
        const broken = mock.method(model, step, () => {
          throw new Error('connection lost');
        });
        await assert.rejects(recoverLostRuns(), /connection lost/);
        broken.mock.restore();
        assert.equal((await report(id)).run.status, 'running', step);
      }

      assert.equal(await recoverLostRuns(), 1);
      const { run, cases } = await report(id);
      assert.equal(run.summary.total, 3);
      assert.equal(cases.length, 3);
    });

    it('saves nothing more after losing its claim', async () => {
      const suite = await createSuite(await createEndpoint('/slow?ms=300'), [
        scenario('duplicate', { duplicateCount: 3 }),
      ]);
      const { id } = await queueRun(suite);
      const run = await claimNextRun(150);

      const executing = executeRun(run, { urlPolicy: policy, timeLimitMs: 5000 });
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.equal(await recoverLostRuns(), 1);
      const before = await snapshot();
      await executing;

      assert.equal(await snapshot(), before);
      assert.equal(requests.length, 1);
      assert.equal((await report(id)).run.failureReason, 'worker_lost');

      // Nor can an old claim close the run a second time.
      await closeRun(run, { missingReason: 'late', failureReason: 'late' });
      assert.equal(await snapshot(), before);
    });

    it('stops at the time limit and completes the report', async () => {
      const suite = await createSuite(await createEndpoint('/slow?ms=900'), [
        ...Array(5).fill(scenario('duplicate', { duplicateCount: 3 })),
        scenario('valid'),
        scenario('retry'),
      ]);
      const { id } = await queueRun(suite);
      const started = Date.now();
      await createRunWorker({ urlPolicy: policy, timeLimitMs: 300 }).runOnce();

      assert.ok(Date.now() - started < 2000);
      const { run, cases } = await report(id);
      assert.equal(run.status, 'inconclusive');
      assert.equal(run.summary.inconclusive, 7);
      for (const { reason } of cases) assert.equal(reason, 'run_time_limit');
      // The last two had not started yet, so nothing is recorded as sent.
      assert.deepEqual(cases.slice(5).map(({ attemptCount }) => attemptCount), [0, 0]);
      // The endpoint is free again.
      await queueRun(suite);
      assert.ok(await claimNextRun(60_000));
    });

    it('keeps the other scenarios going if one breaks, and never sends it twice', async () => {
      const endpoint = await createEndpoint('/ok');
      const suite = await createSuite(endpoint, [
        scenario('valid', { events: [event('{"broken":1}')] }),
        scenario('valid'),
      ]);
      const { id } = await queueRun(suite);
      const original = DeliveryAttempt.create;
      const log = mock.method(console, 'error', () => {});
      const broken = mock.method(DeliveryAttempt, 'create', function create(document) {
        if (document.requestBodyPreview.includes('broken')) throw new Error('SENTINEL disk full');
        return original.call(this, document);
      });

      await worker.runOnce();
      broken.mock.restore();
      log.mock.restore();

      const { run, cases } = await report(id);
      assert.deepEqual(
        cases.map(({ status, reason }) => [status, reason]),
        [
          ['inconclusive', 'internal_error'],
          ['passed', undefined],
        ],
      );
      assert.equal(run.status, 'inconclusive');
      assert.equal(requests.length, 2);
      assert.equal(log.mock.callCount(), 1);
      assert.doesNotMatch(String(log.mock.calls[0].arguments), /SENTINEL/);
    });

    it('keeps polling after a database error, and stops when asked', async () => {
      const suite = await createSuite(await createEndpoint('/slow?ms=200'), [scenario('valid')]);
      const log = mock.method(console, 'error', () => {});
      let failures = 0;
      const broken = mock.method(TestRun, 'distinct', () => {
        failures += 1;
        if (failures === 2) broken.mock.restore();
        throw new Error('SENTINEL connection lost');
      });

      const background = createRunWorker({ urlPolicy: policy, pollMs: 10 });
      background.start();
      const { id } = await queueRun(suite);
      while (requests.length === 0) await new Promise((resolve) => setTimeout(resolve, 10));
      // Asked to stop in the middle of a run: the run is finished first.
      assert.equal(await background.stop(), true);
      log.mock.restore();

      assert.equal(failures, 2);
      assert.doesNotMatch(String(log.mock.calls.map((call) => call.arguments)), /SENTINEL/);
      assert.equal((await report(id)).run.status, 'passed');
      await queueRun(suite);
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(requests.length, 1);
    });

    it('does not wait longer than the grace period when stopping', async () => {
      await queueRun(await createSuite(await createEndpoint('/slow?ms=900'), [scenario('valid')]));
      const background = createRunWorker({ urlPolicy: policy, pollMs: 10 });
      background.start();
      while (requests.length === 0) await new Promise((resolve) => setTimeout(resolve, 10));

      assert.equal(await background.stop(50), false);
      assert.equal(await background.stop(), true);
    });
  });

  describe('running a case again', () => {
    it('uses the current settings and leaves the old report untouched', async () => {
      const first = await execute('/error', [scenario('valid'), scenario('valid', { name: 'b' })]);
      const [failed] = first.cases;
      const before = await report(first.run.id);

      const [{ id, ...settings }, second] = first.suite.scenarios;
      await request
        .patch(`/api/suites/${first.suite.id}`)
        .set(alice.auth)
        .send({ version: 1, scenarios: [{ ...settings, id, name: 'Edited' }, second] });
      await request
        .patch(`/api/endpoints/${first.endpoint.id}`)
        .set(alice.auth)
        .send({
          version: 1,
          url: `${receiver.origin}/webhook`,
          authorisationConfirmed: true,
          signingSecret: SECRET,
          headers: [],
        });
      const { status, body } = await post(`/cases/${failed.id}/retry`);
      await worker.runOnce();

      assert.equal(status, 202);
      const again = await report(body.run.id);
      assert.equal(again.run.status, 'passed');
      assert.equal(again.run.suiteVersion, 2);
      assert.deepEqual(again.run.retryOf, { runId: first.run.id, caseId: failed.id });
      assert.deepEqual(again.cases.map(({ name }) => name), ['Edited']);
      assert.deepEqual(await report(first.run.id), before);
    });

    it('explains why a case cannot be run again', async () => {
      const { suite, endpoint, cases, run } = await execute('/ok', scenario('valid'));
      const retry = async () => (await post(`/cases/${cases[0].id}/retry`)).status;
      const whileChanged = async (model, id, change, undo) => {
        await model.updateOne({ _id: id }, change);
        assert.equal(await retry(), 409, JSON.stringify(change));
        await model.updateOne({ _id: id }, undo);
      };

      await whileChanged(
        TestRun,
        run.id,
        { $set: { status: 'running' } },
        { $set: { status: 'passed' } },
      );
      await whileChanged(
        TestSuite,
        suite.id,
        { $set: { 'scenarios.0.enabled': false } },
        { $set: { 'scenarios.0.enabled': true } },
      );
      for (const [change, undo] of [
        [{ active: false }, { active: true }],
        [{ credentialsRequired: true }, { credentialsRequired: false }],
      ]) {
        await whileChanged(WebhookEndpoint, endpoint.id, { $set: change }, { $set: undo });
      }
      await TestSuite.updateOne({ _id: suite.id }, { $set: { scenarios: [] } });
      assert.equal(await retry(), 409);
      await TestSuite.deleteOne({ _id: suite.id });
      assert.equal(await retry(), 409);
    });
  });

  describe('reports', () => {
    it('never change after the run has finished', async () => {
      const { run, suite, endpoint } = await execute('/ok', scenario('valid'));
      const before = await report(run.id);

      assert.equal((await post(`/runs/${run.id}/cancel`)).status, 409);
      await recoverLostRuns();
      await request
        .patch(`/api/endpoints/${endpoint.id}`)
        .set(alice.auth)
        .send({ version: 1, name: 'Renamed' });
      await request.delete(`/api/suites/${suite.id}`).set(alice.auth);

      assert.deepEqual(await report(run.id), before);
    });

    it('are listed newest first, in pages, and can be filtered', async () => {
      const one = await createSuite(await createEndpoint('/ok'), [scenario('valid')]);
      const two = await createSuite(await createEndpoint('/ok'), [scenario('valid')]);
      const base = {
        project: project.id,
        triggeredBy: alice.user.id,
        suiteVersion: 1,
        endpointSnapshot: { name: 'e', origin: 'https://a.example', method: 'POST' },
        status: 'passed',
      };
      await TestRun.insertMany([
        ...Array.from({ length: 21 }, (_, n) => ({
          ...base,
          suite: one.id,
          endpoint: one.endpointId,
          suiteName: `run ${n}`,
          createdAt: new Date(2026, 0, n + 1),
        })),
        {
          ...base,
          suite: two.id,
          endpoint: two.endpointId,
          suiteName: 'other',
          createdAt: new Date(2025, 0, 1),
        },
      ]);
      const list = async (query = '') => (await get(`/projects/${project.id}/runs${query}`)).body;

      const first = await list();
      assert.equal(first.total, 22);
      assert.equal(first.pageCount, 2);
      assert.equal(first.runs.length, 20);
      assert.equal(first.runs[0].suiteName, 'run 20');
      assert.equal(first.runs[0].scenarios, undefined);
      assert.deepEqual((await list('?page=2')).runs.map((run) => run.suiteName), ['run 0', 'other']);
      assert.equal((await list(`?suiteId=${two.id}`)).total, 1);
      assert.equal((await list(`?endpointId=${one.endpointId}`)).total, 21);
      for (const query of ['?page=0', '?page=x', '?suiteId=1', '?status=passed']) {
        assert.equal((await get(`/projects/${project.id}/runs${query}`)).status, 400, query);
      }
    });
  });

  describe('ownership', () => {
    const routes = ({ projectId, suiteId, runId, caseId }) => [
      ['get', `/projects/${projectId}/runs`],
      ['post', `/suites/${suiteId}/runs`],
      ['get', `/runs/${runId}`],
      ['get', `/runs/${runId}/cases`],
      ['post', `/runs/${runId}/cancel`],
      ['get', `/cases/${caseId}/attempts`],
      ['post', `/cases/${caseId}/retry`],
    ];

    it("requires a login and treats another user's records like missing ones", async () => {
      const { run, suite, cases } = await execute('/ok', scenario('valid'));
      const queued = await queueRun(suite);
      const mine = {
        projectId: project.id,
        suiteId: suite.id,
        runId: queued.id,
        caseId: cases[0].id,
      };
      const missing = { projectId: newId(), suiteId: newId(), runId: newId(), caseId: newId() };
      const before = await TestRun.find().lean();

      for (const [n, [method, path]] of routes(mine).entries()) {
        assert.equal((await request[method](`/api${path}`)).status, 401, path);
        const other = await request[method](`/api${path}`).set(bob.auth);
        const none = await request[method](`/api${routes(missing)[n][1]}`).set(bob.auth);
        assert.equal(other.status, 404, path);
        assert.deepEqual(other.body, none.body, path);
      }
      for (const [method, path] of routes({ ...mine, runId: 'x', caseId: 'x' }).slice(2)) {
        assert.equal((await request[method](`/api${path}`).set(alice.auth)).status, 400, path);
      }
      assert.deepEqual(await TestRun.find().lean(), before);
      assert.ok(run.id);
    });
  });
});
