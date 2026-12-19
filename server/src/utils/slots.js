import { tooManyRequests } from './httpError.js';

// Runs at most "limit" tasks at once and refuses the rest with 429. Nothing
// waits in a queue, so a burst of requests cannot pile up in memory.
export function createSlots(limit) {
  let used = 0;

  return async function runInSlot(task) {
    if (used >= limit) throw tooManyRequests(1);
    used += 1;
    try {
      return await task();
    } finally {
      used -= 1;
    }
  };
}
