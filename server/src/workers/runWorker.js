import { setTimeout as delay } from 'node:timers/promises';
import { isDatabaseReady } from '../config/db.js';
import { claimNextRun, recoverLostRuns } from '../services/run.service.js';
import { executeRun } from '../services/runExecutor.js';
import { describeError } from '../utils/describeError.js';

// Executes queued runs in the background, one at a time.
export function createRunWorker({
  urlPolicy,
  pollMs = 1000,
  timeLimitMs = 120_000,
  // Must be longer than the time limit plus the time needed to save the results.
  leaseMs = timeLimitMs + 30_000,
}) {
  let stopping;
  let loop;

  // Returns true if there was a run to execute.
  async function runOnce() {
    await recoverLostRuns();
    const run = await claimNextRun(leaseMs);
    if (!run) return false;
    await executeRun(run, { urlPolicy, timeLimitMs });
    return true;
  }

  // Each round starts after the previous one has ended, so rounds cannot overlap
  // as they could with setInterval. An error ends the round, not the loop.
  async function poll() {
    while (!stopping.signal.aborted) {
      let busy = false;
      try {
        if (isDatabaseReady()) busy = await runOnce();
      } catch (error) {
        console.error(`Run worker: ${describeError(error)}`);
      }
      if (!busy) await delay(pollMs, undefined, { signal: stopping.signal }).catch(() => {});
    }
  }

  return {
    runOnce,
    start() {
      stopping = new AbortController();
      loop = poll();
    },
    // Takes no new runs and waits for the current one, but not for longer than
    // the grace period. Returns false if the run was still busy. The server then
    // recovers it after its next start.
    async stop(graceMs = 15_000) {
      if (!stopping) return true;
      stopping.abort();
      return Promise.race([loop.then(() => true), delay(graceMs, false, { ref: false })]);
    },
  };
}
