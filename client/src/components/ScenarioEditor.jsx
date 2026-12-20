import { errorFor, Field } from './ui.jsx';

// The form for one scenario. It holds no state of its own: every change is
// passed up with onChange(nextScenario).
export function ScenarioEditor({ scenario, errors, onChange }) {
  const error = (path) => errorFor({ details: errors }, path);
  const setEvent = (index, change) =>
    onChange({
      ...scenario,
      events: scenario.events.map((event, at) => (at === index ? { ...event, ...change } : event)),
    });

  return (
    <div className="form">
      <Field label="Scenario name" error={error('name')}>
        <input
          value={scenario.name}
          required
          maxLength={100}
          onChange={(event) => onChange({ ...scenario, name: event.target.value })}
        />
      </Field>
      {scenario.events.map((item, index) => (
        <div className="form" key={index}>
          <Field label="Event type" error={error(`events.${index}.eventType`)}>
            <input
              value={item.eventType}
              required
              onChange={(event) => setEvent(index, { eventType: event.target.value })}
            />
          </Field>
          <Field
            label="Payload (JSON)"
            hint="Sent exactly as written here. Do not use real customer data or secrets."
            error={error(`events.${index}.payloadJson`)}
          >
            <textarea
              className="code"
              rows={6}
              spellCheck={false}
              value={item.payloadJson}
              onChange={(event) => setEvent(index, { payloadJson: event.target.value })}
            />
          </Field>
        </div>
      ))}
    </div>
  );
}
