/**
 * Every sentence the sync screens say (`sync-settings.tsx`, the sidebar's
 * status, the world chooser), so that the wording can be changed in one place.
 */
import type { RegisteredWorld } from "~/storage/world-registry";
import type { BodyError } from "~/sync/bodies";
import type { SyncError } from "~/sync/client";
import { describeStorageError } from "./environment";
import type { SyncStatus } from "./sync";

export const SYNC_WORDS = {
  /** Where a world lives, in Settings and the world chooser. */
  onlyHere: "Only on this device",
  onBoth: "On this device and the server",
  onlyThere: "Only on the server",
  offHere: "Sync is off",
  /** Under the open world, while the browser hasn't promised to keep it. */
  atRisk:
    "Your browser may remove it if disk space runs low. Export a backup now and then.",
  unfinished: "The first upload to the server isn't finished.",
  demo: "A demo, and nothing in it is saved",
  /** Shown before sync is turned on: what leaves the device. */
  consent:
    "Sync stores a world, its history, its conversations, what was sent to the models, and its model connections and API keys in your account, so that you can go on writing on another device.",
  /** Under the API key's field, for a world that doesn't sync and one that does. */
  keyHere:
    "Kept in this browser and sent only to this server. Never in backups.",
  keySynced:
    "Kept in this browser and in your account, because this world syncs. No other model server gets it. Never in backups.",
  turnOn: "Turn on sync",
  turnedOff: "Changes made on either side wait until you turn sync on again.",
  turningOn: "Sending the world to the server…",
  turnOff: "Turn off sync",
  turnOffHint:
    "The world stays on this device, and the copy on the server stays too.",
  syncNow: "Sync now",
  signInFirst: "Sign in to turn it on.",
  openElsewhere:
    "This world is open in another tab. Turn sync on or off there.",
  otherTab:
    "Another tab has this world open for writing. Sync runs there, and is set up there.",
  noLocks:
    "This browser can't tell whether another tab is writing in this world, so sync can't be used here.",
  notMain:
    "Only Prime syncs so far. Open Prime under Worldlines, then turn sync on.",
  notReady:
    "The World Wiki couldn't be prepared, so sync wasn't turned on. Reload the page and try again.",
  historyArriving:
    "The history from before this device opened the world is still arriving.",
  requestsLate:
    "What was sent to the models from this device isn't all on the server yet.",
  /** While a request or session comes from the server. */
  fetching: "Fetching what was sent…",

  conflicts: "Written in two places",
  conflictsIntro:
    "Two devices, or two worldlines, changed the same thing. One text is in place, and the other is kept here until you choose.",
  conflictsReturn:
    "Now and then something you have settled is listed again. Settle it again: nothing is lost.",
  noConflicts: "Nothing to settle.",
  inPlace: "In place now",
  other: "The other text",
  keep: "Keep this one",
  take: "Use this one",
  dismiss: "Dismiss",
  undo: "Undo",
  redo: "Redo",
  deleted: "Deleted",
  stillThere: "Still there",
  placeGone: "What this was in is gone",
  empty: "Empty",
  noWords: "This can't be shown as text.",
  taken: "The other text is in place now.",
  kept: "Kept what was in place.",
  settledAlready: "That was settled already.",
  takenBack: "Undone. It is listed again.",
  settledAgain: "Settled again.",

  unlisted: "Your worlds on the server couldn't be listed.",
  opening: "Opening…",
  unreachable: "The server can't be reached. Try again when you are online.",
  alreadyHere: "That world is on this device already.",
} as const;

/**
 * What the registry says of a world on this device: where it lives, and what
 * is to be known of its sync. How the open world's sync goes is `statusTitle`.
 */
export function placeOf(row: RegisteredWorld | undefined): {
  readonly where: string;
  readonly status: string | null;
  readonly hint: string | null;
} {
  const sync = row?.sync;
  const copied = !!sync?.world && !sync.unfinished;
  const off = sync?.on === false;
  return {
    where: copied ? SYNC_WORDS.onBoth : SYNC_WORDS.onlyHere,
    status: off ? SYNC_WORDS.offHere : null,
    hint: sync?.unfinished
      ? SYNC_WORDS.unfinished
      : copied && off
        ? SYNC_WORDS.turnedOff
        : null,
  };
}

