import * as suiteService from '../services/suite.service.js';
import { presentSuite, presentSuiteSummary } from '../utils/present.js';

export async function list(req, res) {
  const suites = await suiteService.listSuites(req.user.id, req.validated.params.projectId);
  res.json({ suites: suites.map(presentSuiteSummary) });
}

export async function create(req, res) {
  const { params, body } = req.validated;
  const suite = await suiteService.createSuite(req.user.id, params.projectId, body);
  res.status(201).json({ suite: presentSuite(suite) });
}

export async function get(req, res) {
  const suite = await suiteService.getSuite(req.user.id, req.validated.params.suiteId);
  res.json({ suite: presentSuite(suite) });
}

export async function update(req, res) {
  const { params, body } = req.validated;
  const suite = await suiteService.updateSuite(req.user.id, params.suiteId, body);
  res.json({ suite: presentSuite(suite) });
}

export async function remove(req, res) {
  await suiteService.deleteSuite(req.user.id, req.validated.params.suiteId);
  res.status(204).end();
}
