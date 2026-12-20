// Checks one response. Works on the raw response in memory, so "actual" values
// must be redacted before they are stored.
//
// Each check gives { name, passed, expected, actual }. passed is null when the
// check could not be made.

export const formatRange = ({ min, max }) => (min === max ? String(min) : `${min}-${max}`);

// Follows a path such as data.items[0].id. Returns undefined if it leads nowhere.
function readPath(value, path) {
  let current = value;
  for (const key of path.split(/[.[\]]+/).filter(Boolean)) {
    if (current === null || typeof current !== 'object' || !Object.hasOwn(current, key)) {
      return undefined;
    }
    current = current[key];
  }
  return current;
}

function checkJsonPath({ path, expected }, { body, truncated }) {
  const name = `JSON ${path}`;
  if (truncated) {
    return { name, passed: null, expected, actual: 'response too large', reason: 'response_too_large' };
  }

  let json;
  try {
    json = JSON.parse(body);
  } catch {
    return { name, passed: false, expected, actual: 'response is not JSON' };
  }
  const actual = readPath(json, path);
  return {
    name,
    passed: actual === JSON.parse(expected),
    expected,
    actual: actual === undefined ? 'missing' : JSON.stringify(actual),
  };
}

const CHECKS = {
  max_latency: ({ expected }, { latencyMs }) => ({
    name: 'Latency',
    passed: latencyMs <= Number(expected),
    expected: `at most ${expected} ms`,
    actual: `${latencyMs} ms`,
  }),
  header_equals: ({ path, expected }, { headers }) => ({
    name: `Header ${path}`,
    passed: headers.get(path) === expected,
    expected,
    actual: headers.get(path) ?? 'missing',
  }),
  json_path_equals: checkJsonPath,
};

export function checkStatus(status, range) {
  return {
    name: 'Status',
    passed: status >= range.min && status <= range.max,
    expected: formatRange(range),
    actual: String(status),
  };
}

// Used when there was no response, or when none was expected.
export function checkOutcome(passed, expected, actual) {
  return { name: 'Outcome', passed, expected, actual };
}

export function checkResponse(response, range, assertions) {
  return [
    checkStatus(response.status, range),
    ...assertions.map((assertion) => CHECKS[assertion.type](assertion, response)),
  ];
}
