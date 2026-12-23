import { type Result, ResultAsync } from "neverthrow";
import type { PendingSaves } from "~/app/world-file";
import type {
  Catalog,
  Draft,
  Operation,
  RevisionState,
  RevisionStorage,
} from "~/storage/revisions";
import { RevisionConflict } from "~/storage/revisions";
import type {
  StorageAdapter,
  StorageError,
  WorldRecords,
} from "~/storage/types";
import {
  commitTree,
  documentTree,
  gitFiles,
  type Revision,
  readWorld,
  revision,
  sameWork,
} from "./git";

export interface HistoryError {
  kind: "history" | "concurrent";
  message: string;
}
export function attempt<T>(
  work: () => Promise<T>,
): ResultAsync<T, HistoryError> {
  return ResultAsync.fromPromise(
    work(),
    (e): HistoryError => ({
      kind: e instanceof RevisionConflict ? "concurrent" : "history",
      message: e instanceof Error ? e.message : String(e),
    }),
  );
}
export function checked<T>(result: Result<T, StorageError>): T {
  if (
    result.isErr() &&
    result.error.kind === "failure" &&
    result.error.cause instanceof RevisionConflict
  )
    throw result.error.cause;
  if (result.isErr())
    throw new Error(
      result.error.kind === "failure"
        ? result.error.message
        : "World storage unavailable",
    );
  return result.value;
}
export function draft(catalog: Catalog, id = catalog.active) {
  const value = catalog.drafts.find((d) => d.id === id);
  if (!value) throw new Error("Version no longer exists");
  return value;
}

export type Change =
  | { kind: "fork"; name: string; from: string }
  | { kind: "propose"; id: string; text: string }
  | { kind: "withdraw"; id: string }
  | { kind: "archive"; id: string }
  | { kind: "rename"; id: string; name: string };
export type Checkout =
  | { kind: "switch"; id: string }
  | { kind: "adopt"; id: string }
  | { kind: "restore"; oid: string }
  | { kind: "operation"; id: string };
export interface Ticket {
  version: string;
  working: string;
  action: Checkout;
}

function clean(state: RevisionState) {
  if (state.captured !== state.working)
    throw new Error(
      "There are newer edits. Refresh Versions before continuing.",
    );
}
function label(text: string) {
  const value = text.trim().replace(/\p{Cc}+/gu, " ");
  if (!value || value.length > 200)
    throw new Error("Enter between 1 and 200 characters.");
  return value;
}

/** Commands stage changes against a single immutable view. The IDB transaction
 * compares both the operation head and the working-copy token at publication. */
export class Repository {
  constructor(
    readonly store: RevisionStorage,
    private readonly storage: StorageAdapter,
    private readonly saves: PendingSaves,
  ) {}

  /** Automatic callers recheck eligibility across reads and immediately before
   * publication. Manual checkpoints retain their existing flush semantics. */
  checkpoint(message?: string, eligible?: () => boolean) {
    return attempt(async () => {
      const guard = () => {
        if (eligible && !eligible()) throw new RevisionConflict();
      };
      guard();
      const milestone = message === undefined ? undefined : label(message);
      await this.saves.flushAll();
      guard();
      if (this.saves.hasUnsavedChanges())
        throw new Error(
          "Save your outstanding changes before making a checkpoint.",
        );
      const state = checked(await this.store.state());
      guard();
      if (!milestone && state.working === state.captured) return state;
      const records = checked(await this.storage.dump());
      guard();
      const catalog = structuredClone(state.catalog);
      const current = catalog.drafts.length ? draft(catalog) : undefined;
      const git = gitFiles(undefined, this.store);
      const parent = current ? await revision(git, current.head) : undefined;
      const tree = await documentTree(git, records, parent?.root);
      guard();
      if (!milestone && parent?.root === tree)
        return checked(
          await this.store.publish(state, catalog, new Map(), null),
        );
      const title = milestone
        ? milestone
        : current
          ? "Automatic checkpoint"
          : "First checkpoint";
      const head = await commitTree(
        git,
        tree,
        parent ? [parent.id] : [],
        title,
        Date.now(),
      );
      if (current) current.head = head;
      else catalog.drafts.push({ id: "main", name: "Main", base: head, head });
      guard();
      return checked(
        await this.store.publish(state, catalog, git.files, title),
      );
    });
  }

