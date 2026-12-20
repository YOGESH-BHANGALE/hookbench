// How many requests a scenario can send and how long that can take. Used when a
// suite is saved and again when a run is created, so that a run which could
// never finish is refused with a clear message.

export const MAX_ATTEMPTS_PER_RUN = 50;
export const MAX_SCENARIO_MS = 60_000;

export function countDeliveries({ type, duplicateCount, events }) {
  return type === 'duplicate' ? duplicateCount : events.length;
}

export function countMaxAttempts(scenario) {
  return countDeliveries(scenario) * (scenario.maxAttempts ?? 1);
}

export function worstCaseMs(scenario, endpointTimeoutMs) {
  const waiting = (scenario.retryDelaysMs ?? []).reduce((sum, delay) => sum + delay, 0);
  return countMaxAttempts(scenario) * (scenario.timeoutMs ?? endpointTimeoutMs) + waiting;
}
