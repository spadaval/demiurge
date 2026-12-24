/**
 * Keeps the open world and its copy on the server the same
 * (docs/rebuild/sync.md, "In the app"): when a sync runs, what it waits for,
 * how what arrived reaches the page, and the conflicts to settle.
 *
 * Only the tab that may write runs it, one sync at a time. Nothing here
 * reaches the server until the writer has turned sync on for this world.
 */
import { err, errAsync, ok, type Result, ResultAsync } from "neverthrow";
import type { SharedSettings } from "~/generate/shared-settings";
import type { AnnotationRecord } from "~/storage/types";
import type { WorldRegistry, WorldSync } from "~/storage/world-registry";
import { sendBodies } from "~/sync/bodies";
import { fetchLog, type Hold, type SyncError, syncWorld } from "~/sync/client";
import { listConflicts, type OpenConflict, type Text } from "~/sync/conflicts";
import type { SyncTransport } from "~/sync/transport";
import { describeStay, type Names } from "~/undo/describe";
import { reached, type Written } from "~/undo/undo";
import { createStore, type Store } from "~/workspace/store";
import type { OutsideError, Workspace } from "~/workspace/workspace";
import type { Bible } from "./bible";
import type { Environment } from "./environment";
import { describeStorageError } from "./environment";
import { linkOf, switchOff, switchOn } from "./sync-switch";
import { describeSyncError, SYNC_WORDS } from "./sync-words";
import type { AppUndo } from "./undo";

export type SyncStatus =
  | { readonly kind: "synced" }
  | { readonly kind: "syncing" }
  | { readonly kind: "offline" }
  | { readonly kind: "signed_out" }
  /** Something arrived that can't be written here yet. */
  | { readonly kind: "waiting"; readonly reason: string }
  /** Another version is open, and only Main syncs. */
  | { readonly kind: "paused" }
  | { readonly kind: "attention"; readonly message: string };

export interface SyncView {
  /**
   * - `none`: this world was never synced from here.
   * - `off`: the writer turned it off on this device.
   */
  readonly mode: "none" | "off" | "on";
  readonly status: SyncStatus;
  /**
   * Whether the server holds a whole copy that is kept up from here, or by
   * the tab that may write. Null until storage has said.
   */
  readonly onServer: boolean | null;
  /** Whether the log from before this device opened the world is on its way. */
  readonly historyArriving: boolean;
  /** The last try to send requests and sessions stopped before the end. */
  readonly requestsLate: boolean;
  /** Why turning it on or off didn't work. */
  readonly problem: string | null;
}

/** A conflict in words. */
export interface ShownConflict {
  readonly id: string;
  readonly open: OpenConflict;
  /** "The Drowned Bell", "Scene", "Paragraph". */
  readonly name: string;
  readonly kind: string;
  readonly label: string | null;
  /** What is in place, or null when the place is gone. */
  readonly now: string | null;
  readonly texts: readonly { readonly text: Text; readonly said: string }[];
}

export interface AppSync {
  /** Whether this page can sync at all: not a demo, nor a page without a server. */
  readonly possible: boolean;
  /** Why this tab can't, though another could; null when it can. */
  readonly refusal: string | null;
  readonly state: Store<SyncView>;
  readonly conflicts: Store<readonly ShownConflict[]>;
  /** The change that last settled one, which can be undone; null for none. */
  readonly settled: Store<string | null>;
  /** Syncs from now on, if the world does. The returned function stops it. */
  start(): Promise<() => void>;
  turnOn(): Promise<void>;
  turnOff(): Promise<void>;
  /** Resolves when it has synced, or knows why not. */
  now(): Promise<void>;
  settle(shown: ShownConflict, text: Text | null): Promise<void>;
  toggleSettled(): Promise<void>;
  /** Reads the conflicts again, since writing changes what is in place. */
  look(): Promise<void>;
}

export interface AppSyncInput {
  readonly workspace: Workspace;
  readonly bible: Bible;
  readonly undo: AppUndo;
  readonly environment: Pick<Environment, "role" | "storage">;
  /** Null on a page without a server or without world management. */
  readonly server: {
    readonly transport: SyncTransport;
    readonly registry: WorldRegistry;
  } | null;
  readonly name: () => string;
  /** The world's model settings, which sync as one record. */
  readonly settings: SharedSettings;
  /** Why what arrived can't be written now (`holdsOffSync`). */
  readonly waitsFor: () => string | null;
  /** Shows what was written, wherever it isn't in an open document. */
  readonly refresh: (written: Written) => Promise<void>;
  /** Milliseconds; tests shorten them. */
  readonly delays?: Partial<typeof DELAYS>;
}

