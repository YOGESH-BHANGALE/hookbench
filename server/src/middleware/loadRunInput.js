import { requireOwnedEndpoint, requireOwnedSuite } from '../services/access.service.js';
import { loadRerun } from '../services/run.service.js';

// Both set req.runInput for the handler, and req.endpoint for the rate limits.

export async function loadSuiteForRun(req, res, next) {
  const suite = await requireOwnedSuite(req.user.id, req.validated.params.suiteId);
  const endpoint = await requireOwnedEndpoint(req.user.id, suite.endpoint);
  req.runInput = { suite, endpoint, scenarios: suite.scenarios.filter(({ enabled }) => enabled) };
  req.endpoint = endpoint;
  next();
}

export async function loadCaseForRerun(req, res, next) {
  req.runInput = await loadRerun(req.user.id, req.validated.params.caseId);
  req.endpoint = req.runInput.endpoint;
  next();
}
