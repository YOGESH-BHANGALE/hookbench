import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { DeliveryAttempt, Project, WebhookEndpoint } from '../models/index.js';
import { describeError } from '../utils/describeError.js';
import { MASK } from '../utils/present.js';
import { createRedactor, secretsOfTarget } from '../utils/redact.js';
import { checkOutcome, checkResponse, formatRange } from './assertion.service.js';
import { buildHeaders, sendRequest } from './delivery.service.js';
import { decryptTarget } from './endpoint.service.js';
import { cancelClaimedRun, closeRun, saveCaseResult } from './run.service.js';

const MAX_PARALLEL_SCENARIOS = 5;
const MAX_STORED_BODY = 8 * 1024;
const MAX_STORED_VALUE = 256;
const STORED_RESPONSE_HEADERS = ['content-type', 'content-length', 'date', 'retry-after'];
const SIGNATURE_MODE = { invalid_signature: 'invalid', missing_signature: 'missing' };

// Thrown when this worker no longer owns the run. It must not save anything.
class LeaseLostError extends Error {}

// ---------- What to send

// Every request of a scenario, in sending order, without the retries.
function planDeliveries(scenario) {
  const events = scenario.events.map(({ eventType, payloadJson }) => ({
    id: randomUUID(),
    type: eventType,
    // One buffer for signing and for every copy that is sent.
    body: Buffer.from(payloadJson, 'utf8'),
  }));

  if (scenario.type === 'duplicate') {
    return Array.from({ length: scenario.duplicateCount }, () => ({ event: events[0] }));
  }
  if (scenario.type === 'out_of_order') {
    return scenario.sequenceOrder.map((sequence) => ({ event: events[sequence - 1], sequence }));
  }
  return [{ event: events[0] }];
}

// ---------- What the result means

const inconclusive = (reason, checks = []) => ({ status: 'inconclusive', reason, checks });

function isRetryable({ outcome, status, errorCode }) {
  if (outcome === 'response') return status === 429 || status >= 500;
  return (
    outcome === 'timeout' ||
    (outcome === 'network_error' && errorCode !== 'DESTINATION_UNAVAILABLE')
  );
}

function judgeResponse(response, range, assertions) {
  const checks = checkResponse(response, range, assertions);
  if (checks.some(({ passed }) => passed === false)) {
    return { status: 'failed', reason: 'unexpected_response', checks };
  }
  const unknown = checks.find(({ passed }) => passed === null);
  return unknown ? inconclusive(unknown.reason, checks) : { status: 'passed', checks };
}

// Judges one delivery by its last attempt.
function judgeDelivery(scenario, range, attempts) {
  const last = attempts.at(-1);

  if (last.outcome === 'aborted') return inconclusive('run_time_limit');

  if (scenario.expectedOutcome === 'timeout') {
    if (last.outcome === 'response') {
      const checks = [checkOutcome(false, 'timeout', `status ${last.status}`)];
      return { status: 'failed', reason: 'response_received', checks };
    }
    // Nothing was delivered, so this says nothing about a slow receiver.
    if (last.outcome === 'timeout' && !last.connected) return inconclusive('not_connected');
    if (last.outcome === 'timeout') {
      return { status: 'passed', checks: [checkOutcome(true, 'timeout', 'timeout')] };
    }
  }

  if (last.outcome === 'network_error') return inconclusive(last.errorCode.toLowerCase());
  if (last.outcome === 'timeout') {
    const checks = [checkOutcome(false, `status ${formatRange(range)}`, 'timeout')];
    return { status: 'failed', reason: 'timeout', checks };
  }

  const verdict = judgeResponse(last, range, scenario.assertions);
  if (scenario.type === 'retry') {
    if (verdict.status === 'failed' && isRetryable(last)) {
      return { ...verdict, reason: 'retries_exhausted' };
    }
    // The first attempt worked, so no retry was tested.
    if (verdict.status === 'passed' && attempts.length === 1) {
      return inconclusive('retry_not_exercised', verdict.checks);
    }
  }
  return verdict;
}

// ---------- What to keep

function redactLocation(value, url, redact) {
  // Only the origin: a redirect address often contains a token.
  return URL.canParse(value, url) ? redact(new URL(value, url).origin) : MASK;
}

function describeAttempt({ result, headers, event, target, signatureHeader, redact }) {
  const hidden = new Set(
    [signatureHeader, ...target.headers.map(({ name }) => name)].map((name) => name.toLowerCase()),
  );
  const { outcome, errorCode, sentAt, latencyMs } = result;
  const record = {
    eventType: event.type,
    requestMethod: 'POST',
    requestUrlHost: new URL(target.url).host,
    requestHeadersRedacted: headers.map(([name, value]) => ({
      name,
      value: hidden.has(name.toLowerCase()) ? MASK : value,
    })),
    requestBodyPreview: redact(event.body.toString('utf8')).slice(0, MAX_STORED_BODY),
    outcome,
    errorCode,
    sentAt,
    latencyMs,
  };
  if (outcome !== 'response') return record;

  const body = redact(result.body, { cut: result.truncated });
  const responseHeaders = STORED_RESPONSE_HEADERS.filter((name) => result.headers.has(name)).map(
    (name) => ({ name, value: redact(result.headers.get(name)).slice(0, MAX_STORED_VALUE) }),
  );
  const location = result.headers.get('location');
  if (location) {
    responseHeaders.push({ name: 'location', value: redactLocation(location, target.url, redact) });
  }
  return {
    ...record,
    responseStatus: result.status,
    responseHeadersRedacted: responseHeaders,
    responseBodyPreview: body.slice(0, MAX_STORED_BODY),
    responseBodyTruncated: result.truncated || body.length > MAX_STORED_BODY,
  };
}

