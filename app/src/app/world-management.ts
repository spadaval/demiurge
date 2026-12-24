/** World lifecycle operations never delete data or copy world-scoped settings. */
import { err, ok, type Result } from "neverthrow";
import type { Account } from "~/account/account";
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
  worldDatabaseName,
} from "~/storage/world-registry";
import { downloadWorld, listWorlds, putDownloaded } from "~/sync/client";
import { thisDevice } from "~/sync/device";
import type { ListedWorld } from "~/sync/protocol";
import type { SyncTransport } from "~/sync/transport";
import {
  acquireWriterLease,
  type LockRequester,
  type WriterLease,
  type WriterRole,
} from "~/workspace/writer-lock";
import { describeStorageError } from "./environment";
import { describeSyncError, SYNC_WORDS } from "./sync-words";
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
  signIn(): Promise<void>;
}
export type ServerList =
  /** This site has none, or can't be reached to say. */
  | { readonly kind: "unavailable" }
  | { readonly kind: "signed_out" }
  | { readonly kind: "problem"; readonly message: string }
  | { readonly kind: "worlds"; readonly worlds: readonly ListedWorld[] };
const refused = (message: string) =>
  err<never, WorldUnavailable>({ kind: "world_unavailable", message });

const lockUnavailable =
  "This browser could not lock the world. Use a browser with Web Locks to manage worlds.";

export function createWorldManagement(options: {
  registry: WorldRegistry;
  current?: { id: string; role: WriterRole };
  locks?: LockRequester;
  open?: typeof openIndexedDbStorage;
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
  const serverWorlds = server && {
    async list(): Promise<ServerList> {
      const { transport, account } = server;
      await account.check();
      const state = account.state.get();
      if (state.kind === "signed_out") return { kind: "signed_out" };
      if (state.kind === "offline")
        return { kind: "problem", message: SYNC_WORDS.unreachable };
      if (state.kind === "problem")
        return { kind: "problem", message: state.message };
      if (state.kind !== "signed_in") return { kind: "unavailable" };
      const listed = await listWorlds(transport);
      if (listed.isErr())
        return listed.error.kind === "signed_out"
          ? { kind: "signed_out" }
          : { kind: "problem", message: describeSyncError(listed.error) };
      const rows = await registry.list();
      if (rows.isErr())
        return { kind: "problem", message: describeStorageError(rows.error) };
      const here = new Set(rows.value.map(({ sync }) => sync?.world));
      return {
        kind: "worlds",
        worlds: listed.value.filter(({ world }) => !here.has(world)),
      };
    },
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
    signIn: () => server.account.signIn(),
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
