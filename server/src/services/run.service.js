import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import {
  DeliveryAttempt,
  Project,
  TestCaseResult,
  TestRun,
  TestSuite,
} from '../models/index.js';
import { describeError } from '../utils/describeError.js';
import { HttpError, tooManyRequests } from '../utils/httpError.js';
import {
  inOwnedProject,
  requireChangeableProject,
  requireOwnedCase,
  requireOwnedEndpoint,
  requireOwnedProject,
  requireOwnedRun,
} from './access.service.js';
import { requireUsableEndpoint } from './endpoint.service.js';
import { findScenarioProblems } from './suite.service.js';

// This is the only file that writes to TestRun. Every update filters on the
// status "queued" or "running", so a finished report can never change.

const MAX_QUEUED_RUNS_PER_USER = 5;
const RUNS_PER_PAGE = 20;
const DUPLICATE_KEY = 11000;

// Removed whenever a run ends: the encrypted credentials are no longer needed.
const END_OF_RUN = { execution: 1, claimToken: 1, leaseExpiresAt: 1 };

// ---------- Creating

// A complete copy with every default filled in, so later edits to the suite or
// endpoint change neither what is sent nor what the report says.
function snapshotScenario(scenario, endpoint) {
  const copy = scenario.toObject();
  const expectsTimeout = copy.expectedOutcome === 'timeout';
  if (copy.expectedStatuses.length === 0 && !expectsTimeout) {
    const { min, max } = endpoint.expectedStatus;
    copy.expectedStatuses = [{ min, max }];
  }
  copy.timeoutMs ??= endpoint.timeoutMs;
  // Chosen now, so requests can refer to a result that is not saved yet.
  copy.caseResultId = new mongoose.Types.ObjectId();
  return copy;
}

export async function createRun(userId, { suite, endpoint, scenarios, retryOf }) {
  await requireChangeableProject(userId, suite.project);
  requireUsableEndpoint(endpoint);
  if (scenarios.length === 0) throw new HttpError(409, 'This suite has no enabled scenarios');
  const problems = findScenarioProblems(scenarios, endpoint);
  if (problems.length > 0) {
    throw new HttpError(409, problems[0].message, { details: problems });
  }

  const queuedByUser = { triggeredBy: userId, status: 'queued' };
  if ((await TestRun.countDocuments(queuedByUser)) >= MAX_QUEUED_RUNS_PER_USER) {
    throw tooManyRequests(5);
  }

  const run = await TestRun.create({
    project: suite.project,
    suite: suite._id,
    endpoint: endpoint._id,
    triggeredBy: userId,
    suiteName: suite.name,
    suiteVersion: suite.version,
    endpointSnapshot: {
      name: endpoint.name,
      origin: endpoint.origin,
      method: endpoint.method,
      signatureHeader: endpoint.signatureHeader,
    },
    scenarios: scenarios.map((scenario) => snapshotScenario(scenario, endpoint)),
    retryOf,
    execution: {
      encryptedUrl: endpoint.encryptedUrl,
      headers: endpoint.headers,
      encryptedSecret: endpoint.encryptedSecret,
    },
    summary: { total: scenarios.length },
  });

  // Checked again after saving, because other requests may have done the same at
  // the same moment. The filter leaves a run alone that has already started.
  const unclaimed = { _id: run._id, status: 'queued' };
  if (!(await Project.exists({ _id: suite.project, deletingAt: null }))) {
    await TestRun.deleteOne(unclaimed);
    throw new HttpError(409, 'Project is being deleted');
  }
  if ((await TestRun.countDocuments(queuedByUser)) > MAX_QUEUED_RUNS_PER_USER) {
    const { deletedCount } = await TestRun.deleteOne(unclaimed);
    if (deletedCount > 0) throw tooManyRequests(5);
  }
  return run;
}

// Runs one scenario again with the suite's and endpoint's current settings. The
// old report is not touched; only the new run knows about the connection.
export async function loadRerun(userId, caseId) {
  const { caseResult, run } = await requireOwnedCase(userId, caseId);
  if (['queued', 'running'].includes(run.status)) {
    throw new HttpError(409, 'Wait until the original run has finished');
  }

  const suite = await TestSuite.findOne(await inOwnedProject(userId, run.suite));
  if (!suite) throw new HttpError(409, 'The suite no longer exists');
  const scenario = suite.scenarios.id(caseResult.scenarioId);
  if (!scenario) throw new HttpError(409, 'The scenario no longer exists in the suite');
  if (!scenario.enabled) throw new HttpError(409, 'The scenario is disabled');

  return {
    suite,
    endpoint: await requireOwnedEndpoint(userId, suite.endpoint),
    scenarios: [scenario],
    retryOf: { run: run._id, caseResult: caseResult._id },
  };
}

// ---------- Reading

export async function listRuns(userId, projectId, { page, endpointId, suiteId }) {
  await requireOwnedProject(userId, projectId);
  const filter = {
    project: projectId,
    ...(endpointId && { endpoint: endpointId }),
    ...(suiteId && { suite: suiteId }),
  };
  const [runs, total] = await Promise.all([
    TestRun.find(filter)
      .select('-scenarios')
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * RUNS_PER_PAGE)
      .limit(RUNS_PER_PAGE),
    TestRun.countDocuments(filter),
  ]);
  return { runs, total, page, pageCount: Math.max(1, Math.ceil(total / RUNS_PER_PAGE)) };
}

