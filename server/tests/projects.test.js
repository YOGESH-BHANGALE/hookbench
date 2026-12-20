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
  TestSuite,
  WebhookEndpoint,
} from '../src/models/index.js';
import { registerUser, startTestDatabase } from './helpers.js';

const CHILD_MODELS = [WebhookEndpoint, TestSuite, TestRun, TestCaseResult, DeliveryAttempt];

// Adds one record of every kind to a project.
async function fillProject(projectId, userId, runStatus) {
  const endpoint = await WebhookEndpoint.create({
    project: projectId,
    name: 'Receiver',
    origin: 'https://example.com',
    encryptedUrl: 'cipher-url',
    authorisationConfirmedAt: new Date(),
  });
  const suite = await TestSuite.create({
    project: projectId,
    endpoint: endpoint._id,
    name: 'Suite',
  });
  const run = await TestRun.create({
    project: projectId,
    suite: suite._id,
    endpoint: endpoint._id,
    triggeredBy: userId,
    suiteVersion: 1,
    status: runStatus,
  });
  const caseResult = await TestCaseResult.create({
    run: run._id,
    scenarioId: new mongoose.Types.ObjectId(),
    position: 0,
    scenarioName: 'Valid',
    scenarioType: 'valid',
    status: 'passed',
  });
  await DeliveryAttempt.create({
    run: run._id,
    caseResult: caseResult._id,
    deliveryIndex: 0,
    attemptNumber: 1,
    eventId: 'event',
    deliveryId: 'delivery',
    outcome: 'response',
  });
}

const countChildren = () => Promise.all(CHILD_MODELS.map((model) => model.countDocuments()));

