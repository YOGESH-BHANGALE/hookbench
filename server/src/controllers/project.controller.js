import * as projectService from '../services/project.service.js';
import { presentProject } from '../utils/present.js';

export async function list(req, res) {
  const projects = await projectService.listProjects(req.user.id);
  res.json({ projects: projects.map(presentProject) });
}

export async function create(req, res) {
  const project = await projectService.createProject(req.user.id, req.validated.body);
  res.status(201).json({ project: presentProject(project) });
}

export async function get(req, res) {
  const project = await projectService.getProject(req.user.id, req.validated.params.projectId);
  res.json({ project: presentProject(project) });
}

export async function update(req, res) {
  const { params, body } = req.validated;
  const project = await projectService.updateProject(req.user.id, params.projectId, body);
  res.json({ project: presentProject(project) });
}

export async function remove(req, res) {
  await projectService.deleteProject(req.user.id, req.validated.params.projectId);
  res.status(204).end();
}
