import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import mongoose from 'mongoose';
import supertest from 'supertest';
import { createApp } from '../src/app.js';
import {
  DeliveryAttempt,
  Project,
  TestCaseResult,
  TestRun,
  WebhookEndpoint,
} from '../src/models/index.js';
import { registerUser, startTestDatabase } from './helpers.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const newId = () => new mongoose.Types.ObjectId();

describe('analytics', () => {
  let stopDatabase;
  let request;
  let alice;
  let bob;

  const read = async (path, user = alice) =>
    request.get(`/api/analytics${path}`).set(user.auth);

  async function createTarget(user) {
    const project = await Project.create({ owner: user.user.id, name: 'P' });
    const endpoint = await WebhookEndpoint.create({
      project: project._id,
      name: 'E',
      origin: 'https://a.example',
      encryptedUrl: 'v1:x',
      authorisationConfirmedAt: new Date(),
    });
    return { project, endpoint };
  }

  // Stores a run as the worker would leave it behind.
  async function addRun({ project, endpoint }, status, daysAgo, outcomes = [], latencies = []) {
    const count = (outcome) => outcomes.filter((item) => item === outcome).length;
    const [run] = await TestRun.insertMany([
      {
        project: project._id,
        endpoint: endpoint._id,
        suite: newId(),
        triggeredBy: newId(),
        suiteName: `${status} ${daysAgo}`,
        suiteVersion: 1,
        endpointSnapshot: { name: 'E', origin: 'https://a.example', method: 'POST' },
        status,
        summary: {
          total: outcomes.length,
          passed: count('passed'),
          failed: count('failed'),
          inconclusive: count('inconclusive'),
        },
        createdAt: new Date(Date.now() - daysAgo * DAY_MS),
      },
    ]);
    await TestCaseResult.insertMany(
      outcomes.map((outcome, position) => ({
        run: run._id,
        scenarioId: newId(),
        position,
        scenarioName: `case ${position}`,
        scenarioType: 'valid',
        status: outcome,
      })),
    );
    await DeliveryAttempt.insertMany(
      latencies.map((latencyMs, n) => ({
        run: run._id,
        caseResult: newId(),
        deliveryIndex: 0,
        attemptNumber: 1,
        eventId: `e${n}`,
        deliveryId: `d${n}`,
        outcome: latencyMs === null ? 'timeout' : 'response',
        latencyMs: latencyMs ?? 9999,
      })),
    );
    return run;
  }

  before(async () => {
    stopDatabase = await startTestDatabase();
    request = supertest(createApp({ authRateLimit: 1000 }));
    alice = await registerUser(request);
    bob = await registerUser(request);
  });
  after(() => stopDatabase?.());
  beforeEach(async () => {
    const models = [Project, WebhookEndpoint, TestRun, TestCaseResult, DeliveryAttempt];
    await Promise.all(models.map((model) => model.deleteMany()));
  });

  it('shows no data as no data, not as a pass rate', async () => {
    const { status, body } = await read('/overview');

    assert.equal(status, 200);
    assert.equal(body.range, '7d');
    assert.equal(body.endpointCount, 0);
    assert.equal(body.runs.total, 0);
    assert.equal(body.passRate, null);
    assert.equal(body.latency, null);
    assert.equal(body.byDay.length, 7);
    assert.ok(body.byDay.every((day) => day.runs === 0 && day.passRate === null));
    assert.deepEqual(body.recentFailures, []);
  });

  it('counts the known results of the chosen period', async () => {
    const target = await createTarget(alice);
    const failed = await addRun(target, 'failed', 0, ['passed', 'failed', 'failed'], [100, 300, null]);
    await addRun(target, 'passed', 2, ['passed', 'passed'], [200]);
    await addRun(target, 'inconclusive', 2, ['inconclusive']);
    await addRun(target, 'queued', 0);
    await addRun(target, 'cancelled', 1);
    await addRun(target, 'passed', 20, ['passed']);
    await addRun(target, 'passed', 40, ['passed']);
    // None of Bob's records may be counted.
    await addRun(await createTarget(bob), 'failed', 0, ['failed'], [9000]);

    const { body } = await read('/overview?range=7d');
    assert.equal(body.projectCount, 1);
    assert.equal(body.endpointCount, 1);
    assert.deepEqual(body.runs, {
      total: 5,
      queued: 1,
      running: 0,
      passed: 1,
      failed: 1,
      inconclusive: 1,
      cancelled: 1,
    });
    assert.deepEqual(body.cases, { passed: 3, failed: 2, inconclusive: 1 });
    assert.equal(body.passRate, 3 / 5);
    assert.deepEqual(body.latency, { responses: 3, averageMs: 200, slowestMs: 300 });

    const today = new Date().toISOString().slice(0, 10);
    assert.deepEqual(body.byDay.at(-1), {
      date: today,
      runs: 1,
      passed: 1,
      failed: 2,
      inconclusive: 0,
      passRate: 1 / 3,
    });
    assert.deepEqual(body.byDay.map(({ runs }) => runs), [0, 0, 0, 0, 2, 0, 1]);

    assert.deepEqual(
      body.recentFailures.map(({ runId, scenarioName }) => [runId, scenarioName]),
      [
        [failed.id, 'case 1'],
        [failed.id, 'case 2'],
      ],
    );

    const month = (await read('/overview?range=30d')).body;
    assert.equal(month.byDay.length, 30);
    assert.equal(month.cases.passed, 4);
  });

  it('can be limited to one endpoint of the user', async () => {
    const first = await createTarget(alice);
    const second = await createTarget(alice);
    await addRun(first, 'passed', 0, ['passed']);
    await addRun(second, 'failed', 0, ['failed']);

    const path = `/endpoints/${first.endpoint.id}`;
    const { body } = await read(path);
    assert.equal(body.runs.total, 1);
    assert.equal(body.passRate, 1);
    assert.deepEqual(body.recentFailures, []);

    assert.equal((await read(path, bob)).status, 404);
    assert.equal((await read('/endpoints/x')).status, 400);
    assert.equal((await read('/overview?range=1y')).status, 400);
    assert.equal((await request.get('/api/analytics/overview')).status, 401);
    assert.equal((await request.get(`/api/analytics${path}`)).status, 401);
  });
});
