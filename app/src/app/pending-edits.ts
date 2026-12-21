import type { ResultAsync } from "neverthrow";

/**
 * A direct edit can read or queue work before its first write. Keep it
 * pending for the whole operation, even if the initiating view unmounts.
 * Return the original operation so callers retain their ResultAsync API.
 */
export function createPendingEdits() {
  let count = 0;
  const settled = () => {
    count--;
  };
  return {
    pending: () => count > 0,
    /** Hold a session control until it closes, or work until it settles. */
    hold() {
      count++;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        settled();
      };
    },
    track<T, E>(operation: ResultAsync<T, E>): ResultAsync<T, E> {
      count++;
      void operation.then(settled, settled);
      return operation;
    },
  };
}
