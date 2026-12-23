/** JSON export and entry to the isolated fresh-world import page. */

import { errAsync, okAsync, ResultAsync } from "neverthrow";
import type { StorageAdapter, StorageError } from "~/storage/types";
import { exportWorld, type WorldImportError } from "~/storage/world-file";
import { describeStorageError } from "./environment";

export interface WorldFile {
  /**
   * Why this tab can't open the import page, or null if it can: a
   * demo world, which lives in memory.
   */
  readonly importBlocked: "demo" | null;
  /**
   * The world as world-file JSON, with the name to save it under, once
   * every open document is saved. `history` adds the changes of every
   * version, which can hold text the writer has deleted.
   */
  export(options: {
    readonly history: boolean;
  }): ResultAsync<{ name: string; text: string }, WorldFileExportError>;
  /** Opens the import page, leaving the live app. */
  openImport(): void;
}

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
  readonly readOnly: boolean;
  /** The demo world, kept in memory: there is nothing to import into. */
  readonly demo?: boolean;
  /** The world's name, when it has one (`Environment.worldName`). */
  readonly worldName: string | null | (() => string | null);
  /** Saved before an export reads the world. */
  readonly saves: PendingSaves;
  /** Loads the import page (`?import`). */
  readonly openImport: () => void;
  readonly now?: () => Date;
}

export function createWorldFile(options: WorldFileOptions): WorldFile {
  const { storage, worldName, saves } = options;
  const now = options.now ?? (() => new Date());
  /** Saves every open document; Err if one still has unsaved changes. */
  const saveAll = () =>
    ResultAsync.fromSafePromise(saves.flushAll()).andThen(() =>
      saves.hasUnsavedChanges()
        ? errAsync({ kind: "unsaved_documents" as const })
        : okAsync(undefined),
    );
  const importBlocked = options.demo ? "demo" : null;
  return {
    importBlocked,
    export: ({ history }) =>
      saveAll()
        .andThen(() => exportWorld(storage, { history }))
        .map((text) => ({
          name: worldFileName(
            typeof worldName === "function" ? worldName() : worldName,
            now(),
          ),
          text,
        })),
    openImport: () => {
      if (importBlocked === null) options.openImport();
    },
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
export function describeImportError(error: WorldImportError): string {
  switch (error.kind) {
    case "store_not_empty":
      return "Not imported: the destination already contains records. Your worlds are unchanged. Choose the file again to create a fresh world.";
    case "invalid_world_file":
      return `Not imported: this isn't a world file Demiurge can read (${error.path}: ${error.reason}).`;
    case "unsupported_world_version":
      return `Not imported: the file is from a newer version of Demiurge (format version ${String(error.version)}).`;
    default:
      return `Not imported: ${describeStorageError(error)}`;
  }
}
