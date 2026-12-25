/** World lifecycle operations never delete data or copy world-scoped settings. */
import { err, ok, type Result } from "neverthrow";
import type { Account } from "~/account/account";
import { createAgentDefaultsStore } from "~/agent/defaults";
import { createProviderStore } from "~/generate/providers";
import { createSharedSettings } from "~/generate/shared-settings";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import type { StorageAdapter, StorageError } from "~/storage/types";
import {
  readWorldFile,
  type WorldFileContents,
  type WorldImportError,
} from "~/storage/world-file";
import {
  type RegisteredWorld,
  type WorldRegistry,
  type WorldSync,
  worldDatabaseName,
} from "~/storage/world-registry";
import { downloadWorld, listWorlds, putDownloaded } from "~/sync/client";
import { thisDevice } from "~/sync/device";
import type { ListedWorld } from "~/sync/protocol";
import type { SyncTransport } from "~/sync/transport";
import { createStore, type Store } from "~/workspace/store";
import type { KeyValueStore } from "~/workspace/tabs";
import {
  acquireWriterLease,
  type LockRequester,
  type WriterLease,
  type WriterRole,
} from "~/workspace/writer-lock";
import { describeStorageError } from "./environment";
import { clearOldHistory } from "./old-history";
import { linkOf, switchOff, switchOn } from "./sync-switch";
import { describeSyncError, SYNC_WORDS } from "./sync-words";
import { describeImportError } from "./world-file";
import type { WorldUnavailable } from "./world-startup";

export type WorldManagementError =
  | StorageError
  | WorldImportError
  | WorldUnavailable;
export type WorldResult<T> = Promise<Result<T, WorldManagementError>>;
export interface WorldManagement {
  readonly registry: WorldRegistry;
  create(name: string): WorldResult<RegisteredWorld>;
  import(name: string, text: string): WorldResult<RegisteredWorld>;
  recover(id: string): WorldResult<RegisteredWorld>;
  rename(id: string, name: string): WorldResult<RegisteredWorld>;
  remove(id: string): WorldResult<RegisteredWorld>;
  restore(id: string): WorldResult<RegisteredWorld>;
  select(id: string): WorldResult<RegisteredWorld>;
  /** The worlds kept on the server, where the site has one. */
  readonly server?: ServerWorlds;
}
export interface ServerWorlds {
  /** Those that aren't on this device, removed ones included. */
  list(): Promise<ServerList>;
  /** Makes a new world here from one there. */
  open(world: ListedWorld): WorldResult<RegisteredWorld>;
  /** Sends a world that isn't open to the server, and keeps it in sync
   * whenever it is open from then on. */
  turnOn(id: string): WorldResult<void>;
  /** For a world that isn't open. Its copy on the server stays. */
  turnOff(id: string): WorldResult<void>;
  /** The worlds being turned on or off, and those that couldn't be, by ID.
   * Kept here because an upload outlasts the page that asked for it. */
  readonly turning: Store<ReadonlyMap<string, Turning>>;
}
export type Turning =
  | { readonly kind: "busy" }
  | { readonly kind: "problem"; readonly message: string };
export type ServerList =
  /** Nobody is signed in to a sync API here, as far as this site has said. */
  | { readonly kind: "unavailable" }
  | { readonly kind: "problem"; readonly message: string }
  | { readonly kind: "worlds"; readonly worlds: readonly ListedWorld[] };
const refused = (message: string) =>
  err<never, WorldUnavailable>({ kind: "world_unavailable", message });

export const describeWorldError = (error: WorldManagementError): string =>
  error.kind === "world_unavailable"
    ? error.message
    : error.kind === "invalid_world_file" ||
        error.kind === "unsupported_world_version" ||
        error.kind === "store_not_empty"
      ? describeImportError(error)
      : describeStorageError(error);

const lockUnavailable =
  "This browser could not lock the world. Use a browser with Web Locks to manage worlds.";

