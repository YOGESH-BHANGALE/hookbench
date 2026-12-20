import { useState } from 'react';
import { describeReason, describeResult, formatDuration, formatTime } from '../format.js';

function prettyJson(text) {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

function Headers({ headers }) {
  if (headers.length === 0) return <p className="muted">No headers recorded</p>;
  return (
    <dl className="header-list mono">
      {headers.map(({ name, value }, index) => (
        // The same name can appear twice.
        <div key={index} style={{ display: 'contents' }}>
          <dt className="muted">{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Body({ text, formatted }) {
  if (!text) return <p className="muted">Empty body</p>;
  return <pre className="payload">{formatted ? prettyJson(text) : text}</pre>;
}

// The attempts of one scenario in sending order, and the details of one of them.
export function AttemptInspector({ attempts }) {
  const [selected, setSelected] = useState(attempts[0]?.id);
  const [view, setView] = useState('request');
  const [formatted, setFormatted] = useState(false);
  if (attempts.length === 0) return <p className="muted">No request was sent.</p>;

  const attempt = attempts.find(({ id }) => id === selected) ?? attempts[0];
  const { request, response } = attempt;
  const severalDeliveries = attempts.some(({ deliveryIndex }) => deliveryIndex > 0);

  return (
    <div className="inspector">
      <ol className="timeline" aria-label="Delivery timeline">
        {attempts.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              aria-pressed={item === attempt}
              onClick={() => setSelected(item.id)}
            >
              <span className="dot" />
              <span>
                <strong>
                  {severalDeliveries
                    ? `Delivery ${item.deliveryIndex + 1}`
                    : `Attempt ${item.attemptNumber}`}
                </strong>
                {item.sequence && ` (event ${item.sequence})`}
                <span className="small" style={{ display: 'block' }}>
                  {describeResult({ ...item, status: item.response?.status })}
                </span>
                <span className="muted small">
                  {formatTime(item.sentAt)} · {formatDuration(item.latencyMs)}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ol>

      <div className="stack">
        <dl className="header-list mono">
          <dt className="muted">Event ID</dt>
          <dd>{attempt.eventId}</dd>
          <dt className="muted">Delivery ID</dt>
          <dd>{attempt.deliveryId}</dd>
        </dl>
        <div className="row row-between">
          <div className="segmented" role="group" aria-label="Show">
            {['request', 'response'].map((value) => (
              <button
                type="button"
                key={value}
                aria-pressed={view === value}
                onClick={() => setView(value)}
              >
                {value === 'request' ? 'Request' : 'Response'}
              </button>
            ))}
          </div>
          <label className="check small">
            <input
              type="checkbox"
              checked={formatted}
              onChange={(event) => setFormatted(event.target.checked)}
            />
            <span>Format JSON</span>
          </label>
        </div>
        {view === 'request' && (
          <>
            <p className="mono">
              {request.method} {request.host}/••••••
            </p>
            <Headers headers={request.headers} />
            <Body text={request.body} formatted={formatted} />
          </>
        )}
        {view === 'response' &&
          (response ? (
            <>
              <p className="mono">HTTP {response.status}</p>
              <Headers headers={response.headers} />
              <Body text={response.body} formatted={formatted} />
              {response.truncated && (
                <p className="muted small">Only the beginning of the body is stored.</p>
              )}
            </>
          ) : (
            <p>
              No response:{' '}
              {attempt.outcome === 'timeout'
                ? 'the receiver did not answer in time'
                : describeReason(attempt.errorCode)}
              .
            </p>
          ))}
        <p className="muted small">
          Secrets, signatures and custom header values are hidden before a report is stored.
        </p>
      </div>
    </div>
  );
}
