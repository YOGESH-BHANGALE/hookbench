import { Project } from '../models/index.js';
import { HttpError } from '../utils/httpError.js';

// All ownership rules live in this file. Only Project stores an owner; other
// records will be reached through their project when their routes are added.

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