const DELAYS = {
  /** After a save, so that a burst of them goes at once. */
  save: 3000,
  /** Before what waits is tried again. */
  retry: 5000,
  /** Between syncs while the page is in view. */
  tick: 60_000,
  /** Before requests and sessions are tried again, once they failed. */
  bodies: 60_000,
};

const STOPPED: SyncError = { kind: "waiting", reason: "" };

export function createAppSync(input: AppSyncInput): AppSync {
  const { workspace, bible, undo, environment, server } = input;
  const { storage } = bible;
  const delays = { ...DELAYS, ...input.delays };
  const possible = server !== null && environment.storage !== "memory";
  const refusal =
    environment.role === "writer"
      ? null
      : environment.role === "reader"
        ? SYNC_WORDS.otherTab
        : SYNC_WORDS.noLocks;
  const state = createStore<SyncView>({
    mode: "none",
    status: { kind: "syncing" },
    onServer: possible ? null : false,
    historyArriving: false,
    requestsLate: false,
    problem: null,
  });
  const conflicts = createStore<readonly ShownConflict[]>([]);
  const settled = createStore<string | null>(null);
  const change = (next: Partial<SyncView>) =>
    state.set({ ...state.get(), ...next });

  /** Whether anything may be sent or taken in now. */
  let on = false;
  let applying = false;
  let running: Promise<void> | null = null;
  let again = false;
  let fetching = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** Turned off, not even a sync under way sends any more. */
  const refused = () =>
    errAsync({ kind: "network", message: "sync is off" } as const);
  const transport: SyncTransport = {
    send: (operation, request) =>
      on && server ? server.transport.send(operation, request) : refused(),
    putBody: (place, body) =>
      on && server ? server.transport.putBody(place, body) : refused(),
    getBody: (place) =>
      on && server ? server.transport.getBody(place) : refused(),
  };

  /** Open documents are saved and held, and then show what arrived. */
  const hold: Hold = <T>(
    documents: ReadonlySet<string>,
    write: Parameters<typeof hold<T>>[1],
  ) => {
    const work = async (): Promise<Result<T, SyncError>> => {
      // An article's first text isn't in a document yet.
      await workspace.flushAll();
      const reason = () => (on ? input.waitsFor() : "");
      let seen: Written | null = null;
      applying = true;
      try {
        const result = await workspace.writeOutside<T, SyncError>({
          documents: new Set([...workspace.loaded.get(), ...documents]),
          ready: reason,
          write: (held) =>
            write((written) => {
              const missing = [...reached(written)].filter(
                (id) => !held.has(id),
              );
              if (missing.length > 0)
                return err({ kind: "unheld", documents: missing });
              const why = reason();
              return why === null
                ? ok(undefined)
                : err({ kind: "waiting", reason: why });
            }).map((done) => {
              seen = done.written;
              return done;
            }),
        });
        if (seen) await input.refresh(seen);
        return result.mapErr(asWaiting);
      } finally {
        applying = false;
      }
    };
    return new ResultAsync(work());
  };

  const connection = { storage, transport, hold };

  const loadConflicts = async () => {
    const listed = await listConflicts(storage);
    // They are listed again after the next sync.
    if (listed.isErr()) return;
    const rows = await storage.storyRecords.list();
    const names: Names = {
      rows: new Map(rows.unwrapOr([]).map((row) => [row.id, row])),
      documents: new Map(workspace.documents.get().map((d) => [d.id, d])),
    };
    const annotations = new Map<string, string>();
    for (const { conflict } of listed.value)
      if (conflict.collection === "annotations")
        (await storage.annotations.load(conflict.key)).map(
          ({ documentId }: AnnotationRecord) =>
            annotations.set(conflict.key, documentId),
        );
    conflicts.set(
      listed.value.map((open) => describeConflict(open, names, annotations)),
    );
  };

  /** Remembers which world on the server this is, for the world chooser. */
  const link = async (sync: WorldSync) => {
    const linked = await server?.registry.setSync(workspace.worldId, sync);
    return linked?.isErr() ? describeStorageError(linked.error) : null;
  };

  const later = (wait: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => void run(), wait);
  };
  /** Asks the server again only once nothing here would hold it off. */
  const whenFree = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const reason = input.waitsFor();
      if (reason === null) return void run();
      change({ status: { kind: "waiting", reason } });
      whenFree();
    }, delays.retry);
  };

  const statusOf = (error: SyncError): SyncStatus => {
    switch (error.kind) {
      case "network":
        return { kind: "offline" };
      case "signed_out":
        return { kind: "signed_out" };
      case "waiting":
        return { kind: "waiting", reason: error.reason };
      case "other_version":
        return { kind: "paused" };
      // Another device keeps getting ahead. It is tried again at once.
      case "busy":
      case "refused":
        return { kind: "syncing" };
      default:
        return error.kind === "http" && error.status === 401
          ? { kind: "signed_out" }
          : { kind: "attention", message: describeSyncError(error) };
    }
  };

  const once = async (asked: boolean) => {
    // A try nobody asked for leaves what is wrong on show until it isn't.
    if (asked || state.get().status.kind === "synced")
      change({ status: { kind: "syncing" } });
    await input.settings.put();
    if (!on) return;
    const result = await syncWorld(connection);
    if (!on) return;
    // Taken from the records even if it failed: an earlier try may have
    // brought them just before the page closed.
    if (await input.settings.take(result.isOk())) again = true;
    if (!on) return;
    if (result.isErr()) {
      const status = statusOf(result.error);
      change({ status });
      if (status.kind === "waiting") whenFree();
      else if (status.kind === "syncing") later(delays.retry);
    } else {
      if (!state.get().onServer) {
        // The first upload has ended, maybe long after it was asked for.
        const kept = await storage.sync.state();
        if (!on) return;
        if (kept.isOk() && kept.value) await link(linkOf(kept.value, true));
        if (!on) return;
      }
      change({ status: { kind: "synced" }, onServer: true });
      void sendRequests(asked);
    }
    await loadConflicts();
    void fetchHistory();
  };

  const run = (asked = false): Promise<void> => {
    if (!on) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    clearTimeout(timer);
    running = once(asked).finally(() => {
      running = null;
      if (again) later(delays.save);
      again = false;
    });
    return running;
  };

  /** Goes on from where it stopped, and tries again with the next sync. */
  const fetchHistory = async () => {
    if (fetching || !on) return;
    const found = await storage.sync.state();
    if (found.isErr() || !found.value?.log) {
      if (state.get().historyArriving) change({ historyArriving: false });
      return;
    }
    fetching = true;
    change({ historyArriving: true });
    const done = await fetchLog(connection);
    fetching = false;
    if (done.unwrapOr(false)) change({ historyArriving: false });
  };

  let sendingRequests = false;
  let requestsFailed = Number.NEGATIVE_INFINITY;
  /**
   * After the writing they explain, and never awaited: whatever becomes of
   * them, the sync is done.
   */
  const sendRequests = async (asked: boolean) => {
    if (sendingRequests) return;
    if (!asked && Date.now() - requestsFailed < delays.bodies) return;
    sendingRequests = true;
    const sent = await sendBodies({
      storage,
      transport,
      name: deviceName(navigator.userAgent),
    });
    sendingRequests = false;
    if (!on) return;
    if (sent.isErr()) {
      requestsFailed = Date.now();
      console.warn("Requests and sessions weren't all sent", sent.error);
    } else requestsFailed = Number.NEGATIVE_INFINITY;
    if (state.get().requestsLate !== sent.isErr())
      change({ requestsLate: sent.isErr() });
  };

  const usable = possible && refusal === null;

  return {
    possible,
    refusal,
    state,
    conflicts,
    settled,
    async start() {
      if (!possible || !server) return () => {};
      const kept = await storage.sync.state();
      const begun = kept.isOk() ? kept.value : null;
      const rows = begun ? await server.registry.list() : null;
      const row = rows
        ?.unwrapOr([])
        .find(({ id }) => id === workspace.worldId)?.sync;
      // It is on for any world that has begun, unless it was turned off here.
      const syncs = begun !== null && row?.on !== false;
      change({ onServer: syncs && begun.upload === null });
      if (!usable) return () => {};
      if (begun) {
        on = syncs;
        change({ mode: on ? "on" : "off" });
        // The page closed before this was written.
        const now = linkOf(begun, on);
        if (
          begun.world !== null &&
          (row?.world !== now.world || row.unfinished !== now.unfinished)
        )
          await link(now);
      }
      const saved = () => {
        // Not what a sync itself wrote.
        if (on && !applying) later(delays.save);
      };
      const inView = () => document.visibilityState === "visible";
      const seen = () => {
        if (inView()) void run();
      };
      const online = () => void run();
      const tick = setInterval(seen, delays.tick);
      const stops = [
        workspace.documentChanges.subscribe(() => {
          if (workspace.documentChanges.get()?.kind === "saved") saved();
        }),
        bible.committed.subscribe(saved),
        input.settings.subscribe(() => {
          if (on) later(delays.save);
        }),
      ];
      document.addEventListener("visibilitychange", seen);
      window.addEventListener("online", online);
      if (begun) await loadConflicts();
      void run();
      return () => {
        on = false;
        clearTimeout(timer);
        clearInterval(tick);
        for (const stop of stops) stop();
        document.removeEventListener("visibilitychange", seen);
        window.removeEventListener("online", online);
      };
    },
    async turnOn() {
      if (!usable || on) return;
      change({ problem: null });
      const before = state.get().mode;
      const outcome = await switchOn({
        ...connection,
        name: input.name(),
        link,
        starting: async () => {
          on = true;
          change({ mode: "on", status: { kind: "syncing" } });
          await workspace.flushAll();
          await input.settings.put(true);
        },
        stopped: () => !on,
      });
      if (outcome.kind === "stopped") return;
      if (outcome.kind === "not_begun")
        return change({ problem: outcome.problem });
      if (outcome.kind === "refused") {
        on = false;
        return change({
          mode: before,
          problem: describeSyncError(outcome.error),
        });
      }
      // Begun, it goes on by itself, whatever stopped it.
      await run(true);
    },
    async turnOff() {
      if (!on) return;
      // First, so that a sync under way can't write down that it is on.
      on = false;
      const problem = await switchOff(storage, link);
      if (problem) {
        on = true;
        later(0);
        return change({ problem });
      }
      clearTimeout(timer);
      change({
        mode: "off",
        onServer: false,
        historyArriving: false,
        requestsLate: false,
        problem: null,
      });
    },
    now: () => run(true),
    look: loadConflicts,
    async settle({ open }, text) {
      const change = await undo.settle(open.conflict, text);
      settled.set(change);
      await loadConflicts();
      if (change !== null && on) later(0);
    },
    async toggleSettled() {
      const change = settled.get();
      if (change === null) return;
      if ((await undo.toggleSettled(change)) !== null && on) later(0);
      await loadConflicts();
    },
  };
}

