import type { StorageAdapter, StorageError } from "~/storage/types";
import {
  MAIN,
  openWorldlineName,
  type VersionPlace,
  versionProblem,
} from "~/storage/versions";
import type { UndoError } from "~/undo/undo";
import { countFromHere, makeMain } from "~/undo/world";
import type { KeyValueStore } from "~/workspace/tabs";
import type { WriterRole } from "~/workspace/writer-lock";
import { describeStorageError } from "./environment";

/** The version this page opened. A switch opens another page. */
export interface HistorySession {
  /** Its ID. */
  readonly active: string;
  /** What it is called on screen (`displayWorldlineName`). */
  readonly name: string;
  /** The ID its tabs are kept under (`draftTabs`). */
  readonly tabs: string;
  /** What this page did on its way in, or why it couldn't. */
  readonly notice?: string;
  readonly warning?: string;
}

/** What the next page does before anything else opens the world. */
export interface VersionTicket {
  /** `main` opens Main and makes it say what the version does. */
  readonly action: "switch" | "main";
  readonly id: string;
  /** Where the log stood when the writer chose. */
  readonly place: VersionPlace;
}
const prefix = "worldcrafter:checkout:";

/** A one-shot handoff, not a writable command encoded in a shared URL.
 * Replacing the page ends all editor sessions before the versions change. */
export function requestVersion(ticket: VersionTicket, worldId: string) {
  const nonce = crypto.randomUUID();
  sessionStorage.setItem(prefix + nonce, JSON.stringify({ worldId, ticket }));
  const url = new URL(location.href);
  url.searchParams.set("world", worldId);
  url.searchParams.set("checkout", nonce);
  url.hash = "/overview";
  location.replace(url.href);
}

/** Why nothing, or only the switch, was done. */
class Stopped extends Error {
  constructor(why: string, switched = false) {
    super(
      switched
        ? `This is Prime, as it was. ${why}`
        : `The worldline wasn't switched. ${why}`,
    );
  }
}
const problemOf = (error: StorageError | UndoError): string => {
  switch (error.kind) {
    case "blocked":
    case "invalid_story":
      return error.message;
    case "refused":
      return "The story in that worldline couldn't be read.";
    case "no_change":
    case "unheld":
      return "The worldline couldn't be read.";
    default:
      return versionProblem(error) ?? describeStorageError(error);
  }
};

function readTicket(raw: string | null, worldId: string): VersionTicket {
  const handoff = raw === null ? null : JSON.parse(raw);
  if (handoff === null)
    throw new Stopped("Only the tab that asked can switch worldlines.");
  // A handoff made before world management could only refer to default.
  if ((handoff.worldId ?? "default") !== worldId)
    throw new Stopped("This switch belongs to another world.");
  const ticket = handoff.ticket as Partial<VersionTicket> | undefined;
  if (
    (ticket?.action !== "switch" && ticket?.action !== "main") ||
    typeof ticket.id !== "string" ||
    typeof ticket.place !== "object"
  )
    throw new Stopped(
      "Demiurge was updated since you chose this. Open Worldlines and try again.",
    );
  return ticket as VersionTicket;
}

async function follow(
  storage: StorageAdapter,
  { action, id, place }: VersionTicket,
): Promise<string | undefined> {
  const opened = await storage.versions.open(
    action === "main" ? MAIN : id,
    place,
  );
  if (opened.isErr()) throw new Stopped(problemOf(opened.error));
  if (action === "switch") return undefined;
  const used = await makeMain(storage, id);
  if (used.isErr()) throw new Stopped(problemOf(used.error), true);
  await countFromHere(storage, id);
  return used.value.outcome === "already"
    ? "Prime says the same as that worldline already."
    : "Prime now says what that worldline does. Worldlines can undo it.";
}

/**
 * Reads which version is open, after doing what the page before asked for.
 * Runs before any editor, agent or service has the world.
 */
export async function openHistory(
  storage: StorageAdapter,
  role: WriterRole,
  worldId = "default",
): Promise<HistorySession> {
  let warning: string | undefined;
  let notice: string | undefined;
  const url = new URL(location.href);
  const nonce = url.searchParams.get("checkout");
  if (nonce) {
    url.searchParams.delete("checkout");
    window.history.replaceState(null, "", url.href);
    try {
      const raw = sessionStorage.getItem(prefix + nonce);
      sessionStorage.removeItem(prefix + nonce);
      const ticket = readTicket(raw, worldId);
      if (role !== "writer")
        throw new Stopped("The world is open for writing in another tab.");
      notice = await follow(storage, ticket);
    } catch (cause) {
      warning = (cause instanceof Stopped ? cause : new Stopped(String(cause)))
        .message;
    }
  }
  const list = await storage.versions.list();
  if (list.isErr())
    return {
      active: MAIN,
      name: "Prime",
      tabs: MAIN,
      warning: `Worldlines couldn't be read. ${describeStorageError(list.error)}`,
    };
  const { active, versions } = list.value;
  const version = versions.find(({ id }) => id === active);
  return {
    active,
    name: openWorldlineName(list.value),
    // It keeps the tabs it had under the ID from before it was Main.
    tabs: version?.was?.id ?? active,
    ...(notice === undefined ? {} : { notice }),
    ...(warning === undefined ? {} : { warning }),
  };
}

/** Each version reopens its own tabs. Provider settings stay per World. */
export function draftTabs(store: KeyValueStore, id = MAIN): KeyValueStore {
  if (id === MAIN) return store;
  return {
    getItem: (key) => store.getItem(`${key}:${id}`),
    setItem: (key, value) => store.setItem(`${key}:${id}`, value),
  };
}
