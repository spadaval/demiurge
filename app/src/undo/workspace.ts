/**
 * Undoing or restoring in a workspace with documents open. Each document the
 * change reaches is saved and held while it is undone, then shows the result
 * (`Workspace.writeOutside`).
 */
import type { ResultAsync } from "neverthrow";
import type { StorageAdapter } from "../storage/types";
import { type Conflict, settleConflict, type Text } from "../sync/conflicts";
import type { OutsideError, Workspace } from "../workspace/workspace";
import { bringChange, type ChangeOf } from "./bring";
import { type Merged, mergeVersion } from "./merge";
import type { StayedPart } from "./plan";
import {
  documentsOf,
  type Moment,
  putBack,
  restoreMoment,
  type UndoError,
  type UndoHooks,
  type Undone,
  undoChange,
} from "./undo";
import { makeMain, restoreWorld, type WorldMoment } from "./world";

export interface OpenUndoOptions extends Pick<UndoHooks, "beforeCommit"> {
  /** A reason these documents can't be written now, if there is one. */
  readonly ready?: (documents: ReadonlySet<string>) => string | null;
}

export type OpenUndoError =
  | Exclude<UndoError, { kind: "unheld" }>
  | OutsideError;

/** `undoChange`, with what is open saved first and shown after. */
export function undoInWorkspace(
  workspace: Workspace,
  storage: StorageAdapter,
  change: string,
  options: OpenUndoOptions = {},
): ResultAsync<Undone, OpenUndoError> {
  return documentsOf(storage, change)
    .mapErr((error) => error as OpenUndoError)
    .andThen((documents) =>
      write(workspace, documents, options, (hooks) =>
        undoChange(storage, change, hooks),
      ),
    );
}

/** `putBack`, the same way. */
export function putBackInWorkspace(
  workspace: Workspace,
  storage: StorageAdapter,
  change: string,
  stay: StayedPart,
  options: OpenUndoOptions = {},
): ResultAsync<Undone, OpenUndoError> {
  return write(
    workspace,
    new Set(stay.collection === "documents" ? [stay.key] : []),
    options,
    (hooks) => putBack(storage, change, stay, hooks),
  );
}

/** `restoreMoment`, the same way. */
export function restoreInWorkspace(
  workspace: Workspace,
  storage: StorageAdapter,
  moment: Moment,
  options: OpenUndoOptions = {},
): ResultAsync<Undone, OpenUndoError> {
  return write(workspace, new Set([moment.document]), options, (hooks) =>
    restoreMoment(storage, moment, hooks),
  );
}

/** `restoreWorld`, with every open document saved first and shown after. */
export function restoreWorldInWorkspace(
  workspace: Workspace,
  storage: StorageAdapter,
  moment: WorldMoment,
  options: OpenUndoOptions = {},
): ResultAsync<Undone, OpenUndoError> {
  return write(workspace, workspace.loaded.get(), options, (hooks) =>
    restoreWorld(storage, moment, hooks),
  );
}

/** `makeMain`, the same way, while Main is open. */
export function makeMainInWorkspace(
  workspace: Workspace,
  storage: StorageAdapter,
  id: string,
  options: OpenUndoOptions = {},
): ResultAsync<Undone, OpenUndoError> {
  return write(workspace, workspace.loaded.get(), options, (hooks) =>
    makeMain(storage, id, hooks),
  );
}

/** `mergeVersion`, the same way. */
export function mergeInWorkspace(
  workspace: Workspace,
  storage: StorageAdapter,
  id: string,
  options: OpenUndoOptions = {},
): ResultAsync<Merged, OpenUndoError> {
  return write(workspace, workspace.loaded.get(), options, (hooks) =>
    mergeVersion(storage, id, hooks),
  );
}

/** `bringChange`, the same way. */
export function bringInWorkspace(
  workspace: Workspace,
  storage: StorageAdapter,
  from: ChangeOf,
  options: OpenUndoOptions = {},
): ResultAsync<Merged, OpenUndoError> {
  return write(workspace, workspace.loaded.get(), options, (hooks) =>
    bringChange(storage, from, hooks),
  );
}

/** `settleConflict`, the same way. */
export function settleInWorkspace(
  workspace: Workspace,
  storage: StorageAdapter,
  conflict: Conflict,
  text: Text | null,
  options: OpenUndoOptions = {},
): ResultAsync<Undone, OpenUndoError> {
  return write(
    workspace,
    new Set(conflict.collection === "documents" ? [conflict.key] : []),
    options,
    (hooks) => settleConflict(storage, conflict, text, hooks),
  );
}

const write = <Done extends Undone>(
  workspace: Workspace,
  documents: ReadonlySet<string>,
  { ready, beforeCommit }: OpenUndoOptions,
  command: (hooks: UndoHooks) => ResultAsync<Done, UndoError>,
): ResultAsync<Done, OpenUndoError> =>
  workspace.writeOutside<Done, OpenUndoError>({
    documents,
    ...(ready ? { ready } : {}),
    write: (held) =>
      command({ held, ...(beforeCommit ? { beforeCommit } : {}) }).map(
        (value) => ({ value, written: value.written }),
      ),
  });