/** "Chrome on Android": what other devices call this one. */
export function deviceName(userAgent: string): string {
  const first = (names: readonly (readonly [string, RegExp])[]) =>
    names.find(([, told]) => told.test(userAgent))?.[0];
  const browser = first([
    ["Edge", /Edg/],
    ["Samsung Internet", /SamsungBrowser/],
    ["Firefox", /Firefox|FxiOS/],
    ["Chrome", /Chrome|CriOS/],
    ["Safari", /Safari/],
  ]);
  const system = first([
    ["Android", /Android/],
    ["iPhone", /iPhone/],
    ["iPad", /iPad/],
    ["ChromeOS", /CrOS/],
    ["Windows", /Windows/],
    ["Mac", /Macintosh/],
    ["Linux", /Linux/],
  ]);
  return `${browser ?? "a browser"} on ${system ?? "another device"}`;
}

/** Why a document couldn't be held, for the status. */
function asWaiting(error: SyncError | OutsideError): SyncError {
  if (error.kind === "blocked")
    return error.message === ""
      ? STOPPED
      : { kind: "waiting", reason: error.message };
  if (error.kind !== "held_open") return error;
  return {
    kind: "waiting",
    reason:
      error.refusal.kind === "generating"
        ? "They go in once the text being written is finished or stopped."
        : error.refusal.kind === "unsaved"
          ? "An open document has writing that isn't saved. They go in once it is."
          : "They go in with the next try.",
  };
}

