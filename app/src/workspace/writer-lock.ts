/**
 * Single-writer guard. Storage is last-write-wins, so two tabs editing one
 * world would silently overwrite each other. The first tab takes a Web Lock
 * for the world and holds it until it closes; any other tab opens read-only.
 *
 * - `writer`: this tab holds the lock and may save.
 * - `reader`: another tab holds it; this tab must not save.
 * - `unguarded`: the browser has no Web Locks, so nothing stops a second
 *   writer. The tab may save, and the UI says it is unguarded.
 */
export type WriterRole = "writer" | "reader" | "unguarded";

/** The part of `navigator.locks` used here. */
export interface LockRequester {
  request(
    name: string,
    options: { ifAvailable: true },
    callback: (lock: unknown) => Promise<void> | void,
  ): Promise<unknown>;
}

export function acquireWriterLock(
  locks: LockRequester | undefined,
  worldId: string,
): Promise<WriterRole> {
  return acquireWriterLease(locks, worldId).then((lease) => lease.role);
}

/** Temporary lifecycle operations release their lock on success and failure. */
export interface WriterLease {
  readonly role: WriterRole;
  release(): Promise<void>;
}

export function acquireWriterLease(
  locks: LockRequester | undefined,
  worldId: string,
): Promise<WriterLease> {
  const unlocked = (role: WriterRole): WriterLease => ({
    role,
    async release() {},
  });
  if (!locks) return Promise.resolve(unlocked("unguarded"));
  return new Promise((resolve) => {
    const request = locks.request(
      // Keeps the old product name, so it still excludes tabs on an older build.
      `worldcrafter:${worldId}:writer`,
      { ifAvailable: true },
      (lock) => {
        if (lock === null) {
          resolve(unlocked("reader"));
          return;
        }
        return new Promise<void>((release) => {
          resolve({
            role: "writer",
            async release() {
              release();
              await settled;
            },
          });
        });
      },
    );
    const settled = request.catch(() => resolve(unlocked("unguarded")));
  });
}
