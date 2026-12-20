// Shown in place of a stored value. It is never accepted as input.
export const MASK = '••••••';

// Every response lists its fields here, so a new model field (such as a
// password hash or a secret) is never sent to the client by accident.

export function presentUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    createdAt: user.createdAt,
  };
}

export function presentProject(project) {
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
}

// The URL's path is always hidden, because some providers put tokens in it.
export function presentEndpoint(endpoint) {
  return {
    id: endpoint.id,
    projectId: String(endpoint.project),
    name: endpoint.name,
    url: `${endpoint.origin}/${MASK}`,
    method: endpoint.method,
    headers: endpoint.headers.map(({ name }) => ({ name, value: MASK })),
    hasSecret: Boolean(endpoint.encryptedSecret),
    signatureHeader: endpoint.signatureHeader,
    credentialsRequired: endpoint.credentialsRequired,
    timeoutMs: endpoint.timeoutMs,
    expectedStatus: { min: endpoint.expectedStatus.min, max: endpoint.expectedStatus.max },
    active: endpoint.active,
    authorisationConfirmedAt: endpoint.authorisationConfirmedAt,
    version: endpoint.version,
    createdAt: endpoint.createdAt,
    updatedAt: endpoint.updatedAt,
  };
}

function presentScenario(scenario) {
  const { _id, ...settings } = scenario.toObject();
  return { id: String(_id), ...settings };
}

export function presentSuite(suite) {
  return {
    id: suite.id,
    projectId: String(suite.project),
    endpointId: String(suite.endpoint),
    name: suite.name,
    version: suite.version,
    scenarios: suite.scenarios.map(presentScenario),
    createdAt: suite.createdAt,
    updatedAt: suite.updatedAt,
  };
}

// For lists: without the scenarios, whose payloads can be large.
export function presentSuiteSummary(suite) {
  return {
    id: suite.id,
    projectId: String(suite.project),
    endpointId: String(suite.endpoint),
    name: suite.name,
    version: suite.version,
    scenarioCount: suite.scenarios.length,
    enabledCount: suite.scenarios.filter(({ enabled }) => enabled).length,
    createdAt: suite.createdAt,
    updatedAt: suite.updatedAt,
  };
}

// For lists: without the scenarios, whose payloads can be large.
export function presentRunSummary(run) {
  const { name, origin, method, signatureHeader } = run.endpointSnapshot;
  const { total, passed, failed, inconclusive } = run.summary;
  return {
    id: run.id,
    projectId: String(run.project),
    suiteId: String(run.suite),
    suiteName: run.suiteName,
    suiteVersion: run.suiteVersion,
    endpointId: String(run.endpoint),
    endpoint: { name, url: `${origin}/${MASK}`, method, signatureHeader },
    status: run.status,
    failureReason: run.failureReason,
    summary: { total, passed, failed, inconclusive },
    retryOf: run.retryOf && {
      runId: String(run.retryOf.run),
      caseId: String(run.retryOf.caseResult),
    },
    createdAt: run.createdAt,
    startedAt: run.startedAt,
    completedAt: run.completedAt,
  };
}

export function presentRun(run) {
  return {
    ...presentRunSummary(run),
    scenarios: run.scenarios.map((scenario) => {
      const { caseResultId, ...settings } = presentScenario(scenario);
      return { ...settings, caseId: String(caseResultId) };
    }),
  };
}

export function presentCase(result) {
  return {
    id: result.id,
    runId: String(result.run),
    scenarioId: String(result.scenarioId),
    position: result.position,
    name: result.scenarioName,
    type: result.scenarioType,
    status: result.status,
    reason: result.reason,
    checks: result.assertionResults.map(({ name, passed, expected, actual }) => ({
      name,
      passed,
      expected,
      actual,
    })),
    attemptCount: result.attemptCount,
    durationMs: result.totalDurationMs,
    startedAt: result.startedAt,
    completedAt: result.completedAt,
  };
}

const presentHeaders = (headers) => headers.map(({ name, value }) => ({ name, value }));

// Everything here was redacted before it was stored.
export function presentAttempt(attempt) {
  const hasResponse = attempt.outcome === 'response';
  return {
    id: attempt.id,
    deliveryIndex: attempt.deliveryIndex,
    attemptNumber: attempt.attemptNumber,
    eventId: attempt.eventId,
    deliveryId: attempt.deliveryId,
    eventType: attempt.eventType,
    sequence: attempt.sequence,
    outcome: attempt.outcome,
    errorCode: attempt.errorCode,
    latencyMs: attempt.latencyMs,
    sentAt: attempt.sentAt,
    request: {
      method: attempt.requestMethod,
      host: attempt.requestUrlHost,
      headers: presentHeaders(attempt.requestHeadersRedacted),
      body: attempt.requestBodyPreview,
    },
    response: hasResponse
      ? {
          status: attempt.responseStatus,
          headers: presentHeaders(attempt.responseHeadersRedacted),
          body: attempt.responseBodyPreview,
          truncated: attempt.responseBodyTruncated,
        }
      : null,
  };
}
