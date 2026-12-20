import { Project, TestRun, WebhookEndpoint } from '../models/index.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const RECENT_FAILURES = 5;
const FINISHED = ['passed', 'failed', 'inconclusive'];

// Inconclusive cases say nothing about the receiver, so they do not count. With
// nothing to judge the rate is null ("no data"), never 0% or 100%.
function passRate({ passed, failed }) {
  return passed + failed === 0 ? null : passed / (passed + failed);
}

// Whole days in UTC, including today: "7d" is today and the six days before.
function listDays(dayCount) {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return Array.from({ length: dayCount }, (_, n) =>
    new Date(today - (dayCount - 1 - n) * DAY_MS).toISOString().slice(0, 10),
  );
}

const sumCases = {
  passed: { $sum: '$summary.passed' },
  failed: { $sum: '$summary.failed' },
  inconclusive: { $sum: '$summary.inconclusive' },
};

// MongoDB does all the counting, in one query. "scope" must already be limited
// to projects of the user.
async function summariseRuns(scope, dayCount) {
  const days = listDays(dayCount);
  const [result] = await TestRun.aggregate([
    { $match: { ...scope, createdAt: { $gte: new Date(days[0]) } } },
    { $project: { scenarios: 0, execution: 0 } },
    {
      $facet: {
        byStatus: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
        byDay: [
          { $match: { status: { $in: FINISHED } } },
          {
            $group: {
              _id: { $dateToString: { date: '$createdAt', format: '%Y-%m-%d' } },
              runs: { $sum: 1 },
              ...sumCases,
            },
          },
        ],
        latency: [
          { $match: { status: { $in: FINISHED } } },
          {
            $lookup: {
              from: 'deliveryattempts',
              localField: '_id',
              foreignField: 'run',
              pipeline: [
                { $match: { outcome: 'response' } },
                { $project: { _id: 0, latencyMs: 1 } },
              ],
              as: 'attempts',
            },
          },
          { $unwind: '$attempts' },
          {
            $group: {
              _id: null,
              responses: { $sum: 1 },
              averageMs: { $avg: '$attempts.latencyMs' },
              slowestMs: { $max: '$attempts.latencyMs' },
            },
          },
        ],
        recentFailures: [
          { $match: { status: 'failed' } },
          { $sort: { createdAt: -1, _id: -1 } },
          // Each failed run has at least one failed case, so these are enough.
          { $limit: RECENT_FAILURES },
          {
            $lookup: {
              from: 'testcaseresults',
              localField: '_id',
              foreignField: 'run',
              pipeline: [{ $match: { status: 'failed' } }, { $sort: { position: 1 } }],
              as: 'case',
            },
          },
          { $unwind: '$case' },
          { $limit: RECENT_FAILURES },
        ],
      },
    },
  ]);

  const statusCounts = Object.fromEntries(result.byStatus.map(({ _id, count }) => [_id, count]));
  const perDay = new Map(result.byDay.map(({ _id, ...counts }) => [_id, counts]));
  const noRuns = { runs: 0, passed: 0, failed: 0, inconclusive: 0 };
  const byDay = days.map((date) => {
    const counts = perDay.get(date) ?? noRuns;
    return { date, ...counts, passRate: passRate(counts) };
  });
  const total = (field) => byDay.reduce((sum, day) => sum + day[field], 0);
  const cases = {
    passed: total('passed'),
    failed: total('failed'),
    inconclusive: total('inconclusive'),
  };
  const [latency] = result.latency;

  return {
    runs: {
      total: result.byStatus.reduce((sum, { count }) => sum + count, 0),
      ...Object.fromEntries(
        ['queued', 'running', ...FINISHED, 'cancelled'].map((s) => [s, statusCounts[s] ?? 0]),
      ),
    },
    cases,
    passRate: passRate(cases),
    latency: latency
      ? {
          responses: latency.responses,
          averageMs: Math.round(latency.averageMs),
          slowestMs: latency.slowestMs,
        }
      : null,
    byDay,
    recentFailures: result.recentFailures.map((run) => ({
      runId: String(run._id),
      projectId: String(run.project),
      caseId: String(run.case._id),
      scenarioName: run.case.scenarioName,
      scenarioType: run.case.scenarioType,
      reason: run.case.reason,
      suiteName: run.suiteName,
      endpointName: run.endpointSnapshot.name,
      createdAt: run.createdAt,
    })),
  };
}

export async function getOverview(userId, dayCount) {
  const projects = { $in: await Project.distinct('_id', { owner: userId }) };
  const [endpointCount, summary] = await Promise.all([
    WebhookEndpoint.countDocuments({ project: projects }),
    summariseRuns({ project: projects }, dayCount),
  ]);
  return { projectCount: projects.$in.length, endpointCount, ...summary };
}

export function getEndpointAnalytics(endpoint, dayCount) {
  return summariseRuns({ endpoint: endpoint._id }, dayCount);
}