// ---------- Running

// Sends one delivery, again if the scenario allows retries, and saves every
// attempt. Returns the raw results and the redactor that fits them.
async function deliver({ run, scenario, target, urlPolicy, signal, requireLease }, delivery) {
  const { deliveryIndex, event, sequence } = delivery;
  const { signatureHeader } = run.endpointSnapshot;
  const attempts = [];
  let redact;

  for (let attemptNumber = 1; ; attemptNumber += 1) {
    requireLease();
    const deliveryId = randomUUID();
    const headers = buildHeaders({
      ...target,
      event,
      deliveryId,
      attempt: attemptNumber,
      sequence,
      signatureHeader,
      signature: SIGNATURE_MODE[scenario.type],
    });
    const signature = headers.find(([name]) => name === signatureHeader)?.[1];
    redact = createRedactor([
      ...secretsOfTarget(target),
      ...(signature ? [signature, signature.split('=')[1]] : []),
    ]);

    const result = await sendRequest({
      url: target.url,
      urlPolicy,
      headers,
      body: event.body,
      timeoutMs: scenario.timeoutMs,
      signal,
    });
    attempts.push(result);

    requireLease();
    await DeliveryAttempt.create({
      run: run._id,
      caseResult: scenario.caseResultId,
      deliveryIndex,
      attemptNumber,
      eventId: event.id,
      deliveryId,
      sequence,
      ...describeAttempt({ result, headers, event, target, signatureHeader, redact }),
    });

    // Only retry scenarios have delays, one between each two attempts.
    const wait = scenario.retryDelaysMs?.[attemptNumber - 1];
    if (wait === undefined || !isRetryable(result)) return { attempts, redact };
    // Ends early if the run's time is up; the next request then reports that.
    await delay(wait, undefined, { signal }).catch(() => {});
  }
}

async function runScenario(context) {
  const { scenario, signal } = context;
  const startedAt = new Date();
  const verdicts = [];
  let attemptCount = 0;

  const deliveries = planDeliveries(scenario);
  // One after another: parallel requests could arrive in any order.
  for (const [deliveryIndex, { event, sequence }] of deliveries.entries()) {
    const { attempts, redact } = await deliver(context, { deliveryIndex, event, sequence });
    attemptCount += attempts.length;

    const { expectedStatuses } = scenario;
    const range = expectedStatuses[deliveryIndex] ?? expectedStatuses[0];
    const { checks, ...verdict } = judgeDelivery(scenario, range, attempts);
    const prefix = deliveries.length > 1 ? `Delivery ${deliveryIndex + 1}: ` : '';
    verdicts.push({
      ...verdict,
      checks: checks.map(({ name, passed, expected, actual }) => ({
        name: prefix + name,
        passed,
        expected: redact(expected).slice(0, MAX_STORED_VALUE),
        actual: redact(actual).slice(0, MAX_STORED_VALUE),
      })),
    });
    if (signal.aborted) break;
  }

  const decisive =
    verdicts.find(({ status }) => status === 'failed') ??
    verdicts.find(({ status }) => status === 'inconclusive') ??
    verdicts[0];
  const completedAt = new Date();
  return {
    status: decisive.status,
    reason: decisive.reason,
    assertionResults: verdicts.flatMap(({ checks }) => checks),
    attemptCount,
    totalDurationMs: completedAt - startedAt,
    startedAt,
    completedAt,
  };
}

// The user may have deleted the project or switched the endpoint off while the
// run was waiting. Both mean that nothing may be sent any more.
async function findReasonToCancel(run) {
  if (!(await Project.exists({ _id: run.project, deletingAt: null }))) return 'project_deleted';
  if (!(await WebhookEndpoint.exists({ _id: run.endpoint, active: true }))) {
    return 'endpoint_inactive';
  }
  return null;
}

function readTarget({ endpoint, endpointSnapshot: { origin }, execution }) {
  try {
    const { encryptedUrl, headers, encryptedSecret } = execution;
    return decryptTarget({ endpointId: endpoint, origin, encryptedUrl, headers, encryptedSecret });
  } catch {
    return null;
  }
}

// Executes a run that this worker has claimed, and closes it.
export async function executeRun(run, { urlPolicy, timeLimitMs }) {
  const reasonToCancel = await findReasonToCancel(run);
  if (reasonToCancel) {
    await cancelClaimedRun(run, reasonToCancel);
    return;
  }

  const target = readTarget(run);
  if (!target) {
    const reason = 'credentials_unreadable';
    await closeRun(run, { missingReason: reason, failureReason: reason });
    return;
  }

  const signal = AbortSignal.timeout(timeLimitMs);
  let leaseLost = false;
  const requireLease = () => {
    if (Date.now() >= run.leaseExpiresAt.getTime()) leaseLost = true;
    if (leaseLost) throw new LeaseLostError();
  };

  const waiting = [...run.scenarios.entries()];
  async function work() {
    while (waiting.length > 0 && !leaseLost) {
      const [position, scenario] = waiting.shift();
      // One broken scenario must not affect the others. It is left without a
      // result here, and closeRun() adds an inconclusive one.
      try {
        const result = signal.aborted
          ? { status: 'inconclusive', reason: 'run_time_limit', completedAt: new Date() }
          : await runScenario({ run, scenario, target, urlPolicy, signal, requireLease });
        requireLease();
        await saveCaseResult(run, position, result);
      } catch (error) {
        if (error instanceof LeaseLostError) return;
        console.error(`Run ${run.id}, scenario ${position}: ${describeError(error)}`);
      }
    }
  }
  await Promise.all(Array.from({ length: MAX_PARALLEL_SCENARIOS }, work));

  if (!leaseLost) await closeRun(run, { missingReason: 'internal_error' });
}
