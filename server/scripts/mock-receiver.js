import { createHmac, timingSafeEqual } from 'node:crypto';
import http from 'node:http';

// A small webhook receiver for demos and tests. It is deliberately separate from
// the server code, so it checks HookBench's signatures independently.
//
//   /webhook           checks the signature: 200, or 401 if it is wrong or missing
//   /ok                always 200
//   /unauthorized      always 401
//   /error             always 500
//   /slow?ms=3000      200 after a delay
//   /flaky?failures=2  503 for the first attempts of each event, then 200
//                      add &mode=timeout to give no answer instead of 503

const MAX_BODY_BYTES = 256 * 1024;
const MAX_DELAY_MS = 15_000;
const MAX_FAILURES = 5;
const MAX_REMEMBERED_EVENTS = 1000;

function hasValidSignature(value, secret, body) {
  // timingSafeEqual throws if the lengths differ, so check the format first.
  const match = /^sha256=([0-9a-f]{64})$/i.exec(value ?? '');
  if (!match) return false;
  const expected = createHmac('sha256', secret).update(body).digest();
  return timingSafeEqual(Buffer.from(match[1], 'hex'), expected);
}

// Reads a number from the query string and keeps it between 0 and max.
function readNumber(query, name, fallback, max) {
  const value = Number(query.get(name) ?? fallback);
  return Number.isFinite(value) ? Math.min(Math.max(value, 0), max) : fallback;
}

export function createMockReceiver({ secret, signatureHeader = 'X-HookBench-Signature' }) {
  const attemptsByEvent = new Map();

  function countAttempt(eventId) {
    const count = (attemptsByEvent.get(eventId) ?? 0) + 1;
    // A Map keeps insertion order, so the first key is the oldest event.
    attemptsByEvent.delete(eventId);
    attemptsByEvent.set(eventId, count);
    if (attemptsByEvent.size > MAX_REMEMBERED_EVENTS) {
      attemptsByEvent.delete(attemptsByEvent.keys().next().value);
    }
    return count;
  }

  function respond(req, res, body) {
    const eventId = String(req.headers['x-hookbench-event-id'] ?? '').slice(0, 100);
    const reply = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };

    if (!URL.canParse(req.url, 'http://mock')) return reply(400, { error: 'bad request' });
    const { pathname, searchParams } = new URL(req.url, 'http://mock');

    switch (pathname) {
      case '/webhook': {
        if (!hasValidSignature(req.headers[signatureHeader.toLowerCase()], secret, body)) {
          return reply(401, { error: 'invalid signature' });
        }
        return reply(200, { received: true, duplicate: countAttempt(eventId) > 1 });
      }
      case '/ok':
        return reply(200, { received: true });
      case '/unauthorized':
        return reply(401, { error: 'unauthorized' });
      case '/error':
        return reply(500, { error: 'server error' });
      case '/slow': {
        const delay = readNumber(searchParams, 'ms', 3000, MAX_DELAY_MS);
        const timer = setTimeout(() => reply(200, { received: true, delay }), delay);
        return res.on('close', () => clearTimeout(timer));
      }
      case '/flaky': {
        const failures = readNumber(searchParams, 'failures', 2, MAX_FAILURES);
        const attempt = countAttempt(eventId);
        if (attempt <= failures && searchParams.get('mode') === 'timeout') return undefined;
        if (attempt <= failures) return reply(503, { error: 'try again', attempt });
        return reply(200, { received: true, attempt });
      }
      default:
        return reply(404, { error: 'not found' });
    }
  }

  return http.createServer((req, res) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) {
        chunks.push(chunk);
      } else if (!res.headersSent) {
        res.writeHead(413, { Connection: 'close' });
        res.end(() => req.destroy());
      }
    });
    req.on('end', () => {
      if (!res.headersSent) respond(req, res, Buffer.concat(chunks));
    });
    req.on('error', () => {});
  });
}

// Runs only when started directly (npm run mock), not when a test imports it.
if (process.argv[1] === import.meta.filename) {
  const port = Number(process.env.MOCK_RECEIVER_PORT ?? 4000);
  // A made-up value for local demos. It protects nothing.
  const secret = process.env.MOCK_RECEIVER_SECRET ?? 'local-demo-secret';

  const server = createMockReceiver({ secret });
  server.on('request', (req, res) => {
    const path = req.url.split('?')[0];
    res.on('finish', () => console.log(`${req.method} ${path} -> ${res.statusCode}`));
  });
  // The address is fixed on purpose: this receiver must never be public.
  server.listen(port, '127.0.0.1', () => {
    console.log(`Mock receiver listening on http://127.0.0.1:${port}`);
    console.log(`Signing secret for /webhook: ${secret}`);
  });
}
