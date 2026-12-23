/**
 * Undoing or restoring in a workspace with documents open. Each document the
 * change reaches is saved and held while it is undone, then shows the result
 * (`Workspace.writeOutside`).
 */
import type { ResultAsync } from "neverthrow";
import type { StorageAdapter } from "../storage/types";
import type { OutsideError, Workspace } from "../workspace/workspace";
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

const write = (
  workspace: Workspace,
  documents: ReadonlySet<string>,
  { ready, beforeCommit }: OpenUndoOptions,
  command: (hooks: UndoHooks) => ResultAsync<Undone, UndoError>,
): ResultAsync<Undone, OpenUndoError> =>
  workspace.writeOutside<Undone, OpenUndoError>({
    documents,
    ...(ready ? { ready } : {}),
    write: (held) =>
      command({ held, ...(beforeCommit ? { beforeCommit } : {}) }).map(
        (value) => ({ value, written: value.written }),
      ),
  });
