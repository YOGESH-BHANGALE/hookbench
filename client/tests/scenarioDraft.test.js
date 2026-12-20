import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createSuiteBody } from '../../server/src/validation/suite.schemas.js';
import { SCENARIO_TYPES } from '../src/format.js';
import {
  addEvent,
  errorsOfScenario,
  fromApi,
  moveItem,
  newScenario,
  removeEvent,
  setMaxAttempts,
  toRequest,
} from '../src/scenarioDraft.js';

// Checks a draft with the server's own rules.
const parse = (...drafts) =>
  createSuiteBody.parse({
    name: 'Suite',
    endpointId: 'a'.repeat(24),
    scenarios: drafts.map(toRequest),
  }).scenarios;

describe('scenario drafts', () => {
  it('start with values that the server accepts, for every type', () => {
    const drafts = Object.keys(SCENARIO_TYPES).map(newScenario);
    assert.deepEqual(
      parse(...drafts).map(({ type }) => type),
      Object.keys(SCENARIO_TYPES),
    );
    assert.equal(new Set(drafts.map(({ key }) => key)).size, drafts.length);
  });

  it('do not change when they are loaded and saved again', () => {
    for (const type of Object.keys(SCENARIO_TYPES)) {
      // What MongoDB adds to a stored scenario must not be sent back.
      const stored = { retryDelaysMs: [], sequenceOrder: [], ...parse(newScenario(type))[0] };
      const loaded = { ...stored, id: 'b'.repeat(24) };
      assert.deepEqual(parse(fromApi(loaded)), [{ ...parse(newScenario(type))[0], id: loaded.id }]);
    }
  });

  it('leave out what does not apply to a timeout', () => {
    const draft = {
      ...newScenario('timeout'),
      expectedStatuses: [{ min: 200, max: 200 }],
      assertions: [{ type: 'max_latency', expected: '100' }],
    };
    assert.deepEqual(toRequest(draft).expectedStatuses, []);
    assert.deepEqual(toRequest(draft).assertions, []);
    const answered = toRequest({ ...draft, expectedOutcome: 'response' });
    assert.equal(answered.expectedStatuses.length, 1);
    assert.equal(answered.assertions.length, 1);
  });

  it('keep one pause between each two attempts', () => {
    const draft = { ...newScenario('retry'), retryDelaysMs: [50, 60] };
    const two = setMaxAttempts(draft, 2);
    assert.deepEqual(two.retryDelaysMs, [50]);
    assert.deepEqual(setMaxAttempts(two, 3).retryDelaysMs, [50, 700]);
    parse(two, setMaxAttempts(two, 3));
  });

  it('keep the order complete when events are added and removed', () => {
    const three = addEvent(newScenario('out_of_order'));
    assert.deepEqual(three.sequenceOrder, [3, 2, 1]);
    assert.equal(three.events.length, 3);
    assert.deepEqual(removeEvent(three, 1).sequenceOrder, [2, 1]);
    assert.deepEqual(removeEvent(three, 0).sequenceOrder, [2, 1]);
    parse(three, removeEvent(three, 2));
  });

  it('move an item, but not beyond the ends', () => {
    assert.deepEqual(moveItem([1, 2, 3], 2, -1), [1, 3, 2]);
    assert.deepEqual(moveItem([1, 2, 3], 0, -1), [1, 2, 3]);
    assert.deepEqual(moveItem([1, 2, 3], 2, 1), [1, 2, 3]);
  });

  it('find their own error messages', () => {
    const error = {
      details: [
        { path: 'scenarios.1.name', message: 'a' },
        { path: 'scenarios.10.name', message: 'b' },
        { path: 'scenarios', message: 'c' },
      ],
    };
    assert.deepEqual(errorsOfScenario(error, 1), [{ path: 'name', message: 'a' }]);
    assert.deepEqual(errorsOfScenario(null, 1), []);
  });
});
