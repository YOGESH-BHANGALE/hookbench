import {
  DeliveryAttempt,
  Project,
  TestCaseResult,
  TestRun,
  TestSuite,
  WebhookEndpoint,
} from '../models/index.js';
import { createWithinLimit } from '../utils/createWithinLimit.js';
import { HttpError } from '../utils/httpError.js';
import { ownedProject, requireOwnedProject } from './access.service.js';

const MAX_PROJECTS_PER_USER = 50;

export function listProjects(userId) {
  return Project.find({ owner: userId }).sort({ createdAt: -1 });
}

export function createProject(userId, { name, description }) {
  return createWithinLimit(
    Project,
    { owner: userId, name, description },
    {
      filter: { owner: userId },
      max: MAX_PROJECTS_PER_USER,
      message: `You can have at most ${MAX_PROJECTS_PER_USER} projects`,
    },
  );
}

export function getProject(userId, projectId) {
  return requireOwnedProject(userId, projectId);
}

export async function updateProject(userId, projectId, changes) {
  const project = await Project.findOneAndUpdate(
    { ...ownedProject(userId, projectId), deletingAt: null },
    { $set: changes },
    { returnDocument: 'after', runValidators: true },
  );
  if (project) return project;

  // Nothing matched: either it is not this user's project, or it is being deleted.
  await requireOwnedProject(userId, projectId);
  throw new HttpError(409, 'Project is being deleted');
}

export async function deleteProject(userId, projectId) {
  // 1. Mark it first. The run worker checks this mark before sending, so a run
  //    claimed from now on is cancelled instead of sent.
  const project = await Project.findOneAndUpdate(ownedProject(userId, projectId), {
    $set: { deletingAt: new Date() },
  });
  if (!project) throw new HttpError(404, 'Project not found');

  // 2. A run claimed before the mark is still sending, so refuse.
  if (await TestRun.exists({ project: projectId, status: 'running' })) {
    await Project.updateOne({ _id: projectId }, { $set: { deletingAt: null } });
    throw new HttpError(409, 'Project has a running test. Try again when it has finished');
  }

  // 3. Children first and the project last, so an interrupted delete can be
  //    repeated. Transactions are not available on a standalone MongoDB.
  const run = { $in: await TestRun.distinct('_id', { project: projectId }) };
  await DeliveryAttempt.deleteMany({ run });
  await TestCaseResult.deleteMany({ run });
  await TestRun.deleteMany({ project: projectId });
  await TestSuite.deleteMany({ project: projectId });
  await WebhookEndpoint.deleteMany({ project: projectId });
  await Project.deleteOne(ownedProject(userId, projectId));
}
