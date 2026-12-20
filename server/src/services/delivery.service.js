import { randomUUID } from 'node:crypto';
import { Agent, buildConnector, fetch } from 'undici';
import { breakSignature, signBody } from './signature.service.js';

const MAX_RESPONSE_BYTES = 32 * 1024;

const NETWORK_ERRORS = {
  DESTINATION_UNAVAILABLE: 'DESTINATION_UNAVAILABLE',
  INVALID_URL: 'DESTINATION_UNAVAILABLE',
  ECONNREFUSED: 'CONNECTION_REFUSED',
  ECONNRESET: 'CONNECTION_CLOSED',
  EPIPE: 'CONNECTION_CLOSED',
  UND_ERR_SOCKET: 'CONNECTION_CLOSED',
  EHOSTUNREACH: 'HOST_UNREACHABLE',
  ENETUNREACH: 'HOST_UNREACHABLE',
  ETIMEDOUT: 'HOST_UNREACHABLE',
};

// Only these fixed codes leave this file. The original error is dropped because
// its text can contain the URL or a header value.
function toErrorCode(error) {
  const code = String(error?.cause?.code ?? error?.code ?? '');
  if (Object.hasOwn(NETWORK_ERRORS, code)) return NETWORK_ERRORS[code];
  if (/CERT|SIGNATURE|SELF_SIGNED|TLS|SSL|^EPROTO$/.test(code)) return 'TLS_ERROR';
  return 'NETWORK_ERROR';
}

// Returns a list of [name, value] pairs. A plain object would silently lose a
// header called "__proto__", and a lost signature means an unsigned request.
// The validation rules stop custom headers from repeating HookBench's own.
//
// signature is 'valid', 'invalid' or 'missing'. The last two are for scenarios
// that check whether the receiver refuses such requests.
export function buildHeaders({
  event,
  deliveryId = randomUUID(),
  attempt = 1,
  sequence,
  headers = [],
  secret,
  signatureHeader,
  signature = 'valid',
}) {
  const result = headers.map(({ name, value }) => [name, value]);
  if (!headers.some(({ name }) => name.toLowerCase() === 'user-agent')) {
    result.push(['User-Agent', 'HookBench/1.0']);
  }

  result.push(
    ['Content-Type', 'application/json'],
    ['X-HookBench-Event-Id', event.id],
    ['X-HookBench-Event-Type', event.type],
    ['X-HookBench-Delivery-Id', deliveryId],
    ['X-HookBench-Attempt', String(attempt)],
  );
  if (sequence !== undefined) result.push(['X-HookBench-Sequence', String(sequence)]);
  if (secret && signature !== 'missing') {
    const valid = signBody(secret, event.body);
    result.push([signatureHeader, signature === 'invalid' ? breakSignature(valid) : valid]);
  }
  return result;
}

async function readBody(response) {
  const chunks = [];
  let size = 0;
  // Leaving the loop early also cancels the rest of the download.
  for await (const chunk of response.body ?? []) {
    chunks.push(chunk);
    size += chunk.length;
    if (size > MAX_RESPONSE_BYTES) break;
  }
  return {
    body: Buffer.concat(chunks).subarray(0, MAX_RESPONSE_BYTES).toString('utf8'),
    truncated: size > MAX_RESPONSE_BYTES,
  };
}

// Sends one POST request and always returns a result; it never throws because
// of the receiver. The response is raw: redact it before storing or showing it.
export async function sendRequest({ url, urlPolicy, headers, body, timeoutMs, signal }) {
  const sentAt = new Date();
  const started = performance.now();
  let connected = false;
  const finish = (result) => ({
    ...result,
    connected,
    sentAt,
    latencyMs: Math.round(performance.now() - started),
  });

  // The timeout covers everything: DNS, connecting, waiting and reading.
  const timeout = AbortSignal.timeout(timeoutMs);
  const stop = signal ? AbortSignal.any([timeout, signal]) : timeout;
  let resolving = false;
  let agent;

  try {
    const target = urlPolicy.parse(url);
    // A new agent per request means a new connection, so the address is
    // checked every time and never reused from an earlier request.
    const connect = buildConnector({
      timeout: 60_000, // Longer than any request timeout, so ours always decides.
      lookup(hostname, options, callback) {
        resolving = true;
        urlPolicy.lookup(hostname, options, (...result) => {
          // Do not open a connection if the answer came too late.
          if (stop.aborted) return callback(new Error('Stopped'));
          resolving = false;
          return callback(...result);
        });
      },
    });
    agent = new Agent({
      connect(options, callback) {
        // For HTTPS this is called after the secure connection is complete.
        connect(options, (error, socket) => {
          if (socket) connected = true;
          callback(error, socket);
        });
      },
    });

    const response = await fetch(target, {
      method: 'POST',
      headers,
      body,
      // A redirect could point to an internal address, so it is never followed.
      redirect: 'manual',
      dispatcher: agent,
      signal: stop,
    });

    return finish({
      outcome: 'response',
      status: response.status,
      headers: response.headers,
      ...(await readBody(response)),
    });
  } catch (error) {
    if (signal?.aborted) return finish({ outcome: 'aborted', errorCode: 'RUN_STOPPED' });
    if (timeout.aborted) {
      return resolving
        ? finish({ outcome: 'network_error', errorCode: 'DESTINATION_UNAVAILABLE' })
        : finish({ outcome: 'timeout', errorCode: 'TIMEOUT' });
    }
    return finish({ outcome: 'network_error', errorCode: toErrorCode(error) });
  } finally {
    agent?.destroy().catch(() => {});
  }
}
