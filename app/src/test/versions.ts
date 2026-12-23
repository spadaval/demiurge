/** Test helpers that take a world through its history, as Versions does. */
import type { ResultAsync } from "neverthrow";
import { freshWorld } from "~/storage/fresh-world";
import type { StorageAdapter } from "~/storage/types";
import type { VersionPlace } from "~/storage/versions";
import { exportWorld, importWorld } from "~/storage/world-file";
import { restoreWorld, type WorldMoment } from "~/undo/world";

const value = async <T, E>(result: ResultAsync<T, E>): Promise<T> =>
  (await result)._unsafeUnwrap();

export function versionsOf(storage: StorageAdapter) {
  const place = async (): Promise<VersionPlace> => {
    const { device, last, version } = await value(storage.sync.place());
    return { device, seq: last, version };
  };
  return {
    /** The moment the world is at. */
    now: async (): Promise<WorldMoment> => {
      const { version, seq } = await place();
      return { version, seq };
    },
    /** Takes the open version back to `moment`, as one change. */
    restore: (moment: WorldMoment) => value(restoreWorld(storage, moment)),
    /** Starts a version from `moment` and gives its ID. */
    start: async (name: string, from: WorldMoment): Promise<string> => {
      const id = crypto.randomUUID();
      await value(storage.versions.create({ id, name, from }));
      return id;
    },
    /** Switches to a version, as the page after a switch does. */
    open: async (id: string) => value(storage.versions.open(id, await place())),
  };
}

/** The world restored from a world file with its history. */
export async function fromBackup(
  storage: StorageAdapter,
): Promise<StorageAdapter> {
  const copy = await freshWorld();
  await value(
    importWorld(copy, await value(exportWorld(storage, { history: true }))),
  );
  return copy;
}
