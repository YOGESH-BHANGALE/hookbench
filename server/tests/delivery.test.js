import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { buildHeaders, sendRequest } from '../src/services/delivery.service.js';
import { createUrlPolicy } from '../src/utils/safeUrl.js';
import { startServer } from './helpers.js';

const event = { id: 'event-1', type: 'order.paid', body: '{ "id":12345678901234567890 }' };

describe('request headers', () => {
  const build = (options) => Object.fromEntries(buildHeaders({ event, ...options }));

  it('signs the exact body under the configured header name', () => {
    const headers = build({
      attempt: 2,
      headers: [{ name: 'X-Api-Key', value: 'key' }],
      secret: 'test-secret',
      signatureHeader: 'X-Custom-Signature',
    });

    const digest = createHmac('sha256', 'test-secret').update(event.body).digest('hex');
    assert.equal(headers['X-Custom-Signature'], `sha256=${digest}`);
    assert.equal(headers['X-HookBench-Signature'], undefined);
    assert.equal(headers['X-Api-Key'], 'key');
    assert.equal(headers['X-HookBench-Event-Id'], 'event-1');
    assert.equal(headers['X-HookBench-Event-Type'], 'order.paid');
    assert.equal(headers['X-HookBench-Attempt'], '2');
    assert.match(headers['X-HookBench-Delivery-Id'], /^[0-9a-f-]{36}$/);
  });

  it('sends no signature without a secret, and a new delivery ID every time', () => {
    const first = build({ signatureHeader: 'X-HookBench-Signature' });
    const second = build({ signatureHeader: 'X-HookBench-Signature' });

    assert.equal(first['X-HookBench-Signature'], undefined);
    assert.notEqual(first['X-HookBench-Delivery-Id'], second['X-HookBench-Delivery-Id']);
  });

  it('never loses a header because of its name', () => {
    const list = buildHeaders({ event, secret: 'test-secret', signatureHeader: '__proto__' });
    assert.ok(list.some(([name, value]) => name === '__proto__' && /^sha256=/.test(value)));
  });

  it('lets a custom User-Agent replace the default one', () => {
    const list = buildHeaders({ event, headers: [{ name: 'user-agent', value: 'Mine' }] });
    const agents = list.filter(([name]) => name.toLowerCase() === 'user-agent');
    assert.deepEqual(agents, [['user-agent', 'Mine']]);
  });
});

