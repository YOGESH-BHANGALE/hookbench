import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import mongoose from 'mongoose';
import supertest from 'supertest';
import { createMockReceiver } from '../scripts/mock-receiver.js';
import { createApp } from '../src/app.js';
import { Project, TestRun, TestSuite, WebhookEndpoint } from '../src/models/index.js';
import { encrypt } from '../src/services/encryption.service.js';
import { createUrlPolicy } from '../src/utils/safeUrl.js';
import { registerUser, startServer, startTestDatabase } from './helpers.js';

const SECRET = 'endpoint-test-secret';
const MASK = '••••••';
const NO_LIMITS = {
  urlSavesPerUser: 1000,
  connectionTestsPerUser: 1000,
  connectionTestsPerDestination: 1000,
};

describe('endpoints', () => {
  let stopDatabase;
  let receiver;
  let requests;
  let policy;
  let request;
  let alice;
  let bob;
  let project;

  // Public-looking names that need no internet access.
  const names = {
    'a.example': ['93.184.215.14'],
    'b.example': ['93.184.215.15'],
    'private.example': ['10.0.0.1'],
  };

  const appWith = (limits) =>
    supertest(createApp({ authRateLimit: 1000, urlPolicy: policy, limits }));
  const clientWith = (urlPolicy) =>
    supertest(createApp({ authRateLimit: 1000, urlPolicy, limits: NO_LIMITS }));

  async function createProject(user) {
    const response = await request.post('/api/projects').set(user.auth).send({ name: 'Project' });
    return response.body.project;
  }

  // A supertest request starts only when it is awaited. Being async, these
  // helpers start it at once and return an ordinary promise.
  async function post(body, { user = alice, projectId = project.id, client = request } = {}) {
    return client.post(`/api/projects/${projectId}/endpoints`).set(user.auth).send(body);
  }

  async function patch(endpoint, body, user = alice) {
    return request
      .patch(`/api/endpoints/${endpoint.id}`)
      .set(user.auth)
      .send({ version: endpoint.version, ...body });
  }

  async function testConnection(endpoint, { user = alice, client = request } = {}) {
    return client.post(`/api/endpoints/${endpoint.id}/test-connection`).set(user.auth);
  }

  const validBody = (overrides) => ({
    name: 'Receiver',
    url: 'https://a.example/hook/PATHTOKEN?token=QUERYTOKEN',
    authorisationConfirmed: true,
    signingSecret: SECRET,
    headers: [{ name: 'Authorization', value: 'Bearer HEADERTOKEN' }],
    ...overrides,
  });

  async function createEndpoint(overrides, options) {
    const response = await post(validBody(overrides), options);
    assert.equal(response.status, 201, response.text);
    return response.body.endpoint;
  }

  // An endpoint that points to the local mock receiver.
  const createLocal = (route, overrides) =>
    createEndpoint({ url: receiver.origin + route, ...overrides });

  const stored = (endpoint) =>
    WebhookEndpoint.findById(endpoint.id).select('+encryptedUrl +headers +encryptedSecret').lean();

  const createRun = (endpoint, status) =>
    TestRun.create({
      project: project.id,
      suite: new mongoose.Types.ObjectId(),
      endpoint: endpoint.id,
      triggeredBy: alice.user.id,
      suiteVersion: 1,
      status,
    });

  before(async () => {
    stopDatabase = await startTestDatabase();
    const server = createMockReceiver({ secret: SECRET });
    server.on('request', (req) => requests.push(req));
    receiver = await startServer(server);
    policy = createUrlPolicy({
      allowedOrigin: receiver.origin,
      blockedRanges: [],
      ownAddresses: () => [],
      resolve: async (hostname) => names[hostname] ?? [],
    });
    request = appWith(NO_LIMITS);
    alice = await registerUser(request);
    bob = await registerUser(request);
  });
  after(async () => {
    await receiver?.close();
    await stopDatabase?.();
  });

  beforeEach(async () => {
    requests = [];
    await Promise.all(
      [Project, WebhookEndpoint, TestSuite, TestRun].map((model) => model.deleteMany()),
    );
    project = await createProject(alice);
  });

  describe('create and read', () => {
    it('returns the settings but never the path, query, secret or header values', async () => {
      const endpoint = await createEndpoint();

      assert.deepEqual(endpoint, {
        id: endpoint.id,
        projectId: project.id,
        name: 'Receiver',
        url: `https://a.example/${MASK}`,
        method: 'POST',
        headers: [{ name: 'Authorization', value: MASK }],
        hasSecret: true,
        signatureHeader: 'X-HookBench-Signature',
        credentialsRequired: false,
        timeoutMs: 5000,
        expectedStatus: { min: 200, max: 299 },
        active: true,
        authorisationConfirmedAt: endpoint.authorisationConfirmedAt,
        version: 1,
        createdAt: endpoint.createdAt,
        updatedAt: endpoint.updatedAt,
      });

      const responses = [
        await request.get(`/api/endpoints/${endpoint.id}`).set(alice.auth),
        await request.get(`/api/projects/${project.id}/endpoints`).set(alice.auth),
        await patch(endpoint, { name: 'Renamed' }),
      ];
      assert.deepEqual(responses[0].body.endpoint, endpoint);
      assert.deepEqual(responses[1].body.endpoints, [endpoint]);
      for (const { status, text } of responses) {
        assert.equal(status, 200);
        assert.doesNotMatch(text, /TOKEN|endpoint-test-secret|v1:|encrypted/);
      }
    });

    it('stores nothing sensitive in readable form', async () => {
      const raw = JSON.stringify(await stored(await createEndpoint()));

      assert.doesNotMatch(raw, /TOKEN|\/hook|endpoint-test-secret|Bearer/);
      assert.match(raw, /"origin":"https:\/\/a\.example"/);
    });

    it('rejects invalid input', async () => {
      const header = (name, value = 'x') => ({ headers: [{ name, value }] });
      const reserved = [
        ...['Host', 'content-length', 'Content-Type', 'Content-Encoding', 'Connection', 'Cookie'],
        ...['Transfer-Encoding', 'Keep-Alive', 'TE', 'Trailer', 'Upgrade', 'Expect'],
        ...['Proxy-Authorization', 'X-HookBench-Event-Id', 'x-hookbench-signature'],
      ];
      const bad = {
        'no confirmation': { authorisationConfirmed: undefined },
        'refused confirmation': { authorisationConfirmed: false },
        'http URL': { url: 'http://a.example/' },
        'loopback URL': { url: 'https://127.0.0.1/' },
        'URL credentials': { url: 'https://user:pass@a.example/' },
        'masked URL': { url: `https://a.example/${MASK}` },
        'masked header': header('X-Key', MASK),
        'masked secret': { signingSecret: MASK.repeat(2) },
        'short secret': { signingSecret: '1234567' },
        'long secret': { signingSecret: 'a'.repeat(257) },
        'header line break': header('X-Key', 'abc\r\nX-Other: 1'),
        'header NUL': header('X-Key', 'a\0b'),
        'header not ASCII': header('X-Key', 'é'),
        'header outer space': header('X-Key', ' a'),
        'header without value': { headers: [{ name: 'X-Key' }] },
        'long header value': header('X-Key', 'a'.repeat(2049)),
        'bad header name': header('X Key'),
        'long header name': header('a'.repeat(101)),
        '__proto__ header': header('__proto__'),
        '__proto__ signature header': { signatureHeader: '__Proto__' },
        'duplicate header': {
          headers: [
            { name: 'X-Key', value: 'a' },
            { name: 'x-key', value: 'b' },
          ],
        },
        'too many headers': {
          headers: Array.from({ length: 11 }, (_, n) => ({ name: `X-${n}`, value: 'a' })),
        },
        'reserved signature header': { signatureHeader: 'Content-Type' },
        'other HookBench signature header': { signatureHeader: 'X-HookBench-Event-Id' },
        'header equal to signature header': { ...header('X-Sig'), signatureHeader: 'x-sig' },
        'timeout too short': { timeoutMs: 999 },
        'timeout too long': { timeoutMs: 10_001 },
        'status range reversed': { expectedStatus: { min: 300, max: 200 } },
        'other method': { method: 'GET' },
        'project in body': { project: project.id },
        ...Object.fromEntries(reserved.map((name) => [`reserved ${name}`, header(name)])),
      };

      for (const [name, overrides] of Object.entries(bad)) {
        const response = await post(validBody(overrides));
        assert.equal(response.status, 400, name);
        assert.ok(response.body.details.length > 0, name);
      }
      assert.equal(await WebhookEndpoint.countDocuments(), 0);
    });

    it('accepts values exactly at the limits', async () => {
      const endpoint = await createEndpoint({
        signingSecret: 'a'.repeat(256),
        headers: Array.from({ length: 10 }, (_, n) => ({
          name: `X-${n}`.padEnd(100, 'a'),
          value: 'a'.repeat(2048),
        })),
        timeoutMs: 10_000,
      });
      assert.equal(endpoint.headers.length, 10);
    });

    it('gives private and nonexistent hosts the same answer', async () => {
      const hidden = await post(validBody({ url: 'https://private.example/' }));
      const missing = await post(validBody({ url: 'https://missing.example/' }));

      assert.equal(hidden.status, 400);
      assert.deepEqual(hidden.body, missing.body);
      assert.equal(hidden.body.details[0].path, 'url');
    });

    it('allows at most 50 endpoints per project', async () => {
      await WebhookEndpoint.insertMany(
        Array.from({ length: 50 }, (_, n) => ({
          project: project.id,
          name: `Endpoint ${n}`,
          origin: 'https://a.example',
          encryptedUrl: 'x',
          authorisationConfirmedAt: new Date(),
        })),
      );
      assert.equal((await post(validBody())).status, 409);

      // Simultaneous requests must not get past the limit together.
      await WebhookEndpoint.deleteOne({ project: project.id });
      await Promise.all(Array.from({ length: 5 }, () => post(validBody())));
      assert.ok((await WebhookEndpoint.countDocuments({ project: project.id })) <= 50);
    });
  });

  describe('update', () => {
    it('keeps credentials when only other settings change', async () => {
      const endpoint = await createEndpoint();
      const before = await stored(endpoint);

      const { status, body } = await patch(endpoint, {
        name: 'Renamed',
        timeoutMs: 2000,
        // Same URL, written with its default port.
        url: 'https://a.example:443/hook/PATHTOKEN?token=QUERYTOKEN',
        headers: [{ name: 'authorization' }, { name: 'X-New', value: 'new' }],
      });
      const after = await stored(endpoint);

      assert.equal(status, 200);
      assert.equal(body.endpoint.version, 2);
      assert.equal(body.endpoint.credentialsRequired, false);
      assert.equal(after.encryptedSecret, before.encryptedSecret);
      assert.equal(after.encryptedUrl, before.encryptedUrl);
      assert.equal(after.headers[0].encryptedValue, before.headers[0].encryptedValue);
      assert.equal(after.headers.length, 2);
    });

    it('can remove the secret and the headers', async () => {
      const endpoint = await createEndpoint();
      const { body } = await patch(endpoint, { signingSecret: null, headers: [] });

      assert.equal(body.endpoint.hasSecret, false);
      assert.deepEqual(body.endpoint.headers, []);
      assert.equal((await stored(endpoint)).encryptedSecret, undefined);
    });

    it('clears credentials on any URL change and blocks sending', async () => {
      const urls = {
        path: 'https://a.example/hook/other?token=QUERYTOKEN',
        query: 'https://a.example/hook/PATHTOKEN?token=other',
        port: 'https://a.example:8443/hook/PATHTOKEN?token=QUERYTOKEN',
        host: 'https://b.example/hook/PATHTOKEN?token=QUERYTOKEN',
      };
      for (const [name, url] of Object.entries(urls)) {
        const endpoint = await createEndpoint();

        const unconfirmed = await patch(endpoint, { url });
        assert.equal(unconfirmed.status, 400, name);
        assert.equal(unconfirmed.body.details[0].path, 'authorisationConfirmed', name);
        assert.equal((await stored(endpoint)).version, 1, name);

        const changed = await patch(endpoint, { url, authorisationConfirmed: true });
        assert.equal(changed.status, 200, name);
        assert.equal(changed.body.endpoint.credentialsRequired, true, name);
        assert.ok(
          changed.body.endpoint.authorisationConfirmedAt > endpoint.authorisationConfirmedAt,
          name,
        );
        const after = await stored(endpoint);
        assert.equal(after.encryptedSecret, undefined, name);
        assert.deepEqual(after.headers, [], name);

        const blocked = await testConnection(endpoint);
        assert.equal(blocked.status, 409, name);
        assert.equal(blocked.body.code, 'credentials_required', name);
      }
    });

    it('never reuses a stored header value for a new URL', async () => {
      const endpoint = await createEndpoint();
      const before = await stored(endpoint);

      const response = await patch(endpoint, {
        url: 'https://b.example/',
        authorisationConfirmed: true,
        signingSecret: 'new-secret',
        headers: [{ name: 'Authorization' }],
      });

      assert.equal(response.status, 400);
      assert.equal(response.body.details[0].path, 'headers.0.value');
      assert.deepEqual(await stored(endpoint), before);
    });

    it('stays blocked until both the secret and the headers are answered', async () => {
      let endpoint = await createEndpoint();
      const change = async (body) => {
        const response = await patch(endpoint, body);
        assert.equal(response.status, 200, response.text);
        endpoint = response.body.endpoint;
        return endpoint.credentialsRequired;
      };

      const confirmed = { authorisationConfirmed: true };
      assert.equal(await change({ url: 'https://b.example/', ...confirmed }), true);
      // A second change finds nothing to clear, but must not lift the block.
      assert.equal(await change({ url: 'https://a.example/', ...confirmed }), true);
      assert.equal(await change({ signingSecret: 'new-secret' }), true);
      assert.equal(await change({ name: 'Renamed' }), true);
      // "None needed" is an answer too, and removes what was stored.
      assert.equal(await change({ signingSecret: null, headers: [] }), false);
      assert.equal((await stored(endpoint)).encryptedSecret, undefined);
    });

    it('accepts a new URL together with new credentials, or with none to lose', async () => {
      const endpoint = await createEndpoint();
      const together = await patch(endpoint, {
        url: `${receiver.origin}/webhook`,
        authorisationConfirmed: true,
        signingSecret: SECRET,
        headers: [],
      });
      assert.equal(together.body.endpoint.credentialsRequired, false);
      // The new secret can be decrypted for the new origin.
      assert.equal((await testConnection(endpoint)).body.result.status, 200);

      const plain = await createEndpoint({ signingSecret: null, headers: [] });
      const changed = await patch(plain, { url: 'https://b.example/', authorisationConfirmed: true });
      assert.equal(changed.body.endpoint.credentialsRequired, false);
    });

    it('rejects invalid updates', async () => {
      const endpoint = await createEndpoint();
      const bad = {
        'no version': { version: undefined, name: 'x' },
        'nothing to change': {},
        'only a confirmation': { authorisationConfirmed: true },
        'masked URL': { url: `https://a.example/${MASK}` },
        'masked header': { headers: [{ name: 'Authorization', value: MASK }] },
        'unknown header without value': { headers: [{ name: 'X-Unknown' }] },
        'signature header used by a custom header': { signatureHeader: 'authorization' },
        'project change': { project: new mongoose.Types.ObjectId().toString() },
        'cleared block': { credentialsRequired: false },
      };
      for (const [name, body] of Object.entries(bad)) {
        assert.equal((await patch(endpoint, body)).status, 400, name);
      }
      assert.equal((await stored(endpoint)).version, 1);
    });
  });

  describe('simultaneous updates', () => {
    it('refuses an update based on an old version', async () => {
      const endpoint = await createEndpoint();
      const responses = await Promise.all([
        patch(endpoint, { name: 'First' }),
        patch(endpoint, { name: 'Second' }),
      ]);

      assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409]);
      const late = await patch(endpoint, { name: 'Late' });
      assert.equal(late.status, 409);
      assert.equal(late.body.code, 'version_conflict');
    });

    it('never joins old credentials with a new URL', async () => {
      const endpoint = await createEndpoint();

      // The header update reads the endpoint and then checks its project. Holding
      // up that check lets a URL change finish between the read and the write.
      const original = Project.findOne;
      let urlChange;
      const paused = mock.method(Project, 'findOne', function findOne(...args) {
        paused.mock.restore();
        urlChange = patch(endpoint, {
          url: 'https://b.example/',
          authorisationConfirmed: true,
        });
        return urlChange.then(() => original.apply(this, args));
      });
      const stale = await patch(endpoint, { headers: [{ name: 'Authorization' }] });

      assert.equal((await urlChange).status, 200);
      assert.equal(stale.status, 409);
      const after = await stored(endpoint);
      assert.equal(after.origin, 'https://b.example');
      assert.equal(after.encryptedSecret, undefined);
      assert.deepEqual(after.headers, []);
      assert.equal(after.credentialsRequired, true);
    });
  });

  describe('delete', () => {
    const remove = (endpoint) => request.delete(`/api/endpoints/${endpoint.id}`).set(alice.auth);

    it('deletes an unused endpoint', async () => {
      const endpoint = await createEndpoint();

      assert.equal((await remove(endpoint)).status, 204);
      assert.equal((await remove(endpoint)).status, 404);
    });

    it('refuses while a suite or an unfinished run uses it', async () => {
      const endpoint = await createEndpoint();
      const suite = await TestSuite.create({
        project: project.id,
        endpoint: endpoint.id,
        name: 'Suite',
      });
      assert.equal((await remove(endpoint)).status, 409);
      await suite.deleteOne();

      const run = await createRun(endpoint, 'queued');
      assert.equal((await remove(endpoint)).status, 409);
      await TestRun.updateOne({ _id: run._id }, { $set: { status: 'passed' } });
      assert.equal((await remove(endpoint)).status, 204);
    });

    it('allows no changes while the project is being deleted', async () => {
      const endpoint = await createLocal('/ok');
      await Project.updateOne({ _id: project.id }, { $set: { deletingAt: new Date() } });

      assert.equal((await post(validBody())).status, 409);
      assert.equal((await patch(endpoint, { name: 'x' })).status, 409);
      assert.equal((await testConnection(endpoint)).status, 409);
    });

    it('leaves nothing behind if the project is deleted during creation', async () => {
      const slowPolicy = {
        ...policy,
        async check(url) {
          await request.delete(`/api/projects/${project.id}`).set(alice.auth);
          return policy.check(url);
        },
      };
      const client = clientWith(slowPolicy);

      assert.equal((await post(validBody(), { client })).status, 409);
      assert.equal(await WebhookEndpoint.countDocuments(), 0);
    });
  });

  describe('ownership', () => {
    it('requires a login on every route', async () => {
      const { id } = await createEndpoint();
      const responses = await Promise.all([
        request.get(`/api/projects/${project.id}/endpoints`),
        request.post(`/api/projects/${project.id}/endpoints`).send(validBody()),
        request.get(`/api/endpoints/${id}`),
        request.patch(`/api/endpoints/${id}`).send({ version: 1, name: 'x' }),
        request.delete(`/api/endpoints/${id}`),
        request.post(`/api/endpoints/${id}/test-connection`),
      ]);
      for (const { status } of responses) assert.equal(status, 401);
    });

    it("treats another user's records exactly like missing ones", async () => {
      const endpoint = await createLocal('/ok');
      const before = await stored(endpoint);
      const asBob = (projectId, id) =>
        Promise.all([
          request.get(`/api/projects/${projectId}/endpoints`).set(bob.auth),
          post(validBody(), { user: bob, projectId }),
          request.get(`/api/endpoints/${id}`).set(bob.auth),
          patch({ id, version: 1 }, { name: 'Stolen' }, bob),
          request.delete(`/api/endpoints/${id}`).set(bob.auth),
          testConnection({ id }, { user: bob }),
        ]);

      const others = await asBob(project.id, endpoint.id);
      const newId = () => new mongoose.Types.ObjectId().toString();
      const missing = await asBob(newId(), newId());

      for (const [n, response] of others.entries()) {
        assert.equal(response.status, 404, `request ${n}`);
        assert.deepEqual(response.body, missing[n].body);
      }
      assert.deepEqual(await stored(endpoint), before);
      assert.equal(requests.length, 0);
    });
  });

  describe('connection test', () => {
    it('sends one signed ping with the stored headers and returns only the result', async () => {
      const endpoint = await createLocal('/webhook?token=QUERYTOKEN');
      const response = await testConnection(endpoint);

      assert.equal(response.status, 200);
      assert.deepEqual(Object.keys(response.body.result).sort(), ['latencyMs', 'outcome', 'status']);
      // The mock receiver answers 200 only if the signature is correct.
      assert.equal(response.body.result.status, 200);
      assert.doesNotMatch(response.text, /TOKEN/);

      assert.equal(requests.length, 1);
      assert.equal(requests[0].method, 'POST');
      assert.equal(requests[0].url, '/webhook?token=QUERYTOKEN');
      assert.equal(requests[0].headers.authorization, 'Bearer HEADERTOKEN');
      assert.equal(requests[0].headers['x-hookbench-event-type'], 'hookbench.ping');
    });

    it('reports an error status and a timeout without retrying', async () => {
      const failing = await testConnection(await createLocal('/error'));
      assert.equal(failing.body.result.status, 500);

      const slow = await testConnection(await createLocal('/slow?ms=5000', { timeoutMs: 1000 }));
      assert.equal(slow.status, 200);
      assert.equal(slow.body.result.outcome, 'timeout');
      assert.ok(slow.body.result.latencyMs < 3000);
      assert.equal(requests.length, 2);
    });

    it('sends nothing if the host has become private since it was saved', async () => {
      names['moving.example'] = ['93.184.215.14'];
      const { port } = new URL(receiver.origin);
      const endpoint = await createEndpoint({ url: `https://moving.example:${port}/` });
      names['moving.example'] = ['127.0.0.1'];

      const { body } = await testConnection(endpoint);

      assert.equal(body.result.errorCode, 'DESTINATION_UNAVAILABLE');
      assert.equal(requests.length, 0);
    });

    it('refuses an inactive endpoint and one with a running run', async () => {
      const inactive = await createLocal('/ok', { active: false });
      assert.equal((await testConnection(inactive)).status, 409);

      const busy = await createLocal('/ok');
      await createRun(busy, 'running');
      assert.equal((await testConnection(busy)).status, 409);
      assert.equal(requests.length, 0);
    });

    it('sends nothing if any stored value cannot be decrypted', async () => {
      const key = randomBytes(32);
      const { origin } = receiver;
      const damage = {
        secret: (endpointId) => ({
          encryptedSecret: encrypt('value', { endpointId, field: 'secret', origin }, key),
        }),
        header: (endpointId) => ({
          'headers.0.encryptedValue': encrypt(
            'value',
            { endpointId, field: 'header', headerName: 'Authorization', origin },
            key,
          ),
        }),
        url: (endpointId) => ({
          encryptedUrl: encrypt(`${origin}/ok`, { endpointId, field: 'url', origin }, key),
        }),
        origin: () => ({ origin: 'https://a.example' }),
      };

      for (const [name, change] of Object.entries(damage)) {
        const endpoint = await createLocal('/ok');
        await WebhookEndpoint.updateOne({ _id: endpoint.id }, { $set: change(endpoint.id) });

        const response = await testConnection(endpoint);
        assert.equal(response.status, 409, name);
        assert.equal(response.body.code, 'credentials_unreadable', name);

        // Entering the same URL again repairs the endpoint.
        const repaired = await patch(endpoint, {
          url: `${origin}/webhook`,
          authorisationConfirmed: true,
          signingSecret: SECRET,
          headers: [],
        });
        assert.equal(repaired.status, 200, name);
        assert.equal((await testConnection(endpoint)).body.result.status, 200, name);
        requests.pop();
      }
      assert.equal(requests.length, 0);
    });

    it('takes less than 10 seconds in total, including the checks before it', async () => {
      const endpoint = await createLocal('/slow?ms=3000');
      // Pretend that the database query takes 9 seconds.
      const now = Date.now;
      let delay = 0;
      const clock = mock.method(Date, 'now', () => now() + delay);
      const query = mock.method(TestRun, 'exists', async () => {
        delay = 9000;
        return null;
      });

      const { body } = await testConnection(endpoint);
      query.mock.restore();
      clock.mock.restore();

      assert.equal(body.result.outcome, 'timeout');
      assert.ok(body.result.latencyMs < 1000, `took ${body.result.latencyMs} ms`);
    });

    it('uses the old URL with the old secret if both change during the test', async () => {
      const endpoint = await createLocal('/webhook?v=old');
      const original = Project.findOne;
      const paused = mock.method(Project, 'findOne', async function findOne(...args) {
        paused.mock.restore();
        const changed = await patch(endpoint, {
          url: `${receiver.origin}/ok?v=new`,
          authorisationConfirmed: true,
          signingSecret: 'another-secret',
          headers: [],
        });
        assert.equal(changed.status, 200);
        return original.apply(this, args);
      });

      // 200 from /webhook proves that the request was signed with the old secret.
      assert.equal((await testConnection(endpoint)).body.result.status, 200);
      assert.equal(requests.length, 1);
      assert.equal(requests[0].url, '/webhook?v=old');
      assert.equal(requests[0].headers.authorization, 'Bearer HEADERTOKEN');
    });

    it('never logs or returns a secret, whichever step fails', async () => {
      const endpoint = await createLocal('/ok/PATHTOKEN?token=QUERYTOKEN');
      const detail = `${receiver.origin}/ok/PATHTOKEN Bearer HEADERTOKEN endpoint-test-secret`;
      const fail = () => {
        throw Object.assign(new Error(detail), { cause: new Error(detail), input: detail });
      };
      const brokenPolicy = (part) => ({ ...policy, [part]: fail });
      const { port } = new URL(receiver.origin);
      names['hidden.example'] = ['93.184.215.14'];
      const named = await createEndpoint({ url: `https://hidden.example:${port}/PATHTOKEN` });
      // Passes encryption but is refused by the network layer.
      const badHeader = await createLocal('/ok');
      const context = { endpointId: badHeader.id, field: 'header', origin: receiver.origin };
      await WebhookEndpoint.updateOne(
        { _id: badHeader.id },
        {
          $set: {
            'headers.0.encryptedValue': encrypt('HEADERTOKEN\nX: 1', {
              ...context,
              headerName: 'Authorization',
            }),
          },
        },
      );

      const steps = {
        database: () => {
          const broken = mock.method(TestRun, 'exists', fail);
          return testConnection(endpoint).finally(() => broken.mock.restore());
        },
        'URL check on save': () =>
          post(validBody(), { client: clientWith(brokenPolicy('check')) }),
        'URL check before sending': () =>
          testConnection(endpoint, { client: clientWith(brokenPolicy('parse')) }),
        DNS: () => testConnection(named, { client: clientWith(brokenPolicy('lookup')) }),
        'network layer': () => testConnection(badHeader),
      };

      for (const [name, run] of Object.entries(steps)) {
        const logged = [];
        const spies = ['log', 'warn', 'error'].map((level) =>
          mock.method(console, level, (...args) => logged.push(args.map(String).join(' '))),
        );
        const response = await run();
        for (const spy of spies) spy.mock.restore();

        const output = response.text + logged.join('\n');
        assert.doesNotMatch(output, /TOKEN|endpoint-test-secret/, name);
        assert.ok(response.status === 500 || response.body.result.outcome === 'network_error', name);
      }
      assert.equal(requests.length, 0);
    });

    it('logs one safe entry for an unexpected error', async () => {
      const endpoint = await createLocal('/ok/PATHTOKEN?token=QUERYTOKEN');
      const logged = [];
      const spies = ['log', 'warn', 'error'].map((level) =>
        mock.method(console, level, (...args) => logged.push(args.map(String).join(' '))),
      );
      const broken = mock.method(TestRun, 'exists', () => {
        throw new Error(`failed for ${receiver.origin}/ok/PATHTOKEN and Bearer HEADERTOKEN`);
      });

      const response = await testConnection(endpoint);
      for (const spy of [...spies, broken]) spy.mock.restore();

      assert.equal(response.status, 500);
      assert.equal(logged.length, 1);
      assert.doesNotMatch(logged.join('\n'), /TOKEN|endpoint-test-secret/);
    });
  });

  describe('limits', () => {
    it('allows 5 connection tests per minute per user', async () => {
      const client = appWith();
      const endpoint = await createLocal('/ok');
      const statuses = [];
      for (let n = 0; n < 6; n += 1) {
        statuses.push((await testConnection(endpoint, { client })).status);
      }
      const blocked = await testConnection(endpoint, { client });

      assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429]);
      assert.equal(blocked.body.error, 'Too many requests, try again later');
      assert.ok(Number(blocked.headers['retry-after']) > 0);
      assert.equal(requests.length, 5);
    });

    it('allows 10 per minute per host for all users together', async () => {
      const client = appWith();
      const bobsProject = await createProject(bob);
      const carol = await registerUser(request);
      const mine = await createLocal('/ok');
      const bobs = await createEndpoint(
        { url: `${receiver.origin}/webhook` },
        { user: bob, projectId: bobsProject.id },
      );
      // Carol does not own this endpoint, so her requests must not count.
      for (let n = 0; n < 3; n += 1) {
        assert.equal((await testConnection(mine, { user: carol, client })).status, 404);
      }
      for (let n = 0; n < 5; n += 1) {
        assert.equal((await testConnection(mine, { client })).status, 200);
        assert.equal((await testConnection(bobs, { user: bob, client })).status, 200);
      }

      const carolsProject = await createProject(carol);
      const carols = await createEndpoint(
        { url: `${receiver.origin}/error` },
        { user: carol, projectId: carolsProject.id },
      );
      assert.equal((await testConnection(carols, { user: carol, client })).status, 429);
      assert.equal(requests.length, 10);
    });

    it('allows 20 URL saves per minute but does not count other edits', async () => {
      const client = appWith();
      const endpoint = await createEndpoint();
      for (let n = 0; n < 20; n += 1) {
        // Invalid saves count too.
        assert.equal((await post({}, { client })).status, 400);
      }
      assert.equal((await post(validBody(), { client })).status, 429);

      const send = (body) =>
        client.patch(`/api/endpoints/${endpoint.id}`).set(alice.auth).send({ version: 1, ...body });
      assert.equal((await send({ url: 'https://b.example/' })).status, 429);
      assert.equal((await send({ name: 'Renamed' })).status, 200);
    });

    it('starts counting again after the time window', async () => {
      const client = appWith({ connectionTestsPerUser: 1, windowMs: 300 });
      const endpoint = await createLocal('/ok');

      assert.equal((await testConnection(endpoint, { client })).status, 200);
      assert.equal((await testConnection(endpoint, { client })).status, 429);
      await new Promise((resolve) => setTimeout(resolve, 350));
      assert.equal((await testConnection(endpoint, { client })).status, 200);
    });

    it('counts different ports of one host together', async (t) => {
      const second = await startServer(http.createServer((req, res) => res.end()));
      t.after(() => second.close());
      // Allows both local servers, which the real policy never does.
      const bothPorts = {
        ...policy,
        parse: (url) => new URL(url),
        check: async (url) => new URL(url),
      };
      const client = supertest(
        createApp({
          authRateLimit: 1000,
          urlPolicy: bothPorts,
          limits: { ...NO_LIMITS, connectionTestsPerDestination: 1 },
        }),
      );
      const first = await createLocal('/ok');
      const { body } = await post(validBody({ url: `${second.origin}/` }), { client });

      assert.equal((await testConnection(first, { client })).status, 200);
      assert.equal((await testConnection(body.endpoint, { client })).status, 429);
    });

    async function waitUntil(condition) {
      const deadline = Date.now() + 5000;
      while (!condition()) {
        assert.ok(Date.now() < deadline, 'waited too long');
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    }

    it('runs 2 connection tests per user and 5 in total at once', async (t) => {
      const waiting = [];
      const held = await startServer(http.createServer((req, res) => waiting.push(res)));
      t.after(() => held.close());
      const client = clientWith(createUrlPolicy({ allowedOrigin: held.origin }));
      const users = [alice, bob, await registerUser(request)];
      const tests = [];
      for (const user of users) {
        const { id: projectId } = await createProject(user);
        const url = `${held.origin}/`;
        const { body } = await post(validBody({ url }), { user, projectId, client });
        tests.push(() => testConnection(body.endpoint, { user, client }));
      }
      const [byAlice, byBob, byCarol] = tests;

      const open = [byAlice(), byAlice()];
      await waitUntil(() => waiting.length === 2);
      const third = await byAlice();
      // Alice has used up her own places, but not anyone else's.
      open.push(byBob(), byBob(), byCarol());
      await waitUntil(() => waiting.length === 5);
      const sixth = await byCarol();

      for (const response of waiting) response.end();
      const finished = await Promise.all(open);
      assert.deepEqual([third.status, sixth.status], [429, 429]);
      assert.equal(third.headers['retry-after'], '1');
      assert.deepEqual(finished.map(({ status }) => status), [200, 200, 200, 200, 200]);

      // All places are free again.
      const again = byAlice();
      await waitUntil(() => waiting.length === 6);
      waiting.at(-1).end();
      assert.equal((await again).status, 200);
    });

    it('runs 2 URL checks per user and 10 in total at once', async () => {
      const waiting = [];
      const client = clientWith({
        ...policy,
        check: (url) => new Promise((resolve) => waiting.push(() => resolve(new URL(url)))),
      });
      const savers = [];
      for (let n = 0; n < 6; n += 1) {
        const user = await registerUser(request);
        const { id: projectId } = await createProject(user);
        savers.push(() => post(validBody(), { user, projectId, client }));
      }

      // A check that is wrongly allowed would wait forever, so end it after a while.
      const expectRefused = async (save) => {
        const saving = save();
        const timer = setTimeout(() => waiting.at(-1)(), 500);
        assert.equal((await saving).status, 429);
        clearTimeout(timer);
      };

      const open = [savers[0](), savers[0]()];
      await waitUntil(() => waiting.length === 2);
      await expectRefused(savers[0]);

      open.push(...savers.slice(1, 5).flatMap((save) => [save(), save()]));
      await waitUntil(() => waiting.length === 10);
      await expectRefused(savers[5]);

      for (const finish of waiting) finish();
      for (const { status } of await Promise.all(open)) assert.equal(status, 201);
    });
  });
});
