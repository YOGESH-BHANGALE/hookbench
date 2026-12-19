import { randomUUID } from 'node:crypto';
import { Agent, fetch } from 'undici';
import { signBody } from './signature.service.js';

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

// Custom headers come first, so they can never replace HookBench's own.
export function buildHeaders({ event, attempt = 1, headers = [], secret, signatureHeader }) {
  const result = { 'User-Agent': 'HookBench/1.0' };
  for (const { name, value } of headers) {
    if (name.toLowerCase() === 'user-agent') delete result['User-Agent'];
    result[name] = value;
  }

  result['Content-Type'] = 'application/json';
  result['X-HookBench-Event-Id'] = event.id;
  result['X-HookBench-Event-Type'] = event.type;
  result['X-HookBench-Delivery-Id'] = randomUUID();
  result['X-HookBench-Attempt'] = String(attempt);
  if (secret) result[signatureHeader] = signBody(secret, event.body);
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
  const finish = (result) => ({
    ...result,
    sentAt,
    latencyMs: Math.round(performance.now() - started),
  });

  // The timeout covers everything: DNS, connecting, waiting and reading.
  const timeout = AbortSignal.timeout(timeoutMs);
  let resolving = false;
  let agent;

  try {
    const target = urlPolicy.parse(url);
    // A new agent per request means a new connection, so the address is
    // checked every time and never reused from an earlier request.
    agent = new Agent({
      connect: {
        timeout: 60_000, // Longer than any request timeout, so ours always decides.
        lookup(hostname, options, callback) {
          resolving = true;
          urlPolicy.lookup(hostname, options, (...result) => {
            resolving = false;
            callback(...result);
          });
        },
      },
    });

    const response = await fetch(target, {
      method: 'POST',
      headers,
      body,
      // A redirect could point to an internal address, so it is never followed.
      redirect: 'manual',
      dispatcher: agent,
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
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
