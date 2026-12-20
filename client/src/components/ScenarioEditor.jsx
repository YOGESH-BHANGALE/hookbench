import { useId } from 'react';
import {
  addEvent,
  MAX_EVENTS,
  MIN_EVENTS,
  moveItem,
  removeEvent,
  setMaxAttempts,
} from '../scenarioDraft.js';
import { errorFor, Field, MoveButton } from './ui.jsx';

const MAX_CHECKS = 10;
const MIN_DUPLICATES = 2;
const MAX_DUPLICATES = 20;
const SUCCESS = { min: 200, max: 299 };

// These types always have exactly one expected range.
const ONE_RANGE_TYPES = ['invalid_signature', 'missing_signature', 'retry'];
const SEVERAL_DELIVERIES_TYPES = ['duplicate', 'out_of_order'];

const CHECK_TYPES = {
  max_latency: 'Maximum response time',
  header_equals: 'Response header equals',
  json_path_equals: 'JSON value equals',
};

const replaceAt = (list, index, change) =>
  list.map((item, at) => (at === index ? { ...item, ...change } : item));
const removeAt = (list, index) => list.filter((_, at) => at !== index);

const isDuplicateCount = (count) =>
  Number.isInteger(count) && count >= MIN_DUPLICATES && count <= MAX_DUPLICATES;

// Null while the number of deliveries is empty or not allowed.
function countDeliveries({ type, duplicateCount, events }) {
  if (type !== 'duplicate') return events.length;
  return isDuplicateCount(duplicateCount) ? duplicateCount : null;
}

// One range for each delivery. New deliveries start with the last known range.
const fitRanges = (ranges, count) =>
  Array.from({ length: count }, (_, index) => ranges[index] ?? ranges.at(-1) ?? SUCCESS);

// ---------- Building blocks

// Passes on a number, or '' when the field is empty.
function NumberField({ label, hint, error, value, min, max, onChange }) {
  return (
    <Field label={label} hint={hint} error={error}>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={({ target }) => onChange(target.value === '' ? '' : Number(target.value))}
      />
    </Field>
  );
}

// Fields that belong together, with an error that is about all of them.
function Group({ legend, hint, error, children }) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <fieldset className="stack" aria-describedby={describedBy || undefined}>
      <legend>{legend}</legend>
      {hint && (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {children}
      {error && (
        <p className="field-error" id={`${id}-error`}>
          {error}
        </p>
      )}
    </fieldset>
  );
}

// The aria-label starts with the visible text and adds what the button is for.
function SmallButton({ text, about, danger, disabled, onClick }) {
  return (
    <button
      type="button"
      className={`button button-small ${danger ? 'button-danger' : ''}`}
      aria-label={about && `${text}: ${about}`}
      disabled={disabled}
      onClick={onClick}
    >
      {text}
    </button>
  );
}

// ---------- Events

function EventFields({ item, path, errorAt, onChange }) {
  return (
    <>
      <Field label="Event type" error={errorAt(`${path}.eventType`)}>
        <input
          value={item.eventType}
          required
          onChange={(event) => onChange({ eventType: event.target.value })}
        />
      </Field>
      <Field
        label="Payload (JSON)"
        hint="Sent exactly as written here. Do not use real customer data or secrets."
        error={errorAt(`${path}.payloadJson`)}
      >
        <textarea
          className="code"
          rows={6}
          spellCheck={false}
          value={item.payloadJson}
          onChange={(event) => onChange({ payloadJson: event.target.value })}
        />
      </Field>
    </>
  );
}

