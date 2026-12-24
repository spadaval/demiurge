/**
 * Every sentence the sync screens say (`sync-settings.tsx`, the sidebar's
 * status, the world chooser), so that the wording can be changed in one place.
 */
import type { SyncError } from "~/sync/client";
import { describeStorageError } from "./environment";
import type { SyncStatus } from "./sync";

export const SYNC_WORDS = {
  heading: "This world",
  offTitle: "This world is only on this device",
  /** Shown before sync is turned on: what leaves the device. */
  consent:
    "Turn on sync to go on writing on another device. The world, its history and its discussions will then be stored on the server, in your account. Model connections and keys always stay on this device.",
  turnOn: "Turn on sync",
  turnOnAgain: "Turn sync on again",
  turnedOffTitle: "Sync is off on this device",
  turnedOff:
    "This world stays here as it is, and the copy on the server stays too. Changes made on either side wait until you turn sync on again.",
  turnOff: "Turn off sync",
  turnOffTitle: "Stop syncing on this device",
  turnOffHint:
    "The world stays on this device, and the copy on the server stays too.",
  syncNow: "Sync now",
  signIn: "Sign in",
  signInFirst: "Sign in under Account to turn sync on.",
  otherTab:
    "Another tab has this world open for writing. Sync runs there, and is set up there.",
  noLocks:
    "This browser can't tell whether another tab is writing in this world, so sync can't be used here.",
  notMain:
    "Only Main syncs so far. Open Main under Versions, then turn sync on.",
  notReady:
    "The World Wiki couldn't be prepared, so sync wasn't turned on. Reload the page and try again.",
  historyArriving:
    "The history from before this device opened the world is still arriving.",
  notSynced:
    "The requests and agent sessions behind AI text don't sync yet. They stay on the device that made them.",

  conflicts: "Written in two places",
  conflictsIntro:
    "Two devices changed the same thing. One text is in place, and the other is kept here until you choose.",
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

  serverWorlds: "On the server",
  serverHint: "Opening one makes a new world on this device.",
  open: "Open here",
  unreachable: "The server can't be reached. Try again when you are online.",
  alreadyHere: "That world is on this device already.",
} as const;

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

export function statusHint(status: SyncStatus): string {
  switch (status.kind) {
    case "synced":
      return "This world is up to date with the server.";
    case "syncing":
      return "You can go on writing.";
    case "offline":
      return "The server can't be reached. You can go on writing, and changes sync when it is back.";
    case "signed_out":
      return "Sign in to go on syncing. You can go on writing without it.";
    case "waiting":
      return `Changes from another device have arrived. ${status.reason}`;
    case "paused":
      return "Only Main syncs so far. It goes on when you open Main again.";
    case "attention":
      return status.message;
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
