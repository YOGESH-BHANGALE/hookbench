import { z } from 'zod';
import {
  countDeliveries,
  countMaxAttempts,
  MAX_ATTEMPTS_PER_RUN,
} from '../services/scenarioPlan.js';
import {
  headerName,
  objectId,
  statusRange,
  timeoutMs,
  wholeNumber,
  wholeNumberMessage,
} from './common.js';

const MAX_PAYLOAD_BYTES = 32 * 1024;
const MAX_SUITE_PAYLOAD_BYTES = 256 * 1024;
const DEFAULT_RETRY_DELAYS_MS = [300, 700];
const MAX_LATENCY_MS = 10_000;
const LATENCY_MESSAGE = wholeNumberMessage(1, MAX_LATENCY_MS, 'milliseconds');

const name = z.string().trim().min(1, 'Name is required').max(100);

function parseJson(text) {
  try {
    return { value: JSON.parse(text) };
  } catch {
    return null;
  }
}

// Only checked here, never replaced by its parsed form: the exact text is what
// gets signed and sent.
const payloadJson = z.string().superRefine((text, context) => {
  const fail = (message) => context.addIssue({ code: 'custom', message });

  if (Buffer.byteLength(text, 'utf8') > MAX_PAYLOAD_BYTES) {
    return fail('The payload can be at most 32 KB');
  }
  // Half of an emoji, for example, cannot be sent as UTF-8.
  if (!text.isWellFormed()) return fail('The payload contains an invalid character');

  const parsed = parseJson(text);
  if (!parsed) return fail('The payload is not valid JSON');
  if (parsed.value === null || typeof parsed.value !== 'object') {
    return fail('The payload must be a JSON object or array');
  }
  return undefined;
});

const event = z.strictObject({
  // Sent as a header, so only printable ASCII without spaces.
  eventType: z
    .string()
    .max(100)
    .regex(/^[\x21-\x7e]+$/, 'Use letters, digits and symbols without spaces'),
  payloadJson,
});

const assertion = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('max_latency'),
    expected: z
      .string()
      .regex(/^[1-9]\d{0,4}$/, LATENCY_MESSAGE)
      .refine((text) => Number(text) <= MAX_LATENCY_MS, LATENCY_MESSAGE),
  }),
  z.strictObject({
    type: z.literal('header_equals'),
    path: headerName.refine(
      (header) => header.toLowerCase() !== 'set-cookie',
      'Set-Cookie cannot be checked, because it usually contains a secret',
    ),
    expected: z.string().min(1).max(1000),
  }),
  z.strictObject({
    type: z.literal('json_path_equals'),
    path: z
      .string()
      .max(200)
      .regex(/^[\w$-]+(?:\[\d{1,4}\])*(?:\.[\w$-]+(?:\[\d{1,4}\])*)*$/, 'Use a path like data.items[0].id'),
    // JSON text, so the number 1 and the text "1" are different.
    expected: z
      .string()
      .max(1000)
      .refine((text) => {
        const parsed = parseJson(text);
        return parsed && (parsed.value === null || typeof parsed.value !== 'object');
      }, 'Enter a JSON value, such as "paid" (with quotes), 10, true or null'),
  }),
]);

const common = {
  // Present when an existing scenario is edited, so its ID stays the same.
  id: objectId.optional(),
  name,
  enabled: z.boolean().default(true),
  timeoutMs: timeoutMs.optional(),
};
const oneEvent = z.array(event).length(1, 'This scenario has exactly one event');
const assertions = z.array(assertion).max(10, 'At most 10 checks').default([]);
const oneStatus = z.array(statusRange).length(1, 'This scenario has one expected status range');
// Empty means: use the range configured on the endpoint.
const optionalStatuses = z.array(statusRange).max(20).default([]);

const rejectsDelivery = oneStatus.default([{ min: 400, max: 401 }]);

const triggersRetry = ({ min, max }) => (min <= 429 && max >= 429) || max >= 500;