// With one range per delivery, expectedStatuses[i] belongs to sequenceOrder[i],
// not to the event with number i + 1. Both lists must change together.
function OrderedEvents({ scenario, errorAt, exactError, onChange, onEventChange }) {
  const { events, sequenceOrder, expectedStatuses } = scenario;
  const changeRanges = (change) =>
    expectedStatuses.length > 1 ? change(expectedStatuses) : expectedStatuses;

  // addEvent() sends the new event first, so its range comes first too.
  const add = () =>
    onChange({
      ...addEvent(scenario),
      expectedStatuses: changeRanges((ranges) => [SUCCESS, ...ranges]),
    });
  const remove = (index) =>
    onChange({
      ...removeEvent(scenario, index),
      expectedStatuses: changeRanges((ranges) =>
        removeAt(ranges, sequenceOrder.indexOf(index + 1)),
      ),
    });
  const move = (place, offset) =>
    onChange({
      ...scenario,
      sequenceOrder: moveItem(sequenceOrder, place, offset),
      expectedStatuses: changeRanges((ranges) => moveItem(ranges, place, offset)),
    });

  return (
    <>
      <Group
        legend="Events"
        hint={`${MIN_EVENTS} to ${MAX_EVENTS} events, in the order in which they happened.`}
        error={exactError('events')}
      >
        {events.map((item, index) => (
          <Group legend={`Event ${index + 1}`} key={index}>
            <EventFields
              item={item}
              path={`events.${index}`}
              errorAt={errorAt}
              onChange={(change) => onEventChange(index, change)}
            />
            <div>
              <SmallButton
                text="Remove"
                about={`event ${index + 1}`}
                danger
                disabled={events.length <= MIN_EVENTS}
                onClick={() => remove(index)}
              />
            </div>
          </Group>
        ))}
        <div>
          <SmallButton text="Add event" disabled={events.length >= MAX_EVENTS} onClick={add} />
        </div>
      </Group>
      <Group
        legend="Sending order"
        hint="The order in which the events are sent. It must differ from the order above."
        error={errorAt('sequenceOrder')}
      >
        <ol className="stack-tight">
          {sequenceOrder.map((number, place) => (
            // The key keeps the keyboard focus on the event that is moved.
            <li className="row" key={number}>
              <span>
                {place + 1}. Event {number}{' '}
                <span className="muted">{events[number - 1]?.eventType}</span>
              </span>
              {/* Together, so that a narrow screen does not separate them. */}
              <span className="row">
                <MoveButton
                  text="Move up"
                  about={`event ${number}`}
                  atEnd={place === 0}
                  onClick={() => move(place, -1)}
                />
                <MoveButton
                  text="Move down"
                  about={`event ${number}`}
                  atEnd={place === sequenceOrder.length - 1}
                  onClick={() => move(place, 1)}
                />
              </span>
            </li>
          ))}
        </ol>
      </Group>
    </>
  );
}

// ---------- Expected response

function RangeFields({ range, path, errorAt, exactError, onChange }) {
  return (
    <div className="field-row">
      <NumberField
        label="Lowest status"
        min={100}
        max={599}
        value={range.min}
        // An error of the range itself says that the lowest is above the highest.
        error={errorAt(`${path}.min`) ?? exactError(path)}
        onChange={(min) => onChange({ min })}
      />
      <NumberField
        label="Highest status"
        min={100}
        max={599}
        value={range.max}
        error={errorAt(`${path}.max`)}
        onChange={(max) => onChange({ max })}
      />
    </div>
  );
}

function StatusRanges({ scenario, errorAt, exactError, onChange }) {
  const { type, expectedStatuses: ranges, sequenceOrder } = scenario;
  const setRanges = (expectedStatuses) => onChange({ ...scenario, expectedStatuses });

  const canChoose = !ONE_RANGE_TYPES.includes(type);
  const hasSeveral = SEVERAL_DELIVERIES_TYPES.includes(type);
  const deliveries = countDeliveries(scenario);
  // The choice is not stored: the number of ranges already says what it is.
  const choice = ['endpoint', 'one'][ranges.length] ?? 'each';
  // There can be more ranges than deliveries, see DuplicateFields.
  const shownRanges = ranges.slice(0, deliveries ?? ranges.length);

  const choose = (next) => {
    if (next === 'endpoint') setRanges([]);
    if (next === 'one') setRanges(fitRanges(ranges, 1));
    if (next === 'each' && deliveries !== null) setRanges(fitRanges(ranges, deliveries));
  };

  const fields = (range, index) => (
    <RangeFields
      range={range}
      path={`expectedStatuses.${index}`}
      errorAt={errorAt}
      exactError={exactError}
      onChange={(change) => setRanges(replaceAt(ranges, index, change))}
    />
  );

  return (
    <Group
      legend="Expected status"
      hint={
        type === 'retry'
          ? 'The response that ends the retries. Cannot include 429 or 500 and above, because those cause a retry.'
          : undefined
      }
      error={exactError('expectedStatuses')}
    >
      {canChoose && (
        <Field
          label="Which status to expect"
          hint={
            deliveries === null
              ? `For one range per delivery, first enter ${MIN_DUPLICATES} to ${MAX_DUPLICATES} deliveries.`
              : undefined
          }
        >
          <select value={choice} onChange={(event) => choose(event.target.value)}>
            <option value="endpoint">The range set on the endpoint</option>
            <option value="one">{hasSeveral ? 'One range for all deliveries' : 'One range'}</option>
            {hasSeveral && (
              <option value="each" disabled={deliveries === null}>
                One range per delivery
              </option>
            )}
          </select>
        </Field>
      )}
      {choice === 'each'
        ? shownRanges.map((range, index) => (
            <Group
              legend={
                type === 'out_of_order'
                  ? `Delivery ${index + 1} (event ${sequenceOrder[index]})`
                  : `Delivery ${index + 1}`
              }
              key={index}
            >
              {fields(range, index)}
            </Group>
          ))
        : choice === 'one' && fields(ranges[0], 0)}
    </Group>
  );
}