describe('projects', () => {
  const request = supertest(createApp({ authRateLimit: 1000 }));
  let stopDatabase;
  let alice;
  let bob;

  const createProject = async (user, body = { name: 'Payments' }) => {
    const response = await request.post('/api/projects').set(user.auth).send(body);
    assert.equal(response.status, 201, response.text);
    return response.body.project;
  };

  before(async () => {
    stopDatabase = await startTestDatabase();
    alice = await registerUser(request);
    bob = await registerUser(request);
  });
  after(() => stopDatabase?.());

  beforeEach(async () => {
    await Promise.all([Project, ...CHILD_MODELS].map((model) => model.deleteMany()));
  });

  it('creates, reads, updates and lists projects', async () => {
    const first = await createProject(alice, { name: ' Payments ', description: 'Orders' });
    const second = await createProject(alice, { name: 'Billing' });
    const url = `/api/projects/${first.id}`;

    assert.equal(first.name, 'Payments');
    assert.deepEqual(Object.keys(first).sort(), [
      'createdAt',
      'description',
      'id',
      'name',
      'updatedAt',
    ]);
    assert.deepEqual((await request.get(url).set(alice.auth)).body.project, first);

    const updated = await request.patch(url).set(alice.auth).send({ description: '' });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.project.name, 'Payments');
    assert.equal(updated.body.project.description, '');

    const list = await request.get('/api/projects').set(alice.auth);
    assert.deepEqual(list.body.projects.map((project) => project.id), [second.id, first.id]);
  });

  it('rejects invalid input', async () => {
    const { id } = await createProject(alice);
    const post = (body) => request.post('/api/projects').set(alice.auth).send(body);
    const patch = (body) => request.patch(`/api/projects/${id}`).set(alice.auth).send(body);

    const responses = {
      'missing name': await post({}),
      'blank name': await post({ name: '  ' }),
      'long name': await post({ name: 'a'.repeat(101) }),
      'owner on create': await post({ name: 'Mine', owner: bob.user.id }),
      'empty update': await patch({}),
      'owner on update': await patch({ owner: bob.user.id }),
      'deletingAt on update': await patch({ deletingAt: null }),
      'no body': await request.post('/api/projects').set(alice.auth),
      'malformed ID': await request.get('/api/projects/123').set(alice.auth),
    };

    for (const [name, response] of Object.entries(responses)) {
      assert.equal(response.status, 400, name);
      assert.ok(response.body.details.length > 0, name);
    }
  });

  it('allows at most 50 projects per user', async () => {
    await Project.insertMany(
      Array.from({ length: 49 }, (_, n) => ({ owner: alice.user.id, name: `Project ${n}` })),
    );
    await createProject(alice);

    const response = await request
      .post('/api/projects')
      .set(alice.auth)
      .send({ name: 'One too many' });

    assert.equal(response.status, 409);
    await createProject(bob);

    // Simultaneous requests must not get past the limit together.
    await Project.deleteOne({ owner: alice.user.id });
    await Promise.all(
      Array.from({ length: 5 }, () =>
        request.post('/api/projects').set(alice.auth).send({ name: 'Burst' }),
      ),
    );
    assert.ok((await Project.countDocuments({ owner: alice.user.id })) <= 50);
  });

  describe('ownership', () => {
    it('requires a login on every route', async () => {
      const { id } = await createProject(alice);
      const responses = await Promise.all([
        request.get('/api/projects'),
        request.post('/api/projects').send({ name: 'x' }),
        request.get(`/api/projects/${id}`),
        request.patch(`/api/projects/${id}`).send({ name: 'x' }),
        request.delete(`/api/projects/${id}`),
      ]);

      assert.deepEqual(responses.map((response) => response.status), [401, 401, 401, 401, 401]);
    });

    it("treats another user's project exactly like one that does not exist", async () => {
      const { id } = await createProject(alice);
      await fillProject(id, alice.user.id, 'passed');
      const before = await Project.findById(id).lean();
      const asBob = (projectId) =>
        Promise.all([
          request.get(`/api/projects/${projectId}`).set(bob.auth),
          request.patch(`/api/projects/${projectId}`).set(bob.auth).send({ name: 'Stolen' }),
          request.delete(`/api/projects/${projectId}`).set(bob.auth),
        ]);

      const others = await asBob(id);
      const missing = await asBob(new mongoose.Types.ObjectId().toString());

      for (const [n, response] of others.entries()) {
        assert.equal(response.status, 404);
        assert.deepEqual(response.body, missing[n].body);
      }
      assert.deepEqual(await Project.findById(id).lean(), before);
      assert.deepEqual(await countChildren(), [1, 1, 1, 1, 1]);
    });

    it("lists only the user's own projects", async () => {
      await createProject(alice);

      const response = await request.get('/api/projects').set(bob.auth);

      assert.deepEqual(response.body, { projects: [] });
    });
  });

  describe('deletion', () => {
    const remove = (id) => request.delete(`/api/projects/${id}`).set(alice.auth);

    it("deletes everything in the project and nobody else's records", async () => {
      const mine = await createProject(alice);
      const other = await createProject(bob);
      await fillProject(mine.id, alice.user.id, 'queued');
      await fillProject(other.id, bob.user.id, 'passed');

      const response = await remove(mine.id);

      assert.equal(response.status, 204);
      assert.equal(await Project.exists({ _id: mine.id }), null);
      assert.ok(await Project.exists({ _id: other.id }));
      assert.deepEqual(await countChildren(), [1, 1, 1, 1, 1]);
      assert.equal(await TestRun.countDocuments({ project: other.id }), 1);
    });

    it('refuses while a run is running, removes nothing, and works afterwards', async () => {
      const { id } = await createProject(alice);
      await fillProject(id, alice.user.id, 'running');

      const refused = await remove(id);

      assert.equal(refused.status, 409);
      assert.deepEqual(await countChildren(), [1, 1, 1, 1, 1]);
      assert.equal((await Project.findById(id)).deletingAt, null);

      await TestRun.updateMany({ project: id }, { $set: { status: 'passed' } });
      assert.equal((await remove(id)).status, 204);
    });

    it('can finish a deletion that was interrupted, and blocks changes until then', async () => {
      const { id } = await createProject(alice);
      await fillProject(id, alice.user.id, 'passed');
      // The state left by a crash partway through.
      await Project.updateOne({ _id: id }, { $set: { deletingAt: new Date() } });
      await DeliveryAttempt.deleteMany();

      const update = await request
        .patch(`/api/projects/${id}`)
        .set(alice.auth)
        .send({ name: 'Too late' });

      assert.equal(update.status, 409);
      assert.equal((await remove(id)).status, 204);
      assert.deepEqual(await countChildren(), [0, 0, 0, 0, 0]);
    });
  });
});