describe('sending a request', () => {
  let receiver;
  let other;
  let requests;
  let otherRequests;
  let names;
  let policy;

  const send = (url, options = {}) =>
    sendRequest({
      url,
      urlPolicy: policy,
      headers: buildHeaders({ event, signatureHeader: 'X-HookBench-Signature' }),
      body: event.body,
      timeoutMs: 2000,
      ...options,
    });

  before(async () => {
    other = await startServer(
      http.createServer((req, res) => {
        otherRequests += 1;
        res.end();
      }),
    );
    receiver = await startServer(
      http.createServer((req, res) => {
        const chunks = [];
        req.on('data', (chunk) => chunks.push(chunk));
        req.on('end', () => {
          requests.push({ headers: req.headers, body: Buffer.concat(chunks).toString() });
          if (req.url === '/redirect') {
            res.writeHead(302, { Location: `${other.origin}/internal` }).end();
          } else if (req.url === '/silent') {
            // Never answers.
          } else if (req.url === '/stall') {
            res.writeHead(200).write('partial');
          } else if (req.url === '/endless') {
            const timer = setInterval(() => res.write('x'.repeat(16 * 1024)), 1);
            res.on('close', () => clearInterval(timer));
          } else if (req.url === '/drop') {
            req.socket.destroy();
          } else {
            res.writeHead(201, { 'X-Reply': 'yes' }).end('done');
          }
        });
      }),
    );
  });
  after(() => Promise.all([receiver.close(), other.close()]));

  beforeEach(() => {
    requests = [];
    otherRequests = 0;
    names = {};
    policy = createUrlPolicy({
      allowedOrigin: receiver.origin,
      blockedRanges: [],
      resolve: async (hostname) => names[hostname] ?? [],
    });
  });

  it('sends the exact body and returns the response', async () => {
    const result = await send(`${receiver.origin}/`);

    assert.equal(result.outcome, 'response');
    assert.equal(result.status, 201);
    assert.equal(result.headers.get('x-reply'), 'yes');
    assert.equal(result.body, 'done');
    assert.equal(result.truncated, false);
    assert.ok(result.latencyMs >= 0);
    assert.equal(requests[0].body, event.body);
    assert.equal(requests[0].headers['content-type'], 'application/json');
  });

  it('does not follow a redirect', async () => {
    const result = await send(`${receiver.origin}/redirect`);

    assert.equal(result.status, 302);
    assert.equal(otherRequests, 0);
  });

  it('stops reading an endless body', async () => {
    const result = await send(`${receiver.origin}/endless`);

    assert.equal(result.outcome, 'response');
    assert.equal(result.truncated, true);
    assert.equal(result.body.length, 32 * 1024);
  });

  it('times out while waiting for an answer and while reading it', async () => {
    for (const route of ['/silent', '/stall']) {
      const result = await send(receiver.origin + route, { timeoutMs: 200 });

      assert.equal(result.outcome, 'timeout', route);
      assert.equal(result.errorCode, 'TIMEOUT', route);
      assert.ok(result.latencyMs < 1500, route);
    }
  });

  it('can be stopped from outside', async () => {
    const result = await send(`${receiver.origin}/silent`, { signal: AbortSignal.timeout(100) });

    assert.equal(result.outcome, 'aborted');
  });

  it('reports network problems as fixed codes', async () => {
    const dropped = await send(`${receiver.origin}/drop`);
    assert.deepEqual([dropped.outcome, dropped.errorCode], ['network_error', 'CONNECTION_CLOSED']);

    const closed = await startServer(http.createServer());
    await closed.close();
    policy = createUrlPolicy({ allowedOrigin: closed.origin });
    const refused = await send(`${closed.origin}/`);
    assert.deepEqual([refused.outcome, refused.errorCode], ['network_error', 'CONNECTION_REFUSED']);
  });

  it('never returns the text of an error, which can contain a secret', async () => {
    const result = await send(`${receiver.origin}/`, { headers: { 'X-Key': 'abc\nSENTINEL' } });

    assert.equal(result.outcome, 'network_error');
    assert.doesNotMatch(JSON.stringify(result), /SENTINEL/);
  });

  it('gives private, missing, unanswered and forbidden destinations the same result', async () => {
    const { port } = new URL(receiver.origin);
    names['private.example'] = ['127.0.0.1'];
    const strict = createUrlPolicy({ allowedOrigin: undefined, resolve: async () => [] });
    const unanswered = createUrlPolicy({ resolve: () => new Promise(() => {}) });

    const results = await Promise.all([
      send(`https://private.example:${port}/`),
      send('https://missing.example/'),
      send('https://slow.example/', { urlPolicy: unanswered, timeoutMs: 200 }),
      send('https://127.0.0.1/'),
      // Saved while the local origin was allowed, and no longer allowed now.
      send(`${receiver.origin}/`, { urlPolicy: strict }),
    ]);

    for (const { outcome, errorCode } of results) {
      assert.deepEqual([outcome, errorCode], ['network_error', 'DESTINATION_UNAVAILABLE']);
    }
    assert.equal(requests.length, 0);
  });

  it('opens no connection if DNS answers after the timeout', async (t) => {
    let connections = 0;
    const server = http.createServer().on('connection', () => (connections += 1));
    const local = await startServer(server);
    t.after(() => local.close());
    const { port } = new URL(local.origin);
    const answer = [{ address: '127.0.0.1', family: 4 }];
    const latePolicy = {
      parse: (url) => new URL(url),
      lookup: (name, options, done) => setTimeout(() => done(null, answer), 200),
    };

    const result = await send(`http://late.example:${port}/`, {
      urlPolicy: latePolicy,
      timeoutMs: 100,
    });
    await new Promise((resolve) => setTimeout(resolve, 300));

    assert.equal(result.errorCode, 'DESTINATION_UNAVAILABLE');
    assert.equal(connections, 0);
  });

  it('blocks a name that was public when saved and is private when connecting', async () => {
    const { port } = new URL(receiver.origin);
    names['rebind.example'] = ['93.184.215.14'];
    const { href } = await policy.check(`https://rebind.example:${port}/`);

    names['rebind.example'] = ['127.0.0.1'];
    const result = await send(href);

    assert.equal(result.errorCode, 'DESTINATION_UNAVAILABLE');
    assert.equal(requests.length, 0);
  });
});

