import {
  Project,
  TestCaseResult,
  TestRun,
  TestSuite,
  WebhookEndpoint,
} from '../models/index.js';
import { HttpError } from '../utils/httpError.js';

// All ownership rules live in this file. Only Project stores an owner; other
// records are reached through their project.

// The filter is part of the query, so reads, updates and deletes are all scoped.
export function ownedProject(userId, projectId) {
  return { _id: projectId, owner: userId };
}

// 404 for another user's project too, so its existence is not revealed.
export async function requireOwnedProject(userId, projectId) {
  const project = await Project.findOne(ownedProject(userId, projectId));
  if (!project) throw new HttpError(404, 'Project not found');
  return project;
}

// For creating or changing something inside a project.
export async function requireChangeableProject(userId, projectId) {
  const project = await requireOwnedProject(userId, projectId);
  if (project.deletingAt) throw new HttpError(409, 'Project is being deleted');
  return project;
}

// A filter for records that belong to one of the user's projects.
export async function inOwnedProject(userId, recordId) {
  return { _id: recordId, project: { $in: await Project.distinct('_id', { owner: userId }) } };
}

// Loads the URL, flags and encrypted credentials in one query. Loading them
// separately could combine an old secret with a new URL.
export async function requireOwnedEndpoint(userId, endpointId) {
  const endpoint = await WebhookEndpoint.findOne(await inOwnedProject(userId, endpointId)).select(
    '+encryptedUrl +headers +encryptedSecret',
  );
  if (!endpoint) throw new HttpError(404, 'Endpoint not found');
  return endpoint;
}

export async function requireOwnedSuite(userId, suiteId) {
  const suite = await TestSuite.findOne(await inOwnedProject(userId, suiteId));
  if (!suite) throw new HttpError(404, 'Test suite not found');
  return suite;
}

export async function requireOwnedRun(userId, runId) {
  const run = await TestRun.findOne(await inOwnedProject(userId, runId));
  if (!run) throw new HttpError(404, 'Test run not found');
  return run;
}

// A case belongs to a run, and the run to a project.
export async function requireOwnedCase(userId, caseId) {
  const caseResult = await TestCaseResult.findById(caseId);
  const run = caseResult && (await TestRun.findOne(await inOwnedProject(userId, caseResult.run)));
  if (!run) throw new HttpError(404, 'Test case not found');
  return { caseResult, run };
}
