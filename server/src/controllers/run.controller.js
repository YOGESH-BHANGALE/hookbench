import * as runService from '../services/run.service.js';
import {
  presentAttempt,
  presentCase,
  presentRun,
  presentRunSummary,
} from '../utils/present.js';

// 202 Accepted: the run is stored, and the worker executes it later.
export async function create(req, res) {
  const run = await runService.createRun(req.user.id, req.runInput);
  res.status(202).json({ run: presentRun(run) });
}

export async function list(req, res) {
  const { params, query } = req.validated;
  const { runs, ...paging } = await runService.listRuns(req.user.id, params.projectId, query);
  res.json({ runs: runs.map(presentRunSummary), ...paging });
}

export async function get(req, res) {
  const run = await runService.getRun(req.user.id, req.validated.params.runId);
  res.json({ run: presentRun(run) });
}

export async function listCases(req, res) {
  const cases = await runService.listCases(req.user.id, req.validated.params.runId);
  res.json({ cases: cases.map(presentCase) });
}

export async function listAttempts(req, res) {
  const attempts = await runService.listAttempts(req.user.id, req.validated.params.caseId);
  res.json({ attempts: attempts.map(presentAttempt) });
}

export async function cancel(req, res) {
  const run = await runService.cancelRun(req.user.id, req.validated.params.runId);
  res.json({ run: presentRun(run) });
}
