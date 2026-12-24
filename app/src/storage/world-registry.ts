/** Device-local identities and names, deliberately outside versioned world data. */
import { ResultAsync } from "neverthrow";
import { failure } from "./internal";
import { WORLD_ID_PATTERN } from "./limits";
import type { StorageFailure, StorageOperation } from "./types";

// Outside the worldcrafter-<id> namespace: no world ID can name this database.
export const WORLD_REGISTRY_DATABASE = "demiurge:world-registry";
export const DEFAULT_WORLD_ID = "default";
export const worldDatabaseName = (id: string) => `worldcrafter-${id}`;

export interface RegisteredWorld {
  readonly id: string;
  readonly name: string | null;
  readonly state: "initializing" | "active" | "removed";
  readonly source: "legacy" | "new";
  /** Import is never replayed during recovery, even after an empty file. */
  readonly creation?: "empty" | "import";
  /** Also written when the destination database is created, for recovery. */
  readonly creationToken?: string;
  readonly removedFrom?: "active" | "initializing";
  readonly sync?: WorldSync;
}

/** What this device knows of a world's copy on the server. */
export interface WorldSync {
  /** The world's ID there, so that it isn't offered to this device again. */
  readonly world: string;
  /** Whether it is kept up to date from here. */
  readonly on: boolean;
  /** The first upload hasn't ended, so the server holds no whole copy yet. */
  readonly unfinished?: true;
}

export interface WorldRegistry {
  list(): ResultAsync<RegisteredWorld[], StorageFailure>;
  lastSelected(): ResultAsync<string | null, StorageFailure>;
  /** Idempotent intent; never revives a removed default. No world data is touched. */
  defaultIntent(): ResultAsync<RegisteredWorld, StorageFailure>;
  /** Reserve a fresh immutable ID. Initialization is a separate, guarded step. */
  allocate(
    name: string,
    creation?: "empty" | "import",
  ): ResultAsync<RegisteredWorld, StorageFailure>;
  ready(id: string): ResultAsync<RegisteredWorld, StorageFailure>;
  rename(
    id: string,
    name: string,
  ): ResultAsync<RegisteredWorld, StorageFailure>;
  remove(id: string): ResultAsync<RegisteredWorld, StorageFailure>;
  restore(id: string): ResultAsync<RegisteredWorld, StorageFailure>;
  select(id: string): ResultAsync<void, StorageFailure>;
  setSync(
    id: string,
    sync: WorldSync,
  ): ResultAsync<RegisteredWorld, StorageFailure>;
  close(): void;
}

export function openWorldRegistry(
  options: { readonly factory?: IDBFactory } = {},
): ResultAsync<WorldRegistry, StorageFailure> {
  return ResultAsync.fromPromise(
    new Promise<IDBDatabase>((resolve, reject) => {
      const request = (options.factory ?? globalThis.indexedDB).open(
        WORLD_REGISTRY_DATABASE,
        1,
      );
      let blocked = false;
      request.onupgradeneeded = () => {
        request.result.createObjectStore("worlds", { keyPath: "id" });
        request.result.createObjectStore("preferences");
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        blocked = true;
        reject(
          new Error(
            "World registry upgrade blocked. Close other Demiurge tabs.",
          ),
        );
      };
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) {
          db.close();
          return;
        }
        db.onversionchange = () => db.close();
        resolve(db);
      };
    }),
    (cause) =>
      failure({ operation: "open", id: WORLD_REGISTRY_DATABASE }, cause),
  ).map(createRegistry);
}

function createRegistry(db: IDBDatabase): WorldRegistry {
  function run<T>(
    operation: StorageOperation,
    writing: boolean,
    issue: (tx: IDBTransaction, abort: (reason: string) => void) => () => T,
  ): ResultAsync<T, StorageFailure> {
    return ResultAsync.fromPromise(
      new Promise<T>((resolve, reject) => {
        const tx = writing
          ? db.transaction(["worlds", "preferences"], "readwrite", {
              durability: "strict",
            })
          : db.transaction(["worlds", "preferences"], "readonly");
        let cause: unknown;
        tx.onabort = () => reject(cause ?? tx.error);
        const read = issue(tx, (reason) => {
          cause = new Error(reason);
          tx.abort();
        });
        tx.oncomplete = () => resolve(read());
      }),
      (cause) => failure({ operation, id: WORLD_REGISTRY_DATABASE }, cause),
    );
  }
  function change(
    id: string,
    update: (row: RegisteredWorld | undefined) => RegisteredWorld | string,
  ) {
    return run("save", true, (tx, abort) => {
      let result: RegisteredWorld;
      const store = tx.objectStore("worlds");
      const request = store.get(id);
      request.onsuccess = () => {
        const next = update(request.result as RegisteredWorld | undefined);
        if (typeof next === "string") {
          abort(next);
          return;
        }
        result = next;
        store.put(next);
      };
      return () => result;
    });
  }
  return {
    list: () =>
      run("list", false, (tx) => {
        const request = tx.objectStore("worlds").getAll();
        return () => request.result as RegisteredWorld[];
      }),
    lastSelected: () =>
      run("load", false, (tx) => {
        const request = tx.objectStore("preferences").get("lastSelected");
        return () => (request.result as string | undefined) ?? null;
      }),
    defaultIntent: () =>
      change(
        DEFAULT_WORLD_ID,
        (row) =>
          row ?? {
            id: DEFAULT_WORLD_ID,
            name: null,
            state: "initializing",
            source: "legacy",
          },
      ),
    allocate: (name, creation = "empty") => {
      const id = crypto.randomUUID();
      return change(id, (row) => {
        if (!WORLD_ID_PATTERN.test(id) || row)
          return "World ID allocation collided.";
        if (!name.trim()) return "Give the world a name.";
        return {
          id,
          name: name.trim(),
          state: "initializing",
          source: "new",
          creation,
          creationToken: crypto.getRandomValues(new Uint32Array(4)).join("-"),
        };
      });
    },
    ready: (id) =>
      change(id, (row) =>
        !row || row.state === "removed"
          ? "World is missing or removed."
          : { ...row, state: "active" },
      ),
    rename: (id, name) =>
      change(id, (row) =>
        !row || row.state !== "active"
          ? "World is not active."
          : !name.trim()
            ? "Give the world a name."
            : { ...row, name: name.trim() },
      ),
    remove: (id) =>
      change(id, (row) =>
        !row || row.state === "removed"
          ? "World is already missing or removed."
          : { ...row, removedFrom: row.state, state: "removed" },
      ),
    restore: (id) =>
      change(id, (row) => {
        if (!row || row.state !== "removed") return "World is not removed.";
        const { removedFrom, ...kept } = row;
        return { ...kept, state: removedFrom ?? "active" };
      }),
    setSync: (id, sync) =>
      change(id, (row) => (row ? { ...row, sync } : "World is missing.")),
    select: (id) =>
      run("save", true, (tx, abort) => {
        const request = tx.objectStore("worlds").get(id);
        request.onsuccess = () => {
          const row = request.result as RegisteredWorld | undefined;
          if (row?.state !== "active") {
            abort("World is not active.");
            return;
          }
          tx.objectStore("preferences").put(id, "lastSelected");
        };
        return () => undefined;
      }),
    close: () => db.close(),
  };
}
