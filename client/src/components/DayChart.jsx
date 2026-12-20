import { formatRate, plural } from '../format.js';

const SERIES = [
  { key: 'passed', label: 'Passed' },
  { key: 'failed', label: 'Failed' },
  { key: 'inconclusive', label: 'Inconclusive' },
];

const dayFormat = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const formatDay = (date) => dayFormat.format(new Date(date));
const countCases = (day) => day.passed + day.failed + day.inconclusive;

// The smallest even "round" number that is not below the highest bar, so the
// line in the middle of the axis is a whole number too.
function niceMaximum(value) {
  let step = 2;
  while (true) {
    for (const factor of [1, 2, 5]) if (step * factor >= value) return step * factor;
    step *= 10;
  }
}

export function DayChart({ days }) {
  const maximum = niceMaximum(Math.max(...days.map(countCases)));
  const ticks = [0, maximum / 2, maximum];
  const labelEvery = days.length > 7 ? 5 : 1;

  return (
    <div className="stack">
      <ul className="legend">
        {SERIES.map(({ key, label }) => (
          <li key={key}>
            <span className={`swatch fill-${key}`} />
            {label}
          </li>
        ))}
      </ul>
      <div className="chart">
        <div className="chart-axis" aria-hidden="true">
          {ticks.map((tick) => (
            <span key={tick} style={{ bottom: `${(tick / maximum) * 100}%` }}>
              {tick}
            </span>
          ))}
        </div>
        <div className="chart-plot">
          {ticks.map((tick) => (
            <div
              key={tick}
              className="chart-line"
              style={{ bottom: `${(tick / maximum) * 100}%` }}
            />
          ))}
          {days.map((day, index) => {
            const edge = index < days.length / 4 ? 'is-early' : 'is-late';
            const middle = index >= days.length / 4 && index < (days.length * 3) / 4;
            return (
              <button type="button" key={day.date} className={`chart-day ${middle ? '' : edge}`}>
                <span className="chart-bar">
                  {SERIES.filter(({ key }) => day[key] > 0).map(({ key }) => (
                    <span
                      key={key}
                      className={`fill-${key}`}
                      style={{ height: `max(3px, ${(day[key] / maximum) * 100}% - 2px)` }}
                    />
                  ))}
                </span>
                <span className="chart-tooltip">
                  <strong>{formatDay(day.date)}</strong>
                  <span>{plural(day.runs, 'finished run')}</span>
                  {SERIES.map(({ key, label }) => (
                    <span key={key}>
                      {label}: {day[key]}
                    </span>
                  ))}
                </span>
              </button>
            );
          })}
        </div>
        <div className="chart-labels" aria-hidden="true">
          {days.map(({ date }, index) => (
            <span key={date}>
              {(days.length - 1 - index) % labelEvery === 0 ? formatDay(date) : ''}
            </span>
          ))}
        </div>
      </div>
      <details>
        <summary>Show as a table</summary>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Day (UTC)</th>
                <th className="number">Runs</th>
                {SERIES.map(({ key, label }) => (
                  <th key={key} className="number">
                    {label}
                  </th>
                ))}
                <th className="number">Pass rate</th>
              </tr>
            </thead>
            <tbody>
              {days.map((day) => (
                <tr key={day.date}>
                  <td>{formatDay(day.date)}</td>
                  <td className="number">{day.runs}</td>
                  {SERIES.map(({ key }) => (
                    <td key={key} className="number">
                      {day[key]}
                    </td>
                  ))}
                  <td className="number">{formatRate(day.passRate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
