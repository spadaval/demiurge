import type { ResultAsync } from "neverthrow";
import type { StorageError, WorldRecords } from "./types";

/** A newer write invalidated a prepared checkpoint or checkout. */
export class RevisionConflict extends Error {
  constructor() {
    super(
      "The world changed during this operation. Refresh Versions and try again.",
    );
  }
}

/** A draft keeps its identity when it is renamed, revised or proposed. */
export interface Draft {
  id: string;
  name: string;
  head: string;
  base: string;
  proposal?: string;
  accepted?: string;
  archived?: boolean;
}

export interface Catalog {
  active: string;
  drafts: Draft[];
}

export interface Operation {
  id: string;
  parent: string;
  at: number;
  text: string;
  catalog: Catalog;
}

export interface RevisionState {
  /** Changes with every ordinary storage transaction, including deletes. */
  working: string;
  /** Last working state captured by the active draft. */
  captured: string | null;
  /** Compare-and-swap token for ALL ref updates. */
  version: string;
  catalog: Catalog;
}

/** What the writer did in Versions to replace the working copy. */
export type CheckoutKind =
  | "switch"
  | "adopt"
  | "restore"
  /** Restoring an Activity entry: every version as it was then. */
  | "operation";

export interface RevisionStorage {
  state(): ResultAsync<RevisionState, StorageError>;
  operation(id: string): ResultAsync<Operation | undefined, StorageError>;
  object(path: string): ResultAsync<Uint8Array | undefined, StorageError>;
  objects(): ResultAsync<Map<string, Uint8Array>, StorageError>;
  /** Publish objects and refs together. Checkout runs before the workspace opens. */
  publish(
    expected: RevisionState,
    next: Catalog,
    files: ReadonlyMap<string, Uint8Array>,
    label: string | null,
    checkout?: { readonly kind: CheckoutKind; readonly records: WorldRecords },
  ): ResultAsync<RevisionState, StorageError>;
  close(): void;
}
