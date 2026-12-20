import { tooManyRequests } from './httpError.js';

// Runs at most "limit" tasks at once, and at most "perUser" of them for one
// user, so nobody can take every place. The rest are refused with 429. Nothing
// waits in a queue, so a burst of requests cannot pile up in memory.
export function createSlots({ limit, perUser }) {
  const running = new Map();
  let total = 0;

  return async function runInSlot(userId, task) {
    const mine = running.get(userId) ?? 0;
    if (total >= limit || mine >= perUser) throw tooManyRequests(1);

    total += 1;
    running.set(userId, mine + 1);
    try {
      return await task();
    } finally {
      total -= 1;
      const left = running.get(userId) - 1;
      if (left > 0) running.set(userId, left);
      else running.delete(userId);
    }
  };
}
