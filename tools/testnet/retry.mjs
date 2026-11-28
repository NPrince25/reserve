// Network reads can fail for a moment ("fetch failed"). A read that fails once must
// not throw away a case whose transaction has already been sent, so reads are
// retried a few times before anything gives up.

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Calls `fn` until it returns, trying at most `attempts` times with `delayMs` between
 * tries. Throws the last error if every try fails.
 */
export async function withRetries(fn, { attempts = 4, delayMs = 1500, sleep = defaultSleep } = {}) {
  if (!Number.isInteger(attempts) || attempts < 1) throw new Error("attempts must be at least 1");
  let last;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn(i);
    } catch (error) {
      last = error;
      if (i < attempts - 1) await sleep(delayMs);
    }
  }
  throw last;
}