// Needs openssl to make a throwaway certificate, so no private key is stored in
// the repository.
const hasOpenssl = spawnSync('openssl', ['version']).status === 0;

// Skipping is fine on a developer's computer, but CI must always run this.
const skip = !hasOpenssl && !process.env.CI && 'openssl is not installed';

describe('HTTPS', { skip }, () => {
  let folder;
  let server;
  let received = 0;

  before(async () => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hookbench-tls-'));
    const [key, cert] = ['key.pem', 'cert.pem'].map((name) => path.join(folder, name));
    const made = spawnSync(
      'openssl',
      [
        ...['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1'],
        ...['-subj', '/CN=pin.example', '-addext', 'subjectAltName=DNS:pin.example'],
        ...['-keyout', key, '-out', cert],
      ],
      { encoding: 'utf8', env: { ...process.env, MSYS_NO_PATHCONV: '1', MSYS2_ARG_CONV_EXCL: '*' } },
    );
    assert.equal(made.status, 0, made.stderr);

    server = await startServer(
      https.createServer(
        { key: fs.readFileSync(key), cert: fs.readFileSync(cert) },
        (req, res) => {
          received += 1;
          res.end(req.headers.host);
        },
      ),
    );
  });
  after(async () => {
    await server?.close();
    fs.rmSync(folder, { recursive: true, force: true });
  });

  // Node reads extra trusted certificates only at startup, so this needs a new
  // process. The stand-in policy sends every name to the local server.
  async function sendFromNewProcess(hostname, trusted) {
    const { port } = new URL(server.origin);
    const script = `
      import { sendRequest } from './src/services/delivery.service.js';
      const urlPolicy = {
        parse: (url) => new URL(url),
        lookup: (name, options, done) => done(null, [{ address: '127.0.0.1', family: 4 }]),
      };
      const { outcome, errorCode, body } = await sendRequest({
        url: 'https://${hostname}:${port}/', urlPolicy, headers: {}, body: '{}', timeoutMs: 5000,
      });
      console.log(JSON.stringify({ outcome, errorCode, body }));
    `;
    const env = { ...process.env };
    if (trusted) env.NODE_EXTRA_CA_CERTS = path.join(folder, 'cert.pem');
    const child = spawn(process.execPath, ['--input-type=module', '--eval', script], {
      cwd: path.resolve(import.meta.dirname, '..'),
      env,
    });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    await new Promise((resolve) => child.on('close', resolve));
    return JSON.parse(output);
  }

  it('connects to the checked address but still verifies the certificate', async () => {
    const right = await sendFromNewProcess('pin.example', true);
    assert.equal(right.outcome, 'response');
    assert.match(right.body, /^pin\.example:/);
    assert.equal(received, 1);

    const wrongName = await sendFromNewProcess('other.example', true);
    const untrusted = await sendFromNewProcess('pin.example', false);
    assert.equal(wrongName.errorCode, 'TLS_ERROR');
    assert.equal(untrusted.errorCode, 'TLS_ERROR');
    assert.equal(received, 1);
  });
});
