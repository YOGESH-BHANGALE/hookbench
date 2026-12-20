import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createSuiteBody } from '../../server/src/validation/suite.schemas.js';
import { SCENARIO_TYPES } from '../src/format.js';
import {
  addEvent,
  currentErrors,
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

  it('save one range per delivery, also when the form still holds more', () => {
    const expectedStatuses = [201, 202, 203].map((min) => ({ min, max: 299 }));
    const draft = { ...newScenario('duplicate'), duplicateCount: 2, expectedStatuses };
    assert.deepEqual(parse(draft)[0].expectedStatuses, expectedStatuses.slice(0, 2));
    const one = { ...draft, expectedStatuses: expectedStatuses.slice(0, 1) };
    assert.equal(parse(one)[0].expectedStatuses.length, 1);
    const ordered = { ...newScenario('out_of_order'), expectedStatuses };
    assert.throws(() => parse(ordered), /2 ranges/);
  });
});

describe('error messages after a failed save', () => {
  const errorAt = (...paths) => ({
    details: paths.map((path) => ({ path: `scenarios.${path}`, message: path })),
  });
  const pathsOf = (...args) => currentErrors(...args).map(({ path }) => path);

  it('stay with their scenario when it is moved, and go when it is removed', () => {
    const wrong = { ...newScenario('valid'), name: '' };
    const other = { ...newScenario('valid'), name: '' };
    const saved = [wrong, other];
    const error = errorAt('0.name');
    assert.deepEqual(pathsOf(error, saved, wrong), ['name']);
    assert.deepEqual(pathsOf(error, saved, other), []);
    // A scenario that was added after saving was never checked.
    assert.deepEqual(pathsOf(error, saved, newScenario('valid')), []);
    assert.deepEqual(currentErrors(null, [], wrong), []);
  });

  it('disappear when their value changes, but not when another field does', () => {
    const draft = { ...newScenario('valid'), name: '', timeoutMs: 5 };
    const error = errorAt('0.name', '0.timeoutMs');
    assert.deepEqual(pathsOf(error, [draft], { ...draft, name: 'New' }), ['timeoutMs']);
  });

  it('do not move to another row when a row is removed', () => {
    const emptyLatency = { type: 'max_latency', path: '', expected: '' };
    const emptyHeader = { type: 'header_equals', path: '', expected: '' };
    const draft = { ...newScenario('valid'), assertions: [emptyLatency, emptyHeader] };
    const error = errorAt('0.assertions.0.expected');
    assert.deepEqual(pathsOf(error, [draft], draft), ['assertions.0.expected']);
    // The next check has the same empty value, but is of another type.
    assert.deepEqual(pathsOf(error, [draft], { ...draft, assertions: [emptyHeader] }), []);
    assert.deepEqual(pathsOf(error, [draft], { ...draft, assertions: [] }), []);

    const ordered = newScenario('out_of_order');
    ordered.events[0] = { eventType: 'a b', payloadJson: '{}' };
    const eventError = errorAt('0.events.0.eventType');
    assert.equal(pathsOf(eventError, [ordered], ordered).length, 1);
    assert.deepEqual(pathsOf(eventError, [ordered], removeEvent(addEvent(ordered), 0)), []);
  });

  it('about a whole list disappear when the list changes', () => {
    const draft = { ...addEvent(newScenario('out_of_order')), sequenceOrder: [1, 2, 3] };
    const error = errorAt('0.sequenceOrder');
    assert.equal(pathsOf(error, [draft], draft).length, 1);
    const moved = { ...draft, sequenceOrder: [2, 1, 3] };
    assert.deepEqual(pathsOf(error, [draft], moved), []);
  });
});
