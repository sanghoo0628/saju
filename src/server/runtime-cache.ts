/** Shares initialization, not authentication; rejected initialization can be retried. */
export function createRuntimeCache<T>(initialize: () => Promise<T>) {
  let pending: Promise<T> | undefined;
  return () => {
    if (!pending) {
      const attempt = Promise.resolve().then(initialize);
      pending = attempt;
      void attempt.catch(() => { if (pending === attempt) pending = undefined; });
    }
    return pending;
  };
}
