import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import mongoose from 'mongoose';
import {
  DeliveryAttempt,
  Project,
  TestCaseResult,
  TestRun,
  TestSuite,
  User,
  WebhookEndpoint,
} from '../src/models/index.js';
import { SCENARIO_TYPES } from '../src/models/shared/scenario.js';
import { startTestDatabase } from './helpers.js';

const newId = () => new mongoose.Types.ObjectId();

function scenario(type, payloadJson = '{"id":1}') {
  return {
    name: `${type} scenario`,
    type,
    events: [{ eventType: 'order.paid', payloadJson }],
    expectedStatuses: [{ min: 200, max: 299 }],
    assertions: [{ type: 'json_path_equals', path: 'ok', expected: 'true' }],
  };
}

function run(overrides = {}) {
  return {
    project: newId(),
    suite: newId(),
    endpoint: newId(),
    triggeredBy: newId(),
    suiteVersion: 1,
    ...overrides,
  };
}

describe('models', () => {
  let stopDatabase;

  before(async () => {
    stopDatabase = await startTestDatabase();
  });
  after(() => stopDatabase?.());

  it('builds exactly the indexes in the design', async () => {
    const expected = new Map([
      [User, ['email_1']],
      [Project, ['owner_1_createdAt_-1']],
      [WebhookEndpoint, ['project_1_createdAt_-1']],
      [TestSuite, ['endpoint_1', 'project_1_updatedAt_-1']],
      [
        TestRun,
        [
          'endpoint_1_createdAt_-1',
          'one_running_run_per_endpoint',
          'project_1_createdAt_-1',
          'status_1_createdAt_1',
        ],
      ],
      [TestCaseResult, ['run_1_position_1']],
      [DeliveryAttempt, ['caseResult_1_deliveryIndex_1_attemptNumber_1', 'run_1']],
    ]);

    for (const [model, names] of expected) {
      const indexes = await model.collection.indexes();
      const actual = indexes.map((index) => index.name).filter((name) => name !== '_id_');
      assert.deepEqual(actual.sort(), names, model.modelName);
    }
  });

  it('saves and reloads a suite with every scenario type', async () => {
    const { _id } = await TestSuite.create({
      project: newId(),
      endpoint: newId(),
      name: 'All types',
      scenarios: SCENARIO_TYPES.map((type) => scenario(type)),
    });

    const suite = await TestSuite.findById(_id).lean();

    assert.deepEqual(suite.scenarios.map((item) => item.type), SCENARIO_TYPES);
    assert.equal(suite.scenarios[0].assertions[0].type, 'json_path_equals');
  });

  it('rejects an unknown scenario type and a scenario that is a plain string', async () => {
    const base = { project: newId(), endpoint: newId(), name: 'Bad' };

    await assert.rejects(TestSuite.create({ ...base, scenarios: [scenario('burst')] }), {
      name: 'ValidationError',
    });
    await assert.rejects(TestSuite.create({ ...base, scenarios: ['valid'] }), {
      name: 'ValidationError',
    });
  });

  it('keeps payload text exactly as entered', async () => {
    const payloads = [
      '{"data":{},"n":null}',
      '{}',
      '{"b":1,"2":"x","1":"y"}',
      '{"id":12345678901234567890}',
      '{ "amount" : 10.00 }',
      '{"__proto__":{"a":1},"b":2}',
      '{"_bsontype":"ObjectId","id":"abc"}',
      '{"$set":{"a":1},"x.y":2}',
      '{"name":"नमस्ते 😀"}',
    ];
    const { _id } = await TestSuite.create({
      project: newId(),
      endpoint: newId(),
      name: 'Payloads',
      scenarios: payloads.map((payload) => scenario('valid', payload)),
    });

    const suite = await TestSuite.findById(_id).lean();

    assert.deepEqual(suite.scenarios.map((item) => item.events[0].payloadJson), payloads);
  });

  it('allows only one running run per endpoint', async () => {
    const endpoint = newId();
    await TestRun.create(run({ endpoint, status: 'running' }));
    await TestRun.create(run({ endpoint, status: 'queued' }));
    await TestRun.create(run({ status: 'running' }));

    await assert.rejects(TestRun.create(run({ endpoint, status: 'running' })), { code: 11000 });
  });

  it('stores duplicate deliveries separately but not the same attempt twice', async () => {
    const attempt = {
      run: newId(),
      caseResult: newId(),
      deliveryIndex: 0,
      attemptNumber: 1,
      eventId: 'event',
      deliveryId: 'delivery',
      outcome: 'response',
    };
    await DeliveryAttempt.create(attempt);
    await DeliveryAttempt.create({ ...attempt, deliveryIndex: 1 });

    await assert.rejects(DeliveryAttempt.create(attempt), { code: 11000 });
  });

  it('hides secrets from normal queries', async () => {
    const endpoint = await WebhookEndpoint.create({
      project: newId(),
      name: 'Receiver',
      origin: 'https://example.com',
      encryptedUrl: 'cipher-url',
      authorisationConfirmedAt: new Date(),
      headers: [{ name: 'X.Api.$Key', encryptedValue: 'cipher-header' }],
      encryptedSecret: 'cipher-secret',
    });
    const created = await TestRun.create(
      run({ execution: { encryptedUrl: 'cipher-run-url' }, claimToken: 'claim' }),
    );

    const stored = JSON.stringify([
      await WebhookEndpoint.findById(endpoint._id),
      await TestRun.findById(created._id),
    ]);

    assert.doesNotMatch(stored, /cipher|claim/);
  });

  it('does not let a project change owner or a run change project', async () => {
    const project = await Project.create({ owner: newId(), name: 'Mine' });
    const created = await TestRun.create(run());

    await Project.updateOne({ _id: project._id }, { $set: { owner: newId() } });
    await TestRun.updateOne({ _id: created._id }, { $set: { project: newId() } });

    assert.deepEqual((await Project.findById(project._id)).owner, project.owner);
    assert.deepEqual((await TestRun.findById(created._id)).project, created.project);
  });
});