const scenario = z
  .discriminatedUnion('type', [
    z.strictObject({
      ...common,
      type: z.literal('valid'),
      events: oneEvent,
      expectedStatuses: optionalStatuses,
      assertions,
    }),
    z.strictObject({
      ...common,
      type: z.literal('invalid_signature'),
      events: oneEvent,
      expectedStatuses: rejectsDelivery,
      assertions,
    }),
    z.strictObject({
      ...common,
      type: z.literal('missing_signature'),
      events: oneEvent,
      expectedStatuses: rejectsDelivery,
      assertions,
    }),
    z.strictObject({
      ...common,
      type: z.literal('duplicate'),
      events: oneEvent,
      expectedStatuses: optionalStatuses,
      assertions,
      // The total number of deliveries, not the number of extra copies.
      duplicateCount: wholeNumber(2, 20).default(2),
    }),
    z.strictObject({
      ...common,
      type: z.literal('retry'),
      events: oneEvent,
      expectedStatuses: oneStatus.default([{ min: 200, max: 299 }]),
      assertions,
      maxAttempts: wholeNumber(2, 3).default(3),
      retryDelaysMs: z.array(wholeNumber(0, 5000, 'milliseconds')).optional(),
    }),
    z.strictObject({
      ...common,
      type: z.literal('timeout'),
      events: oneEvent,
      // No default: "should time out" and "should answer in time" are opposites.
      expectedOutcome: z.enum(['timeout', 'response']),
      expectedStatuses: optionalStatuses,
      assertions,
    }),
    z.strictObject({
      ...common,
      type: z.literal('out_of_order'),
      events: z.array(event).min(2, 'Add at least two events').max(5),
      expectedStatuses: optionalStatuses,
      assertions,
      // Positions of the events, starting at 1, in the order they are sent.
      sequenceOrder: z.array(z.number().int()).optional(),
    }),
  ])
  .superRefine((value, context) => {
    const fail = (path, message) => context.addIssue({ code: 'custom', path: [path], message });
    const { type, expectedStatuses, retryDelaysMs, sequenceOrder } = value;

    const deliveries = countDeliveries(value);
    if (expectedStatuses.length > 1 && expectedStatuses.length !== deliveries) {
      fail('expectedStatuses', `Give one range for all deliveries, or ${deliveries} ranges`);
    }
    if (type === 'retry') {
      if (expectedStatuses.some(triggersRetry)) {
        fail('expectedStatuses', 'Cannot include 429 or 500 and above, because those cause a retry');
      }
      if (retryDelaysMs && retryDelaysMs.length !== value.maxAttempts - 1) {
        fail('retryDelaysMs', `Give ${value.maxAttempts - 1} delays for ${value.maxAttempts} attempts`);
      }
    }
    if (type === 'timeout' && value.expectedOutcome === 'timeout') {
      if (expectedStatuses.length > 0) fail('expectedStatuses', 'A timeout has no status');
      if (value.assertions.length > 0) fail('assertions', 'A timeout has no response to check');
    }
    if (sequenceOrder) {
      const inOrder = value.events.map((_, index) => index + 1);
      if ([...sequenceOrder].sort((a, b) => a - b).join() !== inOrder.join()) {
        fail('sequenceOrder', `Use each position from 1 to ${inOrder.length} once`);
      } else if (sequenceOrder.join() === inOrder.join()) {
        fail('sequenceOrder', 'This is the normal order. Change it to test out-of-order delivery');
      }
    }
  })
  .transform((value) => {
    if (value.type === 'retry') {
      const delays = DEFAULT_RETRY_DELAYS_MS.slice(0, value.maxAttempts - 1);
      return { ...value, retryDelaysMs: value.retryDelaysMs ?? delays };
    }
    if (value.type === 'out_of_order') {
      const reversed = value.events.map((_, index) => value.events.length - index);
      return { ...value, sequenceOrder: value.sequenceOrder ?? reversed };
    }
    return value;
  });

const scenarios = z
  .array(scenario)
  .max(20, 'At most 20 scenarios')
  .superRefine((list, context) => {
    const ids = list.map(({ id }) => id).filter(Boolean);
    const payloadBytes = list
      .flatMap(({ events }) => events)
      .reduce((sum, { payloadJson: text }) => sum + Buffer.byteLength(text, 'utf8'), 0);
    const attempts = list
      .filter(({ enabled }) => enabled)
      .reduce((sum, item) => sum + countMaxAttempts(item), 0);

    const fail = (message) => context.addIssue({ code: 'custom', message });
    if (new Set(ids).size !== ids.length) fail('Two scenarios have the same ID');
    if (payloadBytes > MAX_SUITE_PAYLOAD_BYTES) fail('All payloads together can be at most 256 KB');
    if (attempts > MAX_ATTEMPTS_PER_RUN) {
      fail(`The enabled scenarios can send ${attempts} requests. The limit is ${MAX_ATTEMPTS_PER_RUN}`);
    }
  });

export const projectSuitesParams = z.strictObject({ projectId: objectId });
export const suiteParams = z.strictObject({ suiteId: objectId });

export const createSuiteBody = z.strictObject({
  name,
  endpointId: objectId,
  scenarios: scenarios.default([]),
});

export const updateSuiteBody = z
  .strictObject({
    version: z.number().int().min(1),
    name: name.optional(),
    endpointId: objectId.optional(),
    // The complete new list: a scenario that is left out is removed.
    scenarios: scenarios.optional(),
  })
  .refine(
    (body) => Object.keys(body).some((key) => key !== 'version'),
    'Send at least one field to change',
  );