function describeConflict(
  open: OpenConflict,
  names: Names,
  annotated: ReadonlyMap<string, string>,
): ShownConflict {
  const { collection, key, unit } = open.conflict;
  // Several parts that only make sense together are joined by "+".
  const parts = unit?.split("+") ?? [];
  const stay = (part: string | null, older: Text | null) =>
    describeStay(
      {
        collection,
        key,
        part,
        reason: "changed",
        older: older && "value" in older ? older.value : null,
      },
      [],
      names,
      annotated,
    );
  const say = (text: Text): string => {
    if ("gone" in text) return SYNC_WORDS.deleted;
    if (unit === null) return SYNC_WORDS.stillThere;
    const { value } = text;
    const said =
      parts.length === 1
        ? [stay(unit, text).older]
        : typeof value === "object" && value !== null && !Array.isArray(value)
          ? parts.flatMap((part) => {
              const own = value[part];
              if (own === undefined) return [];
              const { label, older } = stay(part, { value: own });
              return older === null
                ? []
                : [label ? `${label}: ${older}` : older];
            })
          : [];
    const words = said.filter((each) => each !== null);
    return words.length === 0
      ? SYNC_WORDS.noWords
      : words.join("\n") || SYNC_WORDS.empty;
  };
  const { name, kind, label } = stay(parts[0] ?? null, null);
  return {
    id: open.id,
    open,
    name,
    kind,
    label,
    now: open.now && say(open.now),
    texts: open.conflict.texts.map((text) => ({ text, said: say(text) })),
  };
}
