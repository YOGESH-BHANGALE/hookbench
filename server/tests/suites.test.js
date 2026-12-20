import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import mongoose from 'mongoose';
import supertest from 'supertest';
import { createApp } from '../src/app.js';
import { Project, TestRun, TestSuite, WebhookEndpoint } from '../src/models/index.js';
import { registerUser, startTestDatabase } from './helpers.js';

const newId = () => new mongoose.Types.ObjectId().toString();
const event = (payloadJson = '{"id":1}') => ({ eventType: 'order.paid', payloadJson });
const success = [{ min: 200, max: 299 }];

// The smallest valid input for every scenario type.
const MINIMAL = {
  valid: { events: [event()] },
  invalid_signature: { events: [event()] },
  missing_signature: { events: [event()] },
  duplicate: { events: [event()] },
  retry: { events: [event()] },
  timeout: { events: [event()], expectedOutcome: 'timeout' },
  out_of_order: { events: [event('{"n":1}'), event('{"n":2}'), event('{"n":3}')] },
};
const scenario = (type, overrides) => ({ name: type, type, ...MINIMAL[type], ...overrides });

describe('test suites', () => {
  const request = supertest(createApp({ authRateLimit: 1000 }));
  let stopDatabase;
  let alice;
  let bob;
  let project;
  let endpoint;

  // These tests send no webhooks, so endpoints are written directly.
  const createEndpoint = (projectId, overrides) =>
    WebhookEndpoint.create({
      project: projectId,
      name: 'Receiver',
      origin: 'https://a.example',
      encryptedUrl: 'cipher-url',
      encryptedSecret: 'cipher-secret',
      authorisationConfirmedAt: new Date(),
      ...overrides,
    });

  const createProject = (user) => Project.create({ owner: user.user.id, name: 'Project' });

  async function post(body, { user = alice, projectId = project.id } = {}) {
    return request
      .post(`/api/projects/${projectId}/suites`)
      .set(user.auth)
      .send({ name: 'Suite', endpointId: endpoint.id, ...body });
  }

  async function patch(suite, body, user = alice) {
    return request
      .patch(`/api/suites/${suite.id}`)
      .set(user.auth)
      .send({ version: suite.version, ...body });
  }

  async function createSuite(scenarios = [], overrides) {
    const response = await post({ scenarios, ...overrides });
    assert.equal(response.status, 201, response.text);
    return response.body.suite;
  }

  async function assertInvalid(cases) {
    for (const [name, [scenarios, path]] of Object.entries(cases)) {
      const response = await post({ scenarios: [scenarios].flat() });
      assert.equal(response.status, 400, name);
      const paths = response.body.details.map((detail) => detail.path);
      assert.ok(paths.includes(path), `${name}: ${paths}`);
    }
    assert.equal(await TestSuite.countDocuments(), 0);
  }

  before(async () => {
    stopDatabase = await startTestDatabase();
    alice = await registerUser(request);
    bob = await registerUser(request);
  });
  after(() => stopDatabase?.());

  beforeEach(async () => {
    await Promise.all(
      [Project, WebhookEndpoint, TestSuite, TestRun].map((model) => model.deleteMany()),
    );
    project = await createProject(alice);
    endpoint = await createEndpoint(project.id);
  });

  describe('create and read', () => {
    it('fills in the defaults of every scenario type', async () => {
      const suite = await createSuite(Object.keys(MINIMAL).map((type) => scenario(type)));
      const byType = Object.fromEntries(
        suite.scenarios.map(({ id, name, events, ...rest }) => [rest.type, rest]),
      );

      const shared = { enabled: true, expectedStatuses: [], assertions: [] };
      const rejected = { ...shared, expectedStatuses: [{ min: 400, max: 401 }] };
      assert.deepEqual(byType, {
        valid: { ...shared, type: 'valid' },
        invalid_signature: { ...rejected, type: 'invalid_signature' },
        missing_signature: { ...rejected, type: 'missing_signature' },
        duplicate: { ...shared, type: 'duplicate', duplicateCount: 2 },
        retry: {
          ...shared,
          type: 'retry',
          expectedStatuses: success,
          maxAttempts: 3,
          retryDelaysMs: [300, 700],
        },
        timeout: { ...shared, type: 'timeout', expectedOutcome: 'timeout' },
        out_of_order: { ...shared, type: 'out_of_order', sequenceOrder: [3, 2, 1] },
      });

      const read = await request.get(`/api/suites/${suite.id}`).set(alice.auth);
      assert.deepEqual(read.body.suite, suite);
    });

    it('lists suites without their payloads', async () => {
      const suite = await createSuite([
        scenario('valid', { events: [event('{"marker":"PAYLOAD"}')] }),
        scenario('valid', { enabled: false }),
      ]);
      const { status, body, text } = await request
        .get(`/api/projects/${project.id}/suites`)
        .set(alice.auth);

      assert.equal(status, 200);
      assert.deepEqual(body.suites, [
        {
          id: suite.id,
          projectId: project.id,
          endpointId: endpoint.id,
          name: 'Suite',
          version: 1,
          scenarioCount: 2,
          enabledCount: 1,
          createdAt: suite.createdAt,
          updatedAt: suite.updatedAt,
        },
      ]);
      assert.doesNotMatch(text, /PAYLOAD/);
    });

    it('keeps the payload text exactly as entered', async () => {
      const payloads = [
        '{"data":{},"n":null}',
        '{"b":1,"2":"x","1":"y"}',
        '{"id":12345678901234567890}',
        '{ "amount" : 10.00 }\n',
        '{"__proto__":{"a":1},"b":2}',
        '{"$set":{"a":1},"x.y":2}',
        '["नमस्ते 😀"]',
      ];
      const suite = await createSuite(
        payloads.map((payload) => scenario('valid', { events: [event(payload)] })),
      );
      const read = await request.get(`/api/suites/${suite.id}`).set(alice.auth);

      const actual = read.body.suite.scenarios.map((item) => item.events[0].payloadJson);
      assert.deepEqual(actual, payloads);
    });

    it('allows at most 50 suites per project', async () => {
      await TestSuite.insertMany(
        Array.from({ length: 50 }, () => ({
          project: project.id,
          endpoint: endpoint.id,
          name: 'x',
        })),
      );
      assert.equal((await post({})).status, 409);
    });
  });

  describe('validation', () => {
    it('rejects malformed scenarios', async () => {
      const statuses = 'scenarios.0.expectedStatuses';
      await assertInvalid({
        'plain string': ['valid', 'scenarios.0'],
        'unknown type': [scenario('valid', { type: 'burst' }), 'scenarios.0.type'],
        'blank name': [scenario('valid', { name: ' ' }), 'scenarios.0.name'],
        'no events': [scenario('valid', { events: [] }), 'scenarios.0.events'],
        'two events': [scenario('valid', { events: [event(), event()] }), 'scenarios.0.events'],
        'event type with a space': [
          scenario('valid', { events: [{ ...event(), eventType: 'a b' }] }),
          'scenarios.0.events.0.eventType',
        ],
        'short timeout': [scenario('valid', { timeoutMs: 999 }), 'scenarios.0.timeoutMs'],
        'long timeout': [scenario('valid', { timeoutMs: 10_001 }), 'scenarios.0.timeoutMs'],
        'reversed status range': [
          scenario('valid', { expectedStatuses: [{ min: 300, max: 200 }] }),
          `${statuses}.0`,
        ],
        'impossible status': [
          scenario('valid', { expectedStatuses: [{ min: 200, max: 600 }] }),
          `${statuses}.0.max`,
        ],
        'two ranges, one delivery': [
          scenario('valid', { expectedStatuses: [...success, ...success] }),
          statuses,
        ],
        'setting of another type': [scenario('valid', { maxAttempts: 3 }), 'scenarios.0'],
        'expectedOutcome on another type': [
          scenario('valid', { expectedOutcome: 'timeout' }),
          'scenarios.0',
        ],
        'ID in a new suite': [scenario('valid', { id: newId() }), 'scenarios'],
      });
    });

    it('rejects payloads that cannot be sent as they are', async () => {
      const payload = (text) => [
        scenario('valid', { events: [event(text)] }),
        'scenarios.0.events.0.payloadJson',
      ];
      await assertInvalid({
        'not JSON': payload('{"a":}'),
        empty: payload(''),
        number: payload('1'),
        null: payload('null'),
        string: payload('"text"'),
        'half an emoji': payload('{"a":"\ud83d"}'),
        'over 32 KB': payload(JSON.stringify({ a: 'x'.repeat(32 * 1024) })),
        // 3 bytes per character: short enough in characters, too long in bytes.
        'over 32 KB in bytes': payload(JSON.stringify({ a: 'न'.repeat(12_000) })),
      });
    });

    it('checks the settings of each type', async () => {
      const retry = (overrides) => scenario('retry', overrides);
      const order = (sequenceOrder) => [
        scenario('out_of_order', { sequenceOrder }),
        'scenarios.0.sequenceOrder',
      ];
      await assertInvalid({
        'one delivery is no duplicate': [
          scenario('duplicate', { duplicateCount: 1 }),
          'scenarios.0.duplicateCount',
        ],
        '21 deliveries': [
          scenario('duplicate', { duplicateCount: 21, timeoutMs: 1000 }),
          'scenarios.0.duplicateCount',
        ],
        '2 ranges for 3 deliveries': [
          scenario('duplicate', { duplicateCount: 3, expectedStatuses: [...success, ...success] }),
          'scenarios.0.expectedStatuses',
        ],
        'one attempt is no retry': [retry({ maxAttempts: 1 }), 'scenarios.0.maxAttempts'],
        '4 attempts': [retry({ maxAttempts: 4 }), 'scenarios.0.maxAttempts'],
        '1 delay for 3 attempts': [retry({ retryDelaysMs: [100] }), 'scenarios.0.retryDelaysMs'],
        'long delay': [retry({ retryDelaysMs: [100, 5001] }), 'scenarios.0.retryDelaysMs.1'],
        'retry expecting 503': [
          retry({ expectedStatuses: [{ min: 200, max: 503 }] }),
          'scenarios.0.expectedStatuses',
        ],
        'retry expecting 500': [
          retry({ expectedStatuses: [{ min: 500, max: 500 }] }),
          'scenarios.0.expectedStatuses',
        ],
        'retry expecting 429': [
          retry({ expectedStatuses: [{ min: 400, max: 429 }] }),
          'scenarios.0.expectedStatuses',
        ],
        'timeout without expectedOutcome': [
          scenario('timeout', { expectedOutcome: undefined }),
          'scenarios.0.expectedOutcome',
        ],
        'timeout with a status': [
          scenario('timeout', { expectedStatuses: success }),
          'scenarios.0.expectedStatuses',
        ],
        'timeout with a check': [
          scenario('timeout', { assertions: [{ type: 'max_latency', expected: '100' }] }),
          'scenarios.0.assertions',
        ],
        'one event is not out of order': [
          scenario('out_of_order', { events: [event()] }),
          'scenarios.0.events',
        ],
        'normal order': order([1, 2, 3]),
        'repeated position': order([3, 3, 1]),
        'missing position': order([2, 1]),
        'position 0': order([2, 1, 0]),
      });
    });

    // The form shows these messages below its fields. It sends '' for a number
    // field that the user has emptied.
    it('says which number is required when a number is wrong', async () => {
      const status = (change) =>
        scenario('valid', { expectedStatuses: [{ min: 200, max: 299, ...change }] });
      const latency = (expected) =>
        scenario('valid', { assertions: [{ type: 'max_latency', expected }] });
      const cases = [
        [
          'duplicateCount',
          'Enter a whole number from 2 to 20',
          ['', 1, 21, 2.5],
          (duplicateCount) => scenario('duplicate', { duplicateCount }),
        ],
        [
          'maxAttempts',
          'Enter a whole number from 2 to 3',
          ['', 1, 4, 2.5],
          (maxAttempts) => scenario('retry', { maxAttempts }),
        ],
        [
          'retryDelaysMs.1',
          'Enter a whole number of milliseconds from 0 to 5000',
          ['', -1, 5001, 1.5],
          (delay) => scenario('retry', { retryDelaysMs: [100, delay] }),
        ],
        [
          'timeoutMs',
          'Enter a whole number of milliseconds from 1000 to 10000',
          ['', 999, 10_001, 1500.5],
          (timeoutMs) => scenario('valid', { timeoutMs }),
        ],
        [
          'expectedStatuses.0.min',
          'Enter a whole number from 100 to 599',
          ['', 99, 600, 200.5],
          (min) => status({ min }),
        ],
        [
          'expectedStatuses.0.max',
          'Enter a whole number from 100 to 599',
          ['', 99, 600, 250.5],
          (max) => status({ max }),
        ],
        [
          'assertions.0.expected',
          'Enter a whole number of milliseconds from 1 to 10000',
          ['', '0', '10001', '100000', '2.5'],
          latency,
        ],
      ];

      for (const [path, message, values, build] of cases) {
        for (const value of values) {
          const response = await post({ scenarios: [build(value)] });
          const name = `${path}: ${JSON.stringify(value)}`;
          assert.equal(response.status, 400, name);
          const messages = response.body.details
            .filter((detail) => detail.path === `scenarios.0.${path}`)
            .map((detail) => detail.message);
          assert.deepEqual([...new Set(messages)], [message], name);
        }
      }
      assert.equal(await TestSuite.countDocuments(), 0);
    });

    it('checks assertions', async () => {
      const check = (assertion) => scenario('valid', { assertions: [assertion] });
      const base = 'scenarios.0.assertions.0';
      await assertInvalid({
        'unknown type': [check({ type: 'body_contains', expected: 'x' }), `${base}.type`],
        'latency 0': [check({ type: 'max_latency', expected: '0' }), `${base}.expected`],
        'latency text': [check({ type: 'max_latency', expected: 'fast' }), `${base}.expected`],
        'latency too high': [check({ type: 'max_latency', expected: '10001' }), `${base}.expected`],
        'Set-Cookie': [
          check({ type: 'header_equals', path: 'set-cookie', expected: 'x' }),
          `${base}.path`,
        ],
        'bad header name': [
          check({ type: 'header_equals', path: 'X Key', expected: 'x' }),
          `${base}.path`,
        ],
        'bad JSON path': [
          check({ type: 'json_path_equals', path: 'a..b', expected: '1' }),
          `${base}.path`,
        ],
        'text without quotes': [
          check({ type: 'json_path_equals', path: 'a', expected: 'paid' }),
          `${base}.expected`,
        ],
        'expected object': [
          check({ type: 'json_path_equals', path: 'a', expected: '{}' }),
          `${base}.expected`,
        ],
        'too many': [
          scenario('valid', {
            assertions: Array(11).fill({ type: 'max_latency', expected: '100' }),
          }),
          'scenarios.0.assertions',
        ],
      });

      const suite = await createSuite([
        scenario('valid', {
          assertions: [
            { type: 'max_latency', expected: '10000' },
            { type: 'header_equals', path: 'X-Reply', expected: 'yes' },
            { type: 'json_path_equals', path: 'data.items[0].id', expected: '"a"' },
            { type: 'json_path_equals', path: 'ok', expected: 'null' },
          ],
        }),
      ]);
      assert.equal(suite.scenarios[0].assertions.length, 4);
    });

    it('limits what a whole suite can send', async () => {
      const duplicate = (duplicateCount, overrides) =>
        scenario('duplicate', { duplicateCount, timeoutMs: 1000, ...overrides });
      const large = scenario('valid', {
        events: [event(JSON.stringify({ a: 'x'.repeat(32_000) }))],
      });

      await assertInvalid({
        '21 scenarios': [Array(21).fill(scenario('valid')), 'scenarios'],
        '51 requests': [[duplicate(20), duplicate(20), duplicate(11)], 'scenarios'],
        'over 256 KB': [Array(9).fill(large), 'scenarios'],
        // 13 deliveries with the endpoint's own 5-second timeout.
        'over 60 seconds': [scenario('duplicate', { duplicateCount: 13 }), 'scenarios.0.timeoutMs'],
      });

      // Exactly at the limits, and disabled scenarios are not counted.
      await createSuite([
        duplicate(20),
        duplicate(20),
        duplicate(10),
        duplicate(20, { enabled: false }),
      ]);
      await createSuite(Array(8).fill(large));
      await createSuite([scenario('duplicate', { duplicateCount: 12 })]);
    });

    it('accepts bodies up to 1 MB on suite routes only', async () => {
      const tooLarge = await post({ name: 'a'.repeat(1024 * 1024) });
      assert.equal(tooLarge.status, 413);

      const elsewhere = await request
        .post('/api/projects')
        .set(alice.auth)
        .send({ name: 'a'.repeat(200 * 1024) });
      assert.equal(elsewhere.status, 413);
    });

    it('needs a signing secret for signature scenarios', async () => {
      const unsigned = await createEndpoint(project.id, { encryptedSecret: undefined });
      const cleared = await createEndpoint(project.id, {
        encryptedSecret: undefined,
        credentialsRequired: true,
      });
      const create = (type, target, overrides) =>
        post({ endpointId: target.id, scenarios: [scenario(type, overrides)] });

      for (const type of ['invalid_signature', 'missing_signature']) {
        const refused = await create(type, unsigned);
        assert.equal(refused.status, 400);
        assert.equal(refused.body.details[0].path, 'scenarios.0.type');
        assert.equal((await create(type, unsigned, { enabled: false })).status, 201);
        // The secret is only waiting to be entered again.
        assert.equal((await create(type, cleared)).status, 201);
      }
      assert.equal((await create('valid', unsigned)).status, 201);
    });
  });

  describe('update and delete', () => {
    it('keeps the IDs of edited scenarios and gives new ones their own', async () => {
      const suite = await createSuite([scenario('valid'), scenario('duplicate')]);
      const [first, second] = suite.scenarios;

      const response = await patch(suite, {
        name: 'Renamed',
        scenarios: [{ ...second, duplicateCount: 4 }, scenario('retry'), { ...first, name: 'Edited' }],
      });

      assert.equal(response.status, 200, response.text);
      const { version, name, scenarios } = response.body.suite;
      assert.equal(version, 2);
      assert.equal(name, 'Renamed');
      assert.equal(scenarios[0].id, second.id);
      assert.equal(scenarios[0].duplicateCount, 4);
      assert.equal(scenarios[2].id, first.id);
      assert.equal(scenarios[2].name, 'Edited');
      assert.ok(![first.id, second.id].includes(scenarios[1].id));
    });

    it('removes settings that no longer apply when the type changes', async () => {
      const suite = await createSuite([scenario('retry')]);
      const { body } = await patch(suite, {
        scenarios: [scenario('valid', { id: suite.scenarios[0].id })],
      });

      assert.equal(body.suite.scenarios[0].maxAttempts, undefined);
      assert.equal(body.suite.scenarios[0].retryDelaysMs, undefined);
    });

    it('rejects invalid updates', async () => {
      const suite = await createSuite([scenario('valid')]);
      const [{ id }] = suite.scenarios;
      const cases = {
        'no version': { version: undefined, name: 'x' },
        'nothing to change': {},
        'unknown scenario ID': { scenarios: [scenario('valid', { id: newId() })] },
        'repeated scenario ID': {
          scenarios: [scenario('valid', { id }), scenario('valid', { id })],
        },
        'project change': { project: newId() },
      };
      for (const [name, body] of Object.entries(cases)) {
        assert.equal((await patch(suite, body)).status, 400, name);
      }
      assert.equal((await TestSuite.findById(suite.id)).version, 1);
    });

    it('refuses an update based on an old version', async () => {
      const suite = await createSuite();
      const responses = await Promise.all([
        patch(suite, { name: 'First' }),
        patch(suite, { name: 'Second' }),
      ]);

      assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409]);
      const late = await patch(suite, { name: 'Late' });
      assert.equal(late.status, 409);
      assert.equal(late.body.code, 'version_conflict');
    });

    it('checks the existing scenarios when only the endpoint changes', async () => {
      const suite = await createSuite([scenario('invalid_signature')]);
      const unsigned = await createEndpoint(project.id, { encryptedSecret: undefined });

      assert.equal((await patch(suite, { endpointId: unsigned.id })).status, 400);
      const signed = await createEndpoint(project.id);
      const moved = await patch(suite, { endpointId: signed.id });
      assert.equal(moved.body.suite.endpointId, signed.id);
    });

    it('deletes a suite unless a run is unfinished, and keeps old reports', async () => {
      const suite = await createSuite();
      const run = await TestRun.create({
        project: project.id,
        suite: suite.id,
        endpoint: endpoint.id,
        triggeredBy: alice.user.id,
        suiteVersion: 1,
        status: 'queued',
      });
      const remove = () => request.delete(`/api/suites/${suite.id}`).set(alice.auth);

      assert.equal((await remove()).status, 409);
      await TestRun.updateOne({ _id: run._id }, { $set: { status: 'passed' } });
      assert.equal((await remove()).status, 204);
      assert.equal((await remove()).status, 404);
      assert.ok(await TestRun.exists({ _id: run._id }));
    });

    it('allows no changes while the project is being deleted', async () => {
      const suite = await createSuite();
      await Project.updateOne({ _id: project.id }, { $set: { deletingAt: new Date() } });

      assert.equal((await post({})).status, 409);
      assert.equal((await patch(suite, { name: 'x' })).status, 409);
    });
  });

  describe('ownership', () => {
    it('requires a login on every route', async () => {
      const { id } = await createSuite();
      const responses = await Promise.all([
        request.get(`/api/projects/${project.id}/suites`),
        request.post(`/api/projects/${project.id}/suites`).send({ name: 'x' }),
        request.get(`/api/suites/${id}`),
        request.patch(`/api/suites/${id}`).send({ version: 1, name: 'x' }),
        request.delete(`/api/suites/${id}`),
      ]);
      for (const { status } of responses) assert.equal(status, 401);
    });

    it("treats another user's records exactly like missing ones", async () => {
      const suite = await createSuite([scenario('valid')]);
      const before = await TestSuite.findById(suite.id).lean();
      const asBob = (projectId, id) =>
        Promise.all([
          request.get(`/api/projects/${projectId}/suites`).set(bob.auth),
          post({}, { user: bob, projectId }),
          request.get(`/api/suites/${id}`).set(bob.auth),
          patch({ id, version: 1 }, { name: 'Stolen' }, bob),
          request.delete(`/api/suites/${id}`).set(bob.auth),
        ]);

      const others = await asBob(project.id, suite.id);
      const missing = await asBob(newId(), newId());

      for (const [n, response] of others.entries()) {
        assert.equal(response.status, 404, `request ${n}`);
        assert.deepEqual(response.body, missing[n].body);
      }
      assert.deepEqual(await TestSuite.findById(suite.id).lean(), before);
    });

    it('accepts only an endpoint from the same project', async () => {
      const suite = await createSuite();
      const bobsEndpoint = await createEndpoint((await createProject(bob)).id);
      const otherEndpoint = await createEndpoint((await createProject(alice)).id);

      for (const endpointId of [bobsEndpoint.id, otherEndpoint.id, newId()]) {
        const created = await post({ endpointId });
        const updated = await patch(suite, { endpointId });
        for (const { status, body } of [created, updated]) {
          assert.equal(status, 404);
          assert.deepEqual(body, { error: 'Endpoint not found' });
        }
      }
    });
  });
});
