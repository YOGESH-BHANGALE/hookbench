import { Project, TestRun, TestSuite, WebhookEndpoint } from '../models/index.js';
import { createWithinLimit } from '../utils/createWithinLimit.js';
import { HttpError } from '../utils/httpError.js';
import {
  inOwnedProject,
  requireChangeableProject,
  requireOwnedEndpoint,
  requireOwnedProject,
  requireOwnedSuite,
} from './access.service.js';
import { MAX_SCENARIO_MS, worstCaseMs } from './scenarioPlan.js';

const MAX_SUITES_PER_PROJECT = 50;
const NEEDS_SECRET = ['invalid_signature', 'missing_signature'];

// A suite may only use an endpoint from its own project.
async function requireEndpointInProject(userId, endpointId, projectId) {
  const endpoint = await requireOwnedEndpoint(userId, endpointId);
  if (String(endpoint.project) !== String(projectId)) {
    throw new HttpError(404, 'Endpoint not found');
  }
  return endpoint;
}

// Rules that depend on the endpoint. Also used when a run is created, because
// the endpoint may have changed since the suite was saved.
export function findScenarioProblems(scenarios, endpoint) {
  // After a URL change the secret is only missing until it is entered again.
  const hasSecret = Boolean(endpoint.encryptedSecret) || endpoint.credentialsRequired;
  const problems = [];

  for (const [index, scenario] of scenarios.entries()) {
    if (!scenario.enabled) continue;
    if (NEEDS_SECRET.includes(scenario.type) && !hasSecret) {
      problems.push({
        path: `scenarios.${index}.type`,
        message: 'Signature scenarios need an endpoint with a signing secret',
      });
    }
    if (worstCaseMs(scenario, endpoint.timeoutMs) > MAX_SCENARIO_MS) {
      problems.push({
        path: `scenarios.${index}.timeoutMs`,
        message: `This scenario could take more than ${MAX_SCENARIO_MS / 1000} seconds. Use a shorter timeout or fewer deliveries`,
      });
    }
  }
  return problems;
}

function checkScenarios(scenarios, endpoint) {
  const details = findScenarioProblems(scenarios, endpoint);
  if (details.length > 0) throw new HttpError(400, 'Validation failed', { details });
}

const toStored = ({ id, ...settings }) => (id ? { _id: id, ...settings } : settings);

export async function listSuites(userId, projectId) {
  await requireOwnedProject(userId, projectId);
  return TestSuite.find({ project: projectId })
    .select('-scenarios.events -scenarios.assertions')
    .sort({ updatedAt: -1 });
}

export async function createSuite(userId, projectId, { name, endpointId, scenarios }) {
  await requireChangeableProject(userId, projectId);
  const endpoint = await requireEndpointInProject(userId, endpointId, projectId);
  if (scenarios.some(({ id }) => id)) {
    throw new HttpError(400, 'Validation failed', {
      details: [{ path: 'scenarios', message: 'A new suite cannot contain scenario IDs' }],
    });
  }
  checkScenarios(scenarios, endpoint);

  const document = { project: projectId, endpoint: endpointId, name, scenarios };
  const suite = await createWithinLimit(TestSuite, document, {
    filter: { project: projectId },
    max: MAX_SUITES_PER_PROJECT,
    message: `A project can have at most ${MAX_SUITES_PER_PROJECT} suites`,
  });

  // Either may have been deleted since it was checked above.
  const stillThere =
    (await Project.exists({ _id: projectId, deletingAt: null })) &&
    (await WebhookEndpoint.exists({ _id: endpointId }));
  if (!stillThere) {
    await TestSuite.deleteOne({ _id: suite._id });
    throw new HttpError(409, 'The project or endpoint has just been deleted');
  }
  return suite;
}

export function getSuite(userId, suiteId) {
  return requireOwnedSuite(userId, suiteId);
}

const conflict = () =>
  new HttpError(409, 'This suite was changed in the meantime. Reload it and try again', {
    code: 'version_conflict',
  });

export async function updateSuite(userId, suiteId, { version, endpointId, name, scenarios }) {
  const suite = await requireOwnedSuite(userId, suiteId);
  await requireChangeableProject(userId, suite.project);
  if (suite.version !== version) throw conflict();

  const known = new Set(suite.scenarios.map(({ id }) => id));
  const unknown = scenarios?.findIndex(({ id }) => id && !known.has(id)) ?? -1;
  if (unknown >= 0) {
    throw new HttpError(400, 'Validation failed', {
      details: [{ path: `scenarios.${unknown}.id`, message: 'This suite has no such scenario' }],
    });
  }

  if (endpointId || scenarios) {
    const endpoint = await requireEndpointInProject(
      userId,
      endpointId ?? suite.endpoint,
      suite.project,
    );
    checkScenarios(scenarios ?? suite.scenarios, endpoint);
  }

  const set = {};
  if (name !== undefined) set.name = name;
  if (endpointId) set.endpoint = endpointId;
  if (scenarios) set.scenarios = scenarios.map(toStored);

  const updated = await TestSuite.findOneAndUpdate(
    { ...(await inOwnedProject(userId, suiteId)), version },
    { $set: set, $inc: { version: 1 } },
    { returnDocument: 'after', runValidators: true },
  );
  if (!updated) throw conflict();
  return updated;
}

// Old reports stay: they contain their own copy of everything they show.
export async function deleteSuite(userId, suiteId) {
  const suite = await requireOwnedSuite(userId, suiteId);
  if (await TestRun.exists({ suite: suite._id, status: { $in: ['queued', 'running'] } })) {
    throw new HttpError(409, 'This suite has an unfinished test run');
  }
  await TestSuite.deleteOne(await inOwnedProject(userId, suiteId));
}