function CheckFields({ check, path, errorAt, onChange }) {
  const { type } = check;
  return (
    <div className="field-row">
      <Field label="Type" error={errorAt(`${path}.type`)}>
        <select
          value={type}
          // The old path and value have another meaning for the new type.
          onChange={(event) => onChange({ type: event.target.value, path: '', expected: '' })}
        >
          {Object.entries(CHECK_TYPES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      {type === 'header_equals' && (
        <Field label="Header name" error={errorAt(`${path}.path`)}>
          <input
            value={check.path}
            maxLength={100}
            spellCheck={false}
            onChange={(event) => onChange({ path: event.target.value })}
          />
        </Field>
      )}
      {type === 'json_path_equals' && (
        <Field
          label="JSON path"
          hint="For example data.items[0].id"
          error={errorAt(`${path}.path`)}
        >
          <input
            value={check.path}
            maxLength={200}
            spellCheck={false}
            onChange={(event) => onChange({ path: event.target.value })}
          />
        </Field>
      )}
      {type === 'max_latency' ? (
        <Field label="Milliseconds" hint="1 to 10000" error={errorAt(`${path}.expected`)}>
          <input
            type="number"
            min={1}
            max={10000}
            value={check.expected}
            // Stays text: the API stores the expected value of every check as text.
            onChange={(event) => onChange({ expected: event.target.value })}
          />
        </Field>
      ) : (
        <Field
          label="Expected value"
          hint={
            type === 'json_path_equals'
              ? 'As JSON: "paid" (with quotes), 10, true or null'
              : undefined
          }
          error={errorAt(`${path}.expected`)}
        >
          <input
            value={check.expected}
            maxLength={1000}
            spellCheck={false}
            onChange={(event) => onChange({ expected: event.target.value })}
          />
        </Field>
      )}
    </div>
  );
}

function Checks({ scenario, errorAt, exactError, onChange }) {
  const { assertions } = scenario;
  const setChecks = (next) => onChange({ ...scenario, assertions: next });
  return (
    <Group
      legend="Response checks"
      hint={`Optional, at most ${MAX_CHECKS}.${
        scenario.type === 'retry' ? ' Only the last attempt is checked.' : ''
      }`}
      error={exactError('assertions')}
    >
      {assertions.map((check, index) => (
        <Group legend={`Check ${index + 1}`} key={index}>
          <CheckFields
            check={check}
            path={`assertions.${index}`}
            errorAt={errorAt}
            onChange={(change) => setChecks(replaceAt(assertions, index, change))}
          />
          <div>
            <SmallButton
              text="Remove"
              about={`check ${index + 1}`}
              danger
              onClick={() => setChecks(removeAt(assertions, index))}
            />
          </div>
        </Group>
      ))}
      <div>
        <SmallButton
          text="Add check"
          disabled={assertions.length >= MAX_CHECKS}
          onClick={() =>
            setChecks([...assertions, { type: 'max_latency', path: '', expected: '' }])
          }
        />
      </div>
    </Group>
  );
}

// ---------- Settings of one scenario type

function DuplicateFields({ scenario, errorAt, onChange }) {
  const setCount = (duplicateCount) => {
    const { expectedStatuses } = scenario;
    // Ranges are added but never removed here: the number passes through 2 while
    // the user types 20. toRequest() leaves out the ranges that are too many.
    const extend =
      expectedStatuses.length > 1 &&
      isDuplicateCount(duplicateCount) &&
      duplicateCount > expectedStatuses.length;
    onChange({
      ...scenario,
      duplicateCount,
      expectedStatuses: extend ? fitRanges(expectedStatuses, duplicateCount) : expectedStatuses,
    });
  };
  return (
    <NumberField
      label="Number of deliveries"
      hint={`${MIN_DUPLICATES} to ${MAX_DUPLICATES}, including the first one.`}
      min={MIN_DUPLICATES}
      max={MAX_DUPLICATES}
      value={scenario.duplicateCount}
      error={errorAt('duplicateCount')}
      onChange={setCount}
    />
  );
}

function RetryFields({ scenario, errorAt, exactError, onChange }) {
  const { maxAttempts, retryDelaysMs } = scenario;
  return (
    <Group
      legend="Retries"
      hint="The receiver has to fail first, for example when the X-HookBench-Attempt header is 1. If the first attempt succeeds, the result is inconclusive."
      error={exactError('retryDelaysMs')}
    >
      <div className="field-row">
        <Field label="Attempts" error={errorAt('maxAttempts')}>
          <select
            value={maxAttempts}
            // A select returns text, but the API and setMaxAttempts() need a number.
            onChange={(event) => onChange(setMaxAttempts(scenario, Number(event.target.value)))}
          >
            <option value={2}>2</option>
            <option value={3}>3</option>
          </select>
        </Field>
        {retryDelaysMs.map((delay, index) => (
          <NumberField
            key={index}
            label={`Delay before attempt ${index + 2} (ms)`}
            hint="0 to 5000"
            min={0}
            max={5000}
            value={delay}
            error={errorAt(`retryDelaysMs.${index}`)}
            onChange={(next) =>
              onChange({
                ...scenario,
                retryDelaysMs: retryDelaysMs.map((old, at) => (at === index ? next : old)),
              })
            }
          />
        ))}
      </div>
    </Group>
  );
}

function OutcomeField({ scenario, errorAt, onChange }) {
  return (
    <Field label="Expected outcome" error={errorAt('expectedOutcome')}>
      <select
        value={scenario.expectedOutcome}
        onChange={(event) => onChange({ ...scenario, expectedOutcome: event.target.value })}
      >
        <option value="timeout">The receiver does not answer in time</option>
        <option value="response">The receiver answers in time</option>
      </select>
    </Field>
  );
}

// ---------- The form

// The form for one scenario. It holds no state of its own: every change is
// passed up with onChange(nextScenario).
export function ScenarioEditor({ scenario, errors, onChange }) {
  const { type } = scenario;
  const errorAt = (path) => errorFor({ details: errors }, path);
  // Without the errors of the fields inside, which are shown at those fields.
  const exactError = (path) => errors.find((item) => item.path === path)?.message;
  const shared = { scenario, errorAt, exactError, onChange };

  const setEvent = (index, change) =>
    onChange({ ...scenario, events: replaceAt(scenario.events, index, change) });
  const expectsResponse = type !== 'timeout' || scenario.expectedOutcome !== 'timeout';

  return (
    <div className="form">
      <Field label="Scenario name" error={errorAt('name')}>
        <input
          value={scenario.name}
          required
          maxLength={100}
          onChange={(event) => onChange({ ...scenario, name: event.target.value })}
        />
      </Field>
      <NumberField
        label="Timeout in milliseconds"
        hint="1000 to 10000. Leave empty to use the endpoint's timeout."
        min={1000}
        max={10000}
        value={scenario.timeoutMs}
        error={errorAt('timeoutMs')}
        onChange={(timeoutMs) => onChange({ ...scenario, timeoutMs })}
      />

      {type === 'duplicate' && <DuplicateFields {...shared} />}
      {type === 'retry' && <RetryFields {...shared} />}
      {type === 'timeout' && <OutcomeField {...shared} />}

      {type === 'out_of_order' ? (
        <OrderedEvents {...shared} onEventChange={setEvent} />
      ) : (
        <EventFields
          item={scenario.events[0]}
          path="events.0"
          errorAt={errorAt}
          onChange={(change) => setEvent(0, change)}
        />
      )}

      {expectsResponse && (
        <>
          <StatusRanges {...shared} />
          <Checks {...shared} />
        </>
      )}
    </div>
  );
}
