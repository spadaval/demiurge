/**
 * Settings' World File section: the whole world out as one JSON file, and a
 * world file in, into a world that holds nothing the writer made yet.
 *
 * Import never replaces a world with content: replacing the writer's only
 * world can't be undone, so whether it may is Sumeet's call
 * (`worldcrafter-58ir`). A new world is not empty, since it holds its
 * starter folders (`story/wiki.ts`), so "nothing the writer made" is
 * `holdsOnlyStarterRecords`, and the import removes the starter records the
 * file lacks in the same atomic step as it writes the file's.
 */

import { errAsync, type ResultAsync } from "neverthrow";
import type { StorageAdapter, StorageError } from "~/storage/types";
import {
  exportWorld,
  importWorld,
  type WorldImportError,
} from "~/storage/world-file";
import { holdsOnlyStarterRecords } from "~/story/wiki";
import { describeStorageError } from "./environment";

export interface WorldFile {
  /** Whether this tab may import (not a read-only tab). */
  readonly canImport: boolean;
  /** The world as world-file JSON, with the name to save it under. */
  export(): ResultAsync<{ name: string; text: string }, StorageError>;
  /**
   * Reads `text` into the world, then reloads the app on it. Changes
   * nothing when it fails.
   */
  import(text: string): ResultAsync<void, WorldFileImportError>;
}

export type WorldFileImportError =
  | WorldImportError
  /** This tab is read-only: another tab holds the world. */
  | { readonly kind: "import_read_only" };

export interface WorldFileOptions {
  /** The world's storage; in the app, the bible's, so its view follows. */
  readonly storage: StorageAdapter;
  readonly readOnly: boolean;
  /** The world's name, when it has one (`Environment.worldName`). */
  readonly worldName: string | null;
  /** Opens the app again on the imported world. */
  readonly reload: () => void;
  readonly now?: () => Date;
}

export function createWorldFile(options: WorldFileOptions): WorldFile {
  const { storage, readOnly, worldName, reload } = options;
  const now = options.now ?? (() => new Date());
  return {
    canImport: !readOnly,
    export: () =>
      exportWorld(storage).map((text) => ({
        name: worldFileName(worldName, now()),
        text,
      })),
    import: (text) =>
      readOnly
        ? errAsync({ kind: "import_read_only" as const })
        : importWorld(storage, text, {
            replaceableStory: holdsOnlyStarterRecords,
          }).map(() => reload()),
  };
}

/** The file a world is exported to: its name and the day, as `my-world-2026-12-06.json`. */
export function worldFileName(worldName: string | null, date: Date): string {
  const slug =
    (worldName ?? "")
      .normalize("NFKD")
      // Accents go; letters of any script stay.
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-+|-+$/g, "") || "demiurge-world";
  const day = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
  return `${slug}-${day}.json`;
}

/** Why an import changed nothing, in one line for the writer. */
export function describeImportError(error: WorldFileImportError): string {
  switch (error.kind) {
    case "import_read_only":
      return "This tab is read-only because Demiurge is open in another tab, so it can't import.";
    case "store_not_empty":
      return "Not imported: this world already has your work, and an import only fills a new world. Export as JSON keeps a copy of it.";
    case "invalid_world_file":
      return `Not imported: this isn't a world file Demiurge can read (${error.path}: ${error.reason}).`;
    case "unsupported_world_version":
      return `Not imported: the file is from a newer version of Demiurge (format version ${String(error.version)}).`;
    default:
      return `Not imported: ${describeStorageError(error)}`;
  }
}
