import type { Ticket } from "~/history/repository";
import { openRevisionStorage } from "~/storage/indexeddb";
import type { RevisionStorage } from "~/storage/revisions";
import type { StorageAdapter } from "~/storage/types";
import type { KeyValueStore } from "~/workspace/tabs";
import type { WriterRole } from "~/workspace/writer-lock";

export interface HistorySession {
  store?: RevisionStorage;
  active: string;
  name: string;
  warning?: string;
}
const prefix = "worldcrafter:checkout:";

/** A one-shot handoff, not a writable command encoded in a shared URL.
 * Replacing the page ends all editor sessions before the checkout transaction. */
export function requestCheckout(ticket: Ticket) {
  const nonce = crypto.randomUUID();
  sessionStorage.setItem(prefix + nonce, JSON.stringify(ticket));
  const url = new URL(location.href);
  url.searchParams.set("checkout", nonce);
  url.hash = "/overview";
  location.replace(url.href);
}

export async function openHistory(
  name: string,
  storage: StorageAdapter,
  role: WriterRole,
): Promise<HistorySession> {
  const session: HistorySession = { active: "main", name: "Main" };
  const opened = await openRevisionStorage({ name });
  if (opened.isErr())
    return {
      ...session,
      warning: "Could not open version history. Reload to reconnect.",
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
          "Cannot switch drafts without the original tab and the writer lock.",
        );
      const { Repository } = await import("~/history/repository");
      const repo = new Repository(store, storage, {
        flushAll: async () => {},
        hasUnsavedChanges: () => false,
      });
      const result = await repo.checkout(JSON.parse(raw));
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