export function getRun(userId, runId) {
  return requireOwnedRun(userId, runId);
}

export async function listCases(userId, runId) {
  await requireOwnedRun(userId, runId);
  return TestCaseResult.find({ run: runId }).sort({ position: 1 });
}

export async function listAttempts(userId, caseId) {
  await requireOwnedCase(userId, caseId);
  return DeliveryAttempt.find({ caseResult: caseId }).sort({ deliveryIndex: 1, attemptNumber: 1 });
}

// ---------- Changing the status

export async function cancelRun(userId, runId) {
  // Either this or the worker's claim matches a queued run, never both.
  const run = await TestRun.findOneAndUpdate(
    { ...(await inOwnedProject(userId, runId)), status: 'queued' },
    {
      $set: { status: 'cancelled', failureReason: 'cancelled_by_user', completedAt: new Date() },
      $unset: END_OF_RUN,
    },
    { returnDocument: 'after' },
  );
  if (run) return run;

  await requireOwnedRun(userId, runId);
  throw new HttpError(409, 'Only a queued run can be cancelled');
}

// Takes the oldest queued run whose endpoint is free, or returns null.
export async function claimNextRun(leaseMs) {
  const busyEndpoints = await TestRun.distinct('endpoint', { status: 'running' });
  const now = Date.now();
  try {
    return await TestRun.findOneAndUpdate(
      { status: 'queued', endpoint: { $nin: busyEndpoints } },
      {
        $set: {
          status: 'running',
          startedAt: new Date(now),
          claimToken: randomUUID(),
          leaseExpiresAt: new Date(now + leaseMs),
        },
      },
      { sort: { createdAt: 1, _id: 1 }, returnDocument: 'after' },
    ).select('+execution +claimToken');
  } catch (error) {
    // The unique index: another process started a run on this endpoint first.
    if (error.code === DUPLICATE_KEY) return null;
    throw error;
  }
}

// Only the worker that holds the claim can change a running run.
const claimedBy = (run) => ({ _id: run._id, status: 'running', claimToken: run.claimToken });

export function cancelClaimedRun(run, failureReason) {
  return TestRun.updateOne(claimedBy(run), {
    $set: { status: 'cancelled', failureReason, completedAt: new Date() },
    $unset: END_OF_RUN,
  });
}

// Saves a result once. A second attempt to save the same one is ignored.
export async function saveCaseResult(run, position, result) {
  const scenario = run.scenarios[position];
  try {
    await TestCaseResult.create({
      _id: scenario.caseResultId,
      run: run._id,
      scenarioId: scenario._id,
      position,
      scenarioName: scenario.name,
      scenarioType: scenario.type,
      ...result,
    });
  } catch (error) {
    if (error.code !== DUPLICATE_KEY) throw error;
  }
}

function summarise(results) {
  const count = (status) => results.filter((result) => result.status === status).length;
  return {
    total: results.length,
    passed: count('passed'),
    failed: count('failed'),
    inconclusive: count('inconclusive'),
  };
}

function overallStatus({ failed, inconclusive }) {
  if (failed > 0) return 'failed';
  return inconclusive > 0 ? 'inconclusive' : 'passed';
}

// Ends a run. Scenarios without a result get an inconclusive one first, so every
// report is complete. Can be repeated safely if it is interrupted.
export async function closeRun(run, { missingReason, failureReason } = {}) {
  const saved = new Set(await TestCaseResult.distinct('position', { run: run._id }));
  for (const [position, { caseResultId }] of run.scenarios.entries()) {
    if (saved.has(position)) continue;
    await saveCaseResult(run, position, {
      status: 'inconclusive',
      reason: missingReason,
      attemptCount: await DeliveryAttempt.countDocuments({ caseResult: caseResultId }),
      completedAt: new Date(),
    });
  }

  const summary = summarise(await TestCaseResult.find({ run: run._id }).select('status'));
  return TestRun.updateOne(claimedBy(run), {
    $set: {
      status: overallStatus(summary),
      summary,
      completedAt: new Date(),
      ...(failureReason && { failureReason }),
    },
    $unset: END_OF_RUN,
  });
}

// A lease is longer than any run can take. If it has expired, the server stopped
// or crashed in the middle. Nothing is sent again: that would deliver events the
// user did not ask for.
export async function recoverLostRuns() {
  const lost = await TestRun.find({
    status: 'running',
    leaseExpiresAt: { $lt: new Date() },
  }).select('+claimToken');
  for (const run of lost) {
    const failureReason = 'worker_lost';
    try {
      await closeRun(run, { missingReason: failureReason, failureReason });
    } catch (error) {
      // Anything else, such as a lost connection, is tried again later.
      if (!(error instanceof mongoose.Error.ValidationError)) throw error;
      // This run is damaged and can never get a complete report. Left open, it
      // would keep all other runs from starting.
      console.error(`Run ${run.id} is closed without a complete report: ${describeError(error)}`);
      await TestRun.updateOne(claimedBy(run), {
        $set: { status: 'inconclusive', failureReason, completedAt: new Date() },
        $unset: END_OF_RUN,
      });
    }
  }
  return lost.length;
}
