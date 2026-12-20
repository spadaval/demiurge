import type { Ticket } from "~/history/repository";
import { openRevisionStorage } from "~/storage/indexeddb";
import type { RevisionStorage } from "~/storage/revisions";
import type { StorageAdapter } from "~/storage/types";
import type { KeyValueStore } from "~/workspace/tabs";
import type { WriterRole } from "~/workspace/writer-lock";
import { describeStorageError } from "./environment";

export interface HistorySession {
  store?: RevisionStorage;
  active: string;
  name: string;
  warning?: string;
}
const prefix = "worldcrafter:checkout:";

/** A one-shot handoff, not a writable command encoded in a shared URL.
 * Replacing the page ends all editor sessions before the checkout transaction. */
export function requestCheckout(ticket: Ticket, worldId: string) {
  const nonce = crypto.randomUUID();
  sessionStorage.setItem(prefix + nonce, JSON.stringify({ worldId, ticket }));
  const url = new URL(location.href);
  url.searchParams.set("world", worldId);
  url.searchParams.set("checkout", nonce);
  url.hash = "/overview";
  location.replace(url.href);
}

export async function openHistory(
  name: string,
  storage: StorageAdapter,
  role: WriterRole,
  worldId = "default",
  openStore = () => openRevisionStorage({ name, create: false }),
): Promise<HistorySession> {
  const session: HistorySession = { active: "main", name: "Main" };
  const opened = await openStore();
  if (opened.isErr())
    return {
      ...session,
      warning: `Could not open version history. ${describeStorageError(opened.error)}`,
    };
  const store = opened.value;
  session.store = store;
  const url = new URL(location.href);
  const nonce = url.searchParams.get("checkout");
  if (nonce) {
    url.searchParams.delete("checkout");
    window.history.replaceState(null, "", url.href);
    try {
      const raw = sessionStorage.getItem(prefix + nonce);
      sessionStorage.removeItem(prefix + nonce);
      if (!raw || role !== "writer")
        throw new Error(
          "Cannot switch versions without the original tab and the writer lock.",
        );
      const { Repository } = await import("~/history/repository");
      const repo = new Repository(store, storage, {
        flushAll: async () => {},
        hasUnsavedChanges: () => false,
      });
      const handoff = JSON.parse(raw);
      // A handoff made before world management could only refer to default.
      const boundWorld = handoff.worldId ?? "default";
      if (boundWorld !== worldId)
        throw new Error("This checkout belongs to another world.");
      const result = await repo.checkout(handoff.ticket ?? handoff);
      if (result.isErr()) throw new Error(result.error.message);
    } catch (e) {
      session.warning = `Checkout stopped. ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  const state = await store.state();
  if (state.isErr())
    session.warning = "Cannot read version history. Reload to reconnect.";
  else {
    const { active, drafts } = state.value.catalog;
    session.active = active;
    session.name = drafts.find((d) => d.id === active)?.name ?? "Main";
  }
  return session;
}

/** Each draft reopens its own tabs. Provider settings stay per World. */
export function draftTabs(store: KeyValueStore, id = "main"): KeyValueStore {
  if (id === "main") return store;
  return {
    getItem: (key) => store.getItem(`${key}:${id}`),
    setItem: (key, value) => store.setItem(`${key}:${id}`, value),
  };
}
