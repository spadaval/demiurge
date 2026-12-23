/** Resolve an identity before acquiring its writer lock or opening its data. */
import { errAsync, okAsync, type ResultAsync } from "neverthrow";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { WORLD_ID_PATTERN } from "~/storage/limits";
import type { StorageAdapter, StorageError } from "~/storage/types";
import {
  DEFAULT_WORLD_ID,
  type RegisteredWorld,
  type WorldRegistry,
  worldDatabaseName,
} from "~/storage/world-registry";
import { thisDevice } from "~/sync/device";
import type { WriterRole } from "~/workspace/writer-lock";

export interface WorldUnavailable {
  readonly kind: "world_unavailable";
  readonly message: string;
}
const unavailable = (message: string) =>
  errAsync<never, WorldUnavailable>({ kind: "world_unavailable", message });

function checkAvailability(row: RegisteredWorld | undefined) {
  if (!row || row.state === "removed") {
    return unavailable(
      "This world is missing or removed. Restore it or open Demiurge without this world link.",
    );
  }
  if (row.state === "initializing" && row.source !== "legacy") {
    return unavailable(
      "This world's creation did not finish. Recover it before opening it.",
    );
  }
  return okAsync(row);
}

export function resolveWorld(
  url: URL,
  registry: WorldRegistry,
): ResultAsync<RegisteredWorld, StorageError | WorldUnavailable> {
  const ids = url.searchParams.getAll("world");
  if (
    ids.length > 1 ||
    (ids.length === 1 && !WORLD_ID_PATTERN.test(ids[0] ?? ""))
  ) {
    return unavailable(
      "This world link is invalid. Open Demiurge without the world parameter to choose your world.",
    );
  }
  return registry.list().andThen((rows) =>
    registry.lastSelected().andThen((last) => {
      // Old prose links and checkout handoffs predate world IDs. They belong to default.
      const legacyLink =
        url.hash.startsWith("#/doc/") || url.searchParams.has("checkout");
      const explicit = ids[0];
      const id =
        explicit ??
        (legacyLink
          ? DEFAULT_WORLD_ID
          : (rows.find((row) => row.id === last && row.state === "active")
              ?.id ?? DEFAULT_WORLD_ID));
      const row = rows.find((row) => row.id === id);
      // Another tab can register and remove default between list and intent.
      if (!row && id === DEFAULT_WORLD_ID)
        return registry.defaultIntent().andThen(checkAvailability);
      return checkAvailability(row);
    }),
  );
}

export const pinWorldUrl = (url: URL, id: string): string => {
  const pinned = new URL(url);
  pinned.searchParams.set("world", id);
  return pinned.href;
};

/** Only default's initial registration may adopt or create storage here. */
export function openRegisteredWorld(
  registry: WorldRegistry,
  world: RegisteredWorld,
  role: WriterRole,
  open: (options: {
    name: string;
    create: boolean;
    allowUpgrade?: boolean;
    device?: () => string;
  }) => ResultAsync<StorageAdapter, StorageError> = openIndexedDbStorage,
) {
  // Resolution precedes the lock request. Another tab can finish registration
  // meanwhile, so never use an old intent as permission to create storage.
  return registry.list().andThen((rows) => {
    const current = rows.find((row) => row.id === world.id);
    if (
      !current ||
      current.state === "removed" ||
      (current.state === "initializing" && current.source !== "legacy")
    ) {
      return errAsync({
        kind: "failure" as const,
        operation: "open" as const,
        id: world.id,
        message: "This world is missing, removed or awaiting recovery.",
        cause: null,
      });
    }
    const name = worldDatabaseName(current.id);
    const initializing =
      current.id === DEFAULT_WORLD_ID &&
      current.source === "legacy" &&
      current.state === "initializing";
    const reopen = () => open({ name, create: false, allowUpgrade: false });
    return open({
      name,
      allowUpgrade: role !== "reader",
      create: initializing && role !== "reader",
      device: thisDevice,
    }).andThen((storage) => {
      const registered = initializing
        ? registry.ready(current.id)
        : okAsync(current);
      return registered
        .andThen((ready) =>
          registry
            .select(ready.id)
            .map(() => ({ world: ready, storage, reopen })),
        )
        .mapErr((error) => {
          storage.close();
          return error;
        });
    });
  });
}
