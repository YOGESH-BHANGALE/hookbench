import { SCENARIO_TYPES } from './format.js';

// A draft is a scenario while it is being edited. It has the same fields as in
// the API, and a "key" that React uses before the scenario has an ID. A number
// field that the user has emptied holds '' until it is filled in again.
//
// These functions return a changed copy, as React state requires.

const EXAMPLE_PAYLOAD = `{
  "id": "evt_1001",
  "type": "order.paid",
  "amount": 499
}`;

const DEFAULT_DELAYS_MS = [300, 700];
export const MAX_EVENTS = 5;
export const MIN_EVENTS = 2;

let nextKey = 1;
const withKey = (scenario) => ({ ...scenario, key: nextKey++ });

const newEvent = (number = 1) => ({
  eventType: 'order.paid',
  payloadJson: EXAMPLE_PAYLOAD.replace('1001', String(1000 + number)),
});

const refused = { expectedStatuses: [{ min: 400, max: 401 }] };
const TYPE_DEFAULTS = {
  valid: {},
  invalid_signature: refused,
  missing_signature: refused,
  duplicate: { duplicateCount: 2 },
  retry: {
    expectedStatuses: [{ min: 200, max: 299 }],
    maxAttempts: 3,
    retryDelaysMs: DEFAULT_DELAYS_MS,
  },
  timeout: { expectedOutcome: 'timeout' },
  out_of_order: { events: [newEvent(1), newEvent(2)], sequenceOrder: [2, 1] },
};

export function newScenario(type) {
  return withKey({
    name: SCENARIO_TYPES[type].label,
    type,
    enabled: true,
    timeoutMs: '', // Empty: the endpoint's timeout is used.
    events: [newEvent()],
    expectedStatuses: [], // Empty: the endpoint's expected status is used.
    assertions: [],
    ...TYPE_DEFAULTS[type],
  });
}

export const fromApi = (scenario) => withKey({ ...scenario, timeoutMs: scenario.timeoutMs ?? '' });

// ---------- Changes that affect more than one field

// N attempts have N - 1 pauses between them.
export function setMaxAttempts(draft, maxAttempts) {
  const retryDelaysMs = Array.from(
    { length: maxAttempts - 1 },
    (_, index) => draft.retryDelaysMs[index] ?? DEFAULT_DELAYS_MS[index],
  );
  return { ...draft, maxAttempts, retryDelaysMs };
}

// sequenceOrder holds the positions of the events, starting at 1, in the order
// in which they are sent.
export function addEvent(draft) {
  const position = draft.events.length + 1;
  return {
    ...draft,
    events: [...draft.events, newEvent(position)],
    sequenceOrder: [position, ...draft.sequenceOrder],
  };
}

export function removeEvent(draft, index) {
  const removed = index + 1;
  return {
    ...draft,
    events: draft.events.filter((_, at) => at !== index),
    sequenceOrder: draft.sequenceOrder
      .filter((position) => position !== removed)
      .map((position) => (position > removed ? position - 1 : position)),
  };
}

// Swaps an item with its neighbour. Offset -1 moves it up, 1 moves it down.
export function moveItem(list, index, offset) {
  const target = index + offset;
  if (target < 0 || target >= list.length) return list;
  const result = [...list];
  [result[index], result[target]] = [result[target], result[index]];
  return result;
}

// ---------- Saving

const EXTRA_FIELDS = {
  duplicate: ['duplicateCount'],
  retry: ['maxAttempts', 'retryDelaysMs'],
  timeout: ['expectedOutcome'],
  out_of_order: ['sequenceOrder'],
};

// Only the fields that the API accepts for this type of scenario.
export function toRequest(draft) {
  const { id, name, type, enabled, timeoutMs, events, expectedStatuses, assertions } = draft;
  const hasResponse = draft.expectedOutcome !== 'timeout' || type !== 'timeout';
  // The form keeps the ranges of deliveries that were just taken away, because
  // the number passes through 2 while the user types 20.
  const ranges =
    type === 'duplicate' && expectedStatuses.length > 1
      ? expectedStatuses.slice(0, draft.duplicateCount)
      : expectedStatuses;
  return {
    ...(id && { id }),
    name,
    type,
    enabled,
    ...(timeoutMs !== '' && { timeoutMs }),
    events: events.map(({ eventType, payloadJson }) => ({ eventType, payloadJson })),
    expectedStatuses: hasResponse ? ranges.map(({ min, max }) => ({ min, max })) : [],
    assertions: hasResponse
      ? assertions.map((assertion) =>
          assertion.type === 'max_latency'
            ? { type: assertion.type, expected: assertion.expected }
            : { type: assertion.type, path: assertion.path, expected: assertion.expected },
        )
      : [],
    ...Object.fromEntries((EXTRA_FIELDS[type] ?? []).map((field) => [field, draft[field]])),
  };
}

// The server's messages for one scenario, with paths such as "events.0.payloadJson".
export function errorsOfScenario(error, index) {
  const prefix = `scenarios.${index}.`;
  return (error?.details ?? [])
    .filter(({ path }) => path.startsWith(prefix))
    .map(({ path, message }) => ({ path: path.slice(prefix.length), message }));
}

const valueAt = (scenario, keys) => keys.reduce((value, key) => value?.[key], scenario);

// The server names a field by its position when the suite was saved. Since then,
// scenarios and rows may have been moved or removed. So a message is only shown
// at the same scenario, and while the value it is about is still the same.
export function currentErrors(error, savedScenarios, scenario) {
  const index = savedScenarios.findIndex(({ key }) => key === scenario.key);
  if (index === -1) return [];
  const isSame = (keys) =>
    JSON.stringify(valueAt(savedScenarios[index], keys)) ===
    JSON.stringify(valueAt(scenario, keys));
  return errorsOfScenario(error, index).filter(({ path }) => {
    const keys = path.split('.');
    // An empty value means something else in another type of check.
    return isSame(keys) && isSame([...keys.slice(0, 2), 'type']);
  });
}