/** The status as the sidebar and Settings title it. */
export function statusTitle(status: SyncStatus): string {
  switch (status.kind) {
    case "synced":
      return "Synced";
    case "syncing":
      return "Syncing…";
    case "offline":
      return "Offline";
    case "signed_out":
      return "Signed out";
    case "waiting":
      return "Changes are waiting";
    case "paused":
      return "Sync is paused";
    case "attention":
      return "Sync needs attention";
  }
}

/** What the title leaves unsaid, or null. */
export function statusHint(status: SyncStatus): string | null {
  switch (status.kind) {
    case "synced":
    case "syncing":
      return null;
    case "offline":
      return "You can go on writing. Changes sync when the server can be reached again.";
    case "signed_out":
      return "Sign in to go on syncing.";
    case "waiting":
      return `Changes from another device have arrived. ${status.reason}`;
    case "paused":
      return "Only Prime syncs so far. It goes on when you open Prime again.";
    case "attention":
      return status.message;
  }
}

/** Why what was sent from another device can't be shown here. */
export function describeBodyError(error: BodyError): string {
  switch (error.kind) {
    case "not_sent":
      return `This was sent from ${error.device ?? "another device"}, which hasn't put it on the server yet. It does once this world is open and online there.`;
    case "off":
      return "This was sent from another device, and sync is off on this one. Turn it on in Settings, Worlds to see it.";
    case "network":
      return "This was sent from another device, and the server that has it can't be reached. Try again when you are online.";
    case "signed_out":
      return "This was sent from another device. Sign in to see it.";
    case "http":
      return error.status === 503
        ? "This was sent from another device, and the server doesn't give out requests for now."
        : `This was sent from another device, and the server answered with an error (${error.status}).`;
    case "newer_app":
      return "Another device wrote this with a newer Demiurge. Reload this page to update.";
    case "storage":
      return describeStorageError(error.error);
    case "refused":
    case "protocol":
    case "unreadable":
      return "This was sent from another device, and what the server has of it can't be read.";
  }
}

/** What a sync that failed for good says, and what to do. */
export function describeSyncError(error: SyncError): string {
  switch (error.kind) {
    case "network":
      return SYNC_WORDS.unreachable;
    case "signed_out":
      return "You are signed out. Sign in and try again.";
    case "waiting":
      return error.reason;
    case "other_version":
      return SYNC_WORDS.notMain;
    case "newer_app":
      return "Another device uses a newer Demiurge. Reload this page to update, and sync goes on. Nothing here was changed.";
    case "busy":
    case "refused":
      return "Another device was syncing at the same time. It will be tried again.";
    case "cannot_combine":
      return "What was written on two devices can't be put together, so nothing was changed on either. Export a backup of this world before you go on.";
    case "http":
      return error.status === 404
        ? "The server doesn't have this world for the account you are signed in with. Your writing is safe here."
        : error.status === 503
          ? "Sync is turned off on the server for now. You can go on writing, and changes sync when it is back."
          : `The server answered with an error (${error.status}). Your writing is safe here.`;
    case "storage":
      return describeStorageError(error.error);
    case "invalid_record": {
      const { rev, collection, key } = error;
      const why =
        error.error.kind === "invalid_world_file"
          ? ` (${error.error.path}: ${error.error.reason})`
          : "";
      return `This app can't read revision ${rev} of this world on the server: ${collection}/${key}${why}. Nothing here was changed, and what you write stays on this device until that is mended. Reload the page first, in case a newer app can read it.`;
    }
    case "protocol":
      return `Something the server sent couldn't be read, so nothing here was changed: ${error.error.path}: ${error.error.reason}. Reload the page and try again.`;
    case "not_empty":
    case "not_syncing":
      return "Something the server sent couldn't be read, so nothing here was changed. Reload the page and try again.";
  }
}