export function createWorldManagement(options: {
  registry: WorldRegistry;
  current?: { id: string; role: WriterRole };
  locks?: LockRequester;
  open?: typeof openIndexedDbStorage;
  /** Where each world's model settings are, which go up with it. */
  keyValue?: KeyValueStore;
  server?: { readonly transport: SyncTransport; readonly account: Account };
}): WorldManagement {
  const { registry, current } = options;
  const open = options.open ?? openIndexedDbStorage;
  const rowOf = async (id: string) => {
    const rows = await registry.list();
    if (rows.isErr()) return err(rows.error);
    const row = rows.value.find((r) => r.id === id);
    return row ? ok(row) : refused("This world is missing.");
  };
  const withLease = async <T>(
    id: string,
    work: (role: WriterRole) => WorldResult<T>,
  ): WorldResult<T> => {
    let lease: WriterLease;
    if (current?.id === id) {
      lease = { role: current.role, async release() {} };
    } else {
      lease = await acquireWriterLease(options.locks, id);
    }
    try {
      if (lease.problem) return refused(lease.problem);
      return await work(lease.role);
    } finally {
      await lease.release();
    }
  };
  const locked = <T>(id: string, work: () => WorldResult<T>): WorldResult<T> =>
    withLease<T>(id, async (role) => {
      if (role === "writer") return work();
      return refused(
        role === "reader"
          ? "This world is open in another tab. Close that tab before changing it."
          : lockUnavailable,
      );
    });
  const initialize = async (
    row: RegisteredWorld,
    recovery: boolean,
    /** Puts what the world starts with in its new storage. */
    fill?: (storage: StorageAdapter) => WorldResult<void>,
  ): WorldResult<RegisteredWorld> =>
    locked(row.id, async () => {
      const found = await rowOf(row.id);
      if (found.isErr()) return found;
      const latest = found.value;
      if (latest.state !== "initializing")
        return refused("This world is no longer awaiting recovery.");
      if (latest.source === "new" && !latest.creationToken)
        return refused("Cannot verify which world created this storage.");
      // Only an explicitly empty creation can resume by creating missing storage.
      // An interrupted import opens whatever committed; it never repeats the file.
      const opened = await open({
        name: worldDatabaseName(row.id),
        ...(latest.creationToken
          ? { initialization: { token: latest.creationToken, recovery } }
          : {}),
        create:
          fill !== undefined ||
          latest.creation === "empty" ||
          latest.source === "legacy",
        device: thisDevice,
      });
      if (opened.isErr()) return err(opened.error);
      try {
        const filled = await fill?.(opened.value);
        if (filled?.isErr()) return err(filled.error);
        return await registry.ready(row.id);
      } finally {
        opened.value.close();
      }
    });
  const allocate = async (
    name: string,
    text?: string,
  ): WorldResult<RegisteredWorld> => {
    // Invalid input leaves no allocation, database or lock behind.
    let file: WorldFileContents | undefined;
    if (text !== undefined) {
      const parsed = readWorldFile(text);
      if (parsed.isErr()) return err(parsed.error);
      file = parsed.value;
    }
    if (!options.locks) return refused(lockUnavailable);
    const reserved = await registry.allocate(
      name,
      text === undefined ? "empty" : "import",
    );
    return reserved.isErr()
      ? err(reserved.error)
      : initialize(
          reserved.value,
          false,
          file &&
            (async (storage) =>
              storage.restore(
                file.records,
                file.history ? { history: file.history } : undefined,
                { who: "writer", label: "importWorld" },
              )),
        );
  };
  const { server } = options;
  const turning = createStore<ReadonlyMap<string, Turning>>(new Map());
  const turn = (id: string, now: Turning | null) => {
    const next = new Map(turning.get());
    if (now) next.set(id, now);
    else next.delete(id);
    turning.set(next);
  };
  /** Runs `work` on a world nothing else has open, as its only writer. */
  const switching = async (
    id: string,
    work: (
      storage: StorageAdapter,
      row: RegisteredWorld,
      link: (sync: WorldSync) => Promise<string | null>,
    ) => WorldResult<void>,
  ): WorldResult<void> => {
    // Its own page has its storage open, and syncs it (`sync.ts`).
    if (id === current?.id) throw new Error("the open world syncs by itself");
    if (turning.get().get(id)?.kind === "busy")
      return refused("Another change is still running.");
    turn(id, { kind: "busy" });
    const done = await withLease<void>(id, async (role) => {
      if (role !== "writer")
        return refused(
          role === "reader" ? SYNC_WORDS.openElsewhere : lockUnavailable,
        );
      const found = await rowOf(id);
      if (found.isErr()) return err(found.error);
      if (found.value.state !== "active")
        return refused("This world is removed or awaiting recovery.");
      const opened = await open({
        name: worldDatabaseName(id),
        create: false,
        device: thisDevice,
      });
      if (opened.isErr()) return err(opened.error);
      try {
        return await work(opened.value, found.value, async (sync) => {
          const linked = await registry.setSync(id, sync);
          return linked.isErr() ? describeStorageError(linked.error) : null;
        });
      } finally {
        opened.value.close();
      }
    });
    turn(
      id,
      done.isErr()
        ? { kind: "problem", message: describeWorldError(done.error) }
        : null,
    );
    return done;
  };
  const serverWorlds = server && {
    async list(): Promise<ServerList> {
      const { transport, account } = server;
      await account.check();
      const rows = await registry.list();
      if (rows.isErr())
        return { kind: "problem", message: describeStorageError(rows.error) };
      const { kind } = account.state.get();
      // Only this comes from the API itself. Cloudflare Access can stand in
      // front of a site without one, and sends everybody to sign in.
      if (kind !== "signed_in")
        // A device that has synced knows there is a server, even offline.
        return kind !== "signed_out" &&
          rows.value.some(({ sync }) => sync?.world)
          ? { kind: "problem", message: SYNC_WORDS.unreachable }
          : { kind: "unavailable" };
      const listed = await listWorlds(transport);
      if (listed.isErr())
        return { kind: "problem", message: describeSyncError(listed.error) };
      const here = new Set(rows.value.map(({ sync }) => sync?.world));
      return {
        kind: "worlds",
        worlds: listed.value.filter(({ world }) => !here.has(world)),
      };
    },
    turning,
    turnOn: (id: string) =>
      switching(id, async (storage, row, link) => {
        // As opening it would: what an old build kept of replaced text is
        // not to be sent.
        await (await clearOldHistory(storage, "writer")).rest;
        const outcome = await switchOn({
          storage,
          transport: server.transport,
          name: row.name ?? "",
          link,
          starting: async () => {
            const { keyValue } = options;
            if (keyValue)
              await createSharedSettings(
                storage,
                createProviderStore(keyValue, id),
                createAgentDefaultsStore(keyValue, id),
                keyValue,
                id,
              ).put(true);
          },
        });
        switch (outcome.kind) {
          case "stopped":
            return ok(undefined);
          case "not_begun":
            return refused(outcome.problem);
          case "refused":
            return refused(describeSyncError(outcome.error));
          case "begun": {
            const { error, unlinked, state } = outcome;
            if (error === null)
              return unlinked === null ? ok(undefined) : refused(unlinked);
            // Said to have failed, it mustn't go on by itself when the world
            // is next opened. Turning it on again goes on from here.
            const left = await link(linkOf(state, false));
            return refused(left ?? describeSyncError(error));
          }
        }
      }),
    turnOff: (id: string) =>
      switching(id, async (storage, _row, link) => {
        const problem = await switchOff(storage, link);
        return problem === null ? ok(undefined) : refused(problem);
      }),
    async open({ world, name }: ListedWorld): WorldResult<RegisteredWorld> {
      if (!options.locks) return refused(lockUnavailable);
      const rows = await registry.list();
      if (rows.isErr()) return err(rows.error);
      if (rows.value.some(({ sync }) => sync?.world === world))
        return refused(SYNC_WORDS.alreadyHere);
      // All of it before anything is made here, so that a download that fails
      // leaves no half-made world behind.
      const downloaded = await downloadWorld(
        server.transport,
        world,
        thisDevice(),
      );
      if (downloaded.isErr())
        return refused(describeSyncError(downloaded.error));
      const reserved = await registry.allocate(name, "import");
      if (reserved.isErr()) return err(reserved.error);
      const { id } = reserved.value;
      return initialize(reserved.value, false, async (storage) => {
        const put = await putDownloaded(storage, downloaded.value);
        if (put.isErr()) return refused(describeSyncError(put.error));
        const linked = await registry.setSync(id, { world, on: true });
        return linked.isErr() ? err(linked.error) : ok(undefined);
      });
    },
  };
  return {
    registry,
    ...(serverWorlds ? { server: serverWorlds } : {}),
    create: (name) => allocate(name),
    import: (name, text) => allocate(name, text),
    async recover(id) {
      const found = await rowOf(id);
      if (found.isErr()) return found;
      const row = found.value;
      return initialize(row, true);
    },
    rename: (id, name) =>
      locked(id, () => Promise.resolve(registry.rename(id, name))),
    remove: (id) => locked(id, () => Promise.resolve(registry.remove(id))),
    restore: (id) =>
      locked(id, async () => {
        const found = await rowOf(id);
        if (found.isErr()) return found;
        const row = found.value;
        if (row.state !== "removed")
          return refused("This world is not removed.");
        if (row.removedFrom !== "initializing") {
          const opened = await open({
            name: worldDatabaseName(id),
            create: false,
          });
          if (opened.isErr()) return err(opened.error);
          opened.value.close();
        }
        return await registry.restore(id);
      }),
    // Even a probe for missing storage can send versionchange to an older
    // writer. Hold the destination lease until the probe has closed.
    select: (id) =>
      withLease(id, async (role) => {
        const found = await rowOf(id);
        if (found.isErr()) return found;
        const row = found.value;
        if (row.state !== "active")
          return refused("This world is removed or awaiting recovery.");
        const opened = await open({
          name: worldDatabaseName(id),
          create: false,
          allowUpgrade: role === "writer",
        });
        if (opened.isErr()) return err(opened.error);
        opened.value.close();
        const selected = await registry.select(id);
        return selected.isErr() ? err(selected.error) : ok(row);
      }),
  };
}

/** A switch must not carry another world's document, checkout or import route. */
export function worldUrl(href: string, id?: string): string {
  const url = new URL(href);
  url.search = "";
  url.hash = "";
  if (id) url.searchParams.set("world", id);
  else url.searchParams.set("worlds", "");
  return url.href;
}
