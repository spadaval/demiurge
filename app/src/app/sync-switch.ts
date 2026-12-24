/**
 * Turning sync on and off for one world: the steps the open world (`sync.ts`)
 * and one that isn't open (`world-management.ts`) share. Whoever calls these
 * is the only one writing in the world.
 */
import type { SyncState } from "~/storage/sync-store";
import type { StorageAdapter } from "~/storage/types";
import type { WorldSync } from "~/storage/world-registry";
import { prepareWiki } from "~/story/wiki";
import { type Hold, type SyncError, turnOn } from "~/sync/client";
import type { SyncTransport } from "~/sync/transport";
import { SYNC_WORDS } from "./sync-words";

/** What the registry is to know of a world that syncs, or did. */
export const linkOf = (
  state: SyncState | null | undefined,
  on: boolean,
): WorldSync => ({
  // Without a world there is nothing on the server to remember.
  world: state?.world ?? "",
  on,
  ...(state?.upload ? { unfinished: true } : {}),
});

/** Remembers which world on the server this is; answers why it couldn't. */
type Link = (sync: WorldSync) => Promise<string | null>;

export type SwitchedOn =
  /** Nothing was begun, and nothing sent. */
  | { readonly kind: "not_begun"; readonly problem: string }
  /** Turned off meanwhile. */
  | { readonly kind: "stopped" }
  /** Asking again goes on from here, whatever stopped it. */
  | {
      readonly kind: "begun";
      readonly state: SyncState | null;
      readonly error: SyncError | null;
      /** Why the registry doesn't know of it. */
      readonly unlinked: string | null;
    }
  /** The server or storage refused before anything was begun. */
  | { readonly kind: "refused"; readonly error: SyncError };

export async function switchOn(input: {
  readonly storage: StorageAdapter;
  readonly transport: SyncTransport;
  readonly hold?: Hold;
  readonly name: string;
  readonly link: Link;
  /** Called before anything is sent, to save what isn't in storage yet. */
  readonly starting?: () => Promise<void>;
  readonly stopped?: () => boolean;
}): Promise<SwitchedOn> {
  const { storage, name, link, starting, stopped, ...connection } = input;
  // What it moves would otherwise be moved again on every other device.
  const prepared = await prepareWiki(storage);
  if (prepared.isErr())
    return { kind: "not_begun", problem: SYNC_WORDS.notReady };
  const kept = await storage.sync.state();
  if (kept.isOk() && kept.value?.world) {
    const problem = await link(linkOf(kept.value, true));
    if (problem) return { kind: "not_begun", problem };
  }
  await starting?.();
  const begun = await turnOn({
    ...connection,
    storage,
    name: name.trim() || "Untitled world",
  });
  if (stopped?.()) return { kind: "stopped" };
  const now = await storage.sync.state();
  const state = now.isOk() ? now.value : null;
  const unlinked = state?.world ? await link(linkOf(state, true)) : null;
  if (begun.isErr() && !state) return { kind: "refused", error: begun.error };
  return {
    kind: "begun",
    state,
    error: begun.isErr() ? begun.error : null,
    unlinked,
  };
}

/** Answers why it couldn't. */
export async function switchOff(
  storage: StorageAdapter,
  link: Link,
): Promise<string | null> {
  const kept = await storage.sync.state();
  return link(linkOf(kept.unwrapOr(null), false));
}
