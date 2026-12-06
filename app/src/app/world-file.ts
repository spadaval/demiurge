/**
 * Settings' World File section: the whole world out as one JSON file, and a
 * world file in, into a world that holds nothing the writer made yet.
 *
 * Import never replaces a world with content: replacing the writer's only
 * world can't be undone, so whether it may is Sumeet's call
 * (`worldcrafter-58ir`). A new world is not empty, since it holds its
 * starter folders (`story/wiki.ts`), so "nothing the writer made" is
 * `holdsOnlyStarterRecords`, checked in the same atomic step as the write
 * (`StorageAdapter.restore`), which also removes the starter records the
 * file lacks.
 *
 * Both first save every open document, so an export holds the prose still
 * waiting for its autosave, and an import sees it as the writer's.
 */

import { errAsync, okAsync, ResultAsync } from "neverthrow";
import type { StorageAdapter, StorageError } from "~/storage/types";
import {
  exportWorld,
  importWorld,
  type WorldImportError,
} from "~/storage/world-file";
import { holdsOnlyStarterRecords } from "~/story/wiki";
import type { StorageConnection } from "~/workspace/connection";
import { describeStorageError } from "./environment";

export interface WorldFile {
  /** Whether this tab may import (not a read-only tab). */
  readonly canImport: boolean;
  /**
   * The world as world-file JSON, with the name to save it under, once
   * every open document is saved.
   */
  export(): ResultAsync<{ name: string; text: string }, WorldFileExportError>;
  /**
   * Reads `text` into the world, then reloads the app on it. Changes
   * nothing when it fails.
   */
  import(text: string): ResultAsync<void, WorldFileImportError>;
}

export type WorldFileImportError =
  | WorldImportError
  /** This tab is read-only: another tab holds the world. */
  | { readonly kind: "import_read_only" }
  /** An open document couldn't be saved: the world has unsaved work. */
  | { readonly kind: "unsaved_documents" }
  /** Another import is running. */
  | { readonly kind: "import_busy" };

export type WorldFileExportError =
  | StorageError
  /** An open document couldn't be saved, so the file would miss its text. */
  | { readonly kind: "unsaved_documents" };

/** The open documents' saves (the workspace). */
export interface PendingSaves {
  /** Saves every open document now. */
  flushAll(): Promise<void>;
  hasUnsavedChanges(): boolean;
}

export interface WorldFileOptions {
  /** The world's storage, for export; in the app, the bible's. */
  readonly storage: StorageAdapter;
  /**
   * The workspace's connection, which an import seals while it writes and
   * until the reload, so no command that read the world before it can
   * write over it.
   */
  readonly connection: Pick<StorageConnection, "seal">;
  readonly readOnly: boolean;
  /** The world's name, when it has one (`Environment.worldName`). */
  readonly worldName: string | null;
  /** Opens the app again on the imported world. */
  readonly reload: () => void;
  /** Saved before an export or import reads the world. */
  readonly saves: PendingSaves;
  readonly now?: () => Date;
}

export function createWorldFile(options: WorldFileOptions): WorldFile {
  const { storage, connection, readOnly, worldName, reload, saves } = options;
  const now = options.now ?? (() => new Date());
  /** Saves every open document; Err if one still has unsaved changes. */
  const saveAll = () =>
    ResultAsync.fromSafePromise(saves.flushAll()).andThen(() =>
      saves.hasUnsavedChanges()
        ? errAsync({ kind: "unsaved_documents" as const })
        : okAsync(undefined),
    );
  return {
    canImport: !readOnly,
    export: () =>
      saveAll()
        .andThen(() => exportWorld(storage))
        .map((text) => ({ name: worldFileName(worldName, now()), text })),
    import: (text) =>
      readOnly
        ? errAsync({ kind: "import_read_only" as const })
        : saveAll().andThen(() => {
            const seal = connection.seal();
            if (seal === null)
              return errAsync({ kind: "import_busy" as const });
            // From here every other writer is refused until the reload, or
            // until the import fails. A write that landed before the seal
            // makes the import refuse: `restore` checks in its own step.
            return seal
              .run((sealed) =>
                importWorld(sealed, text, {
                  replaceableStory: holdsOnlyStarterRecords,
                }),
              )
              .map(() => reload())
              .orElse((error) => {
                seal.release();
                return errAsync(error);
              });
          }),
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

/** Why an export failed, in one line for the writer. */
export function describeExportError(error: WorldFileExportError): string {
  return error.kind === "unsaved_documents"
    ? "Not exported: an open document has changes that couldn't be saved, so the file would leave out its latest text. Check its save status, then export again."
    : `Not exported: ${describeStorageError(error)}`;
}

/** Why an import changed nothing, in one line for the writer. */
export function describeImportError(error: WorldFileImportError): string {
  switch (error.kind) {
    case "import_read_only":
      return "This tab is read-only because Demiurge is open in another tab, so it can't import.";
    case "import_busy":
      return "Not imported: another import is still running.";
    case "unsaved_documents":
      return "Not imported: an open document has changes that couldn't be saved, so this world already has your work.";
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