  change(state: RevisionState, change: Change) {
    return attempt(async () => {
      clean(state);
      const catalog = structuredClone(state.catalog);
      let text: string;
      if (change.kind === "fork") {
        await revision(gitFiles(undefined, this.store), change.from);
        const name = change.name.trim()
          ? label(change.name)
          : `Version ${catalog.drafts.length}`;
        const branch: Draft = {
          id: crypto.randomUUID(),
          name,
          head: change.from,
          base: change.from,
        };
        catalog.drafts.push(branch);
        text = `Created ${name}`;
      } else {
        const target = draft(catalog, change.id);
        if (target.id === "main")
          throw new Error("Main cannot be renamed, proposed or archived.");
        if (change.kind === "archive") {
          if (target.id === catalog.active)
            throw new Error("Switch versions before archiving this one.");
          target.archived = !target.archived;
          text = `${target.archived ? "Archived" : "Reopened"} ${target.name}`;
        } else if (change.kind === "rename") {
          target.name = label(change.name);
          text = `Renamed version to ${target.name}`;
        } else {
          if (change.kind === "propose") target.proposal = label(change.text);
          else {
            if (!target.proposal)
              throw new Error("There is no proposal to withdraw.");
            delete target.proposal;
          }
          delete target.accepted;
          text = `${target.proposal ? "Proposed" : "Withdrew"} ${target.name}`;
        }
      }
      return checked(await this.store.publish(state, catalog, new Map(), text));
    });
  }

  log(head: string, limit = 50) {
    return attempt(async () => {
      const git = gitFiles(undefined, this.store);
      const result: Revision[] = [];
      let oid: string | undefined = head;
      while (oid && result.length < limit) {
        const entry: Revision = await revision(git, oid);
        result.push(entry);
        oid = entry.parent;
      }
      return result;
    });
  }

  operations(id: string, limit = 30) {
    return attempt(async () => {
      const result: Operation[] = [];
      while (id !== "initial" && result.length < limit) {
        const op = checked(await this.store.operation(id));
        if (!op) throw new Error("Missing operation");
        result.push(op);
        id = op.parent;
      }
      return result;
    });
  }

  sameWork(a: string, b: string) {
    return attempt(() => sameWork(gitFiles(undefined, this.store), a, b));
  }
  read(oid: string) {
    return attempt(() => readWorld(gitFiles(undefined, this.store), oid));
  }

  /** Called on a fresh page, under the writer lock, before any editor,
   * autosave or agent is alive. A failed checkout cannot replace any data. */
  checkout(ticket: Ticket) {
    return attempt(async () => {
      const state = checked(await this.store.state());
      clean(state);
      if (ticket.version !== state.version || ticket.working !== state.working)
        throw new Error(
          "The world changed since review. Reopen Versions to compare again.",
        );
      const action = ticket.action;
      let catalog = structuredClone(state.catalog);
      const active = draft(catalog);
      const git = gitFiles(undefined, this.store);
      let text: string;
      switch (action.kind) {
        case "switch": {
          const next = draft(catalog, action.id);
          if (next.archived)
            throw new Error("Reopen the archived version first.");
          catalog.active = next.id;
          text = `Switched to ${next.name}`;
          break;
        }
        case "adopt": {
          const source = draft(catalog, action.id);
          if (
            active.id !== "main" ||
            !source.proposal ||
            source.archived ||
            !(await sameWork(git, source.base, active.head)) ||
            (await sameWork(git, source.head, source.base))
          )
            throw new Error(
              "Main has moved or the proposal is no longer available. Compare the two versions instead.",
            );
          text = `Adopted ${source.name}`;
          // Preserve the opening snapshots of both working copies. IDs are
          // monotonically allocated by the same IDB store across checkouts.
          const main = await readWorld(git, active.head);
          const offered = await readWorld(git, source.head);
          const byId = new Map(
            main.snapshots.map((record) => [record.id, record]),
          );
          for (const record of offered.snapshots) {
            const previous = byId.get(record.id);
            if (previous && JSON.stringify(previous) !== JSON.stringify(record))
              throw new Error(
                "Snapshot identities conflict. Keep this version separate.",
              );
            byId.set(record.id, record);
          }
          const tree = await documentTree(
            git,
            { ...offered, snapshots: [...byId.values()] },
            source.head,
          );
          active.head = await commitTree(
            git,
            tree,
            [active.head, source.head],
            text,
            Date.now(),
          );
          source.accepted = source.head;
          source.base = source.head;
          delete source.proposal;
          break;
        }
        case "restore": {
          const old = await revision(git, action.oid);
          text = `Restored ${old.message.slice(0, 120)}`;
          active.head = await commitTree(
            git,
            old.root,
            [active.head],
            text,
            Date.now(),
          );
          break;
        }
        case "operation": {
          const op = checked(await this.store.operation(action.id));
          if (!op) throw new Error("Missing operation");
          catalog = op.catalog;
          text = `Restored state after “${op.text.slice(0, 120)}”`;
          break;
        }
        default:
          throw new Error("Unknown history operation");
      }
      const records: WorldRecords = await readWorld(git, draft(catalog).head);
      return checked(
        await this.store.publish(state, catalog, git.files, text, {
          kind: action.kind,
          records,
        }),
      );
    });
  }
}
