/**
 * Trash's views (decision 4 of mission `worldcrafter-ncx2`): the Trash
 * sheet, the Move to Trash action pages carry, the notice that offers to
 * undo a removal, and what a stale link to removed writing shows. None of
 * them opens removed prose: the sheet lists identity, kind, title and
 * whether Restore can run here.
 */

import { Link } from "@tanstack/react-router";
import { Undo2 } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { formatRef } from "~/story/refs";
import type { Story } from "~/story/story";
import { treeName } from "~/trees/path";
import type { ArticleSubject } from "./article-drafts";
import { type DeletedDocument, loadDeleted } from "./document-history";
import type { DraftKey } from "./draft-key";
import { describeCommandError, describeStorageError } from "./environment";
import { useServices, useStore } from "./hooks";
import { useMenu } from "./menu";
import { useDocumentName } from "./names";
import { historyTab, tabRoute, treeTab } from "./tab-routes";
import type {
  RemovalBlocker,
  RemovalProblem,
  TrashEntry,
  TrashIdentity,
} from "./trash";

/** A link to restored writing, where it opens by its identity. */
function OpenRestored({
  story,
  target,
}: {
  story: Story | null;
  target: TrashIdentity;
}) {
  const { kind, id } = target;
  const documentId =
    kind === "document"
      ? id
      : kind === "scene"
        ? story?.scenes.find((s) => s.id === id)?.documentId
        : undefined;
  if (kind === "document" || documentId !== undefined)
    return (
      <Link
        to="/doc/$documentId"
        params={{ documentId: documentId ?? id }}
        className="ref"
      >
        Open it
      </Link>
    );
  return (
    <Link to="/world" search={{ at: formatRef({ kind, id }) }} className="ref">
      Open it
    </Link>
  );
}

/** What a row of Trash shows, whether writing or a story tree. */
interface TrashItem {
  readonly key: string;
  readonly title: string;
  readonly kind: string;
  /** Where Restore puts it back. */
  readonly place: string;
  readonly note: string | null;
  /** Its prose, when that is here: its history can be read. */
  readonly documentId?: string | undefined;
  readonly restorable: boolean;
  readonly pending: boolean;
  /** Resolves to what was said about it. */
  readonly restore: () => Promise<Outcome>;
}

interface Outcome {
  readonly kind: "done" | "error";
  readonly text: string;
  /** Opens what came back. */
  readonly open?: ReactNode;
}

/** The Trash sheet: what was removed, and Restore for each. */
export function TrashPage() {
  const { trash, bible, workspace, trees } = useServices();
  const storyTrees = useStore(trees.state);
  const titleId = useId();
  const view = useStore(trash.view);
  const reading = useStore(bible.state);
  const documents = useStore(workspace.documents);
  const restoring = useStore(trash.restoring);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [tree, setTree] = useState<string | null>(null);
  const outcomeRef = useRef<HTMLDivElement>(null);
  // Each read of the bible or the document list is a moment to list again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the stores mark a change in what Trash holds
  useEffect(() => {
    void trash.refresh();
  }, [trash, reading, documents]);
  // The row is gone: keep keyboard focus on what was said about it.
  useEffect(() => {
    if (outcome?.kind !== "done") return;
    const active = document.activeElement;
    if (!active || active === document.body || !active.isConnected)
      outcomeRef.current?.focus();
  }, [outcome]);
  const written = (entry: TrashEntry): TrashItem => ({
    key: entry.key,
    title: entry.title,
    kind: entry.kindLabel,
    place: entry.place,
    note: entry.note,
    documentId: entry.documentId,
    restorable: entry.restorable,
    pending: restoring.has(entry.key),
    restore: async () => {
      const result = await trash.restore(entry.target);
      if (!result.ok)
        return {
          kind: "error",
          text: `“${entry.title}” was not restored. ${result.message}`,
        };
      const state = bible.state.get();
      return {
        kind: "done",
        text: result.already
          ? `“${entry.title}” was already restored.`
          : `Restored “${entry.title}”.`,
        open: (
          <OpenRestored
            story={state.kind === "ready" ? state.story : null}
            target={entry.target}
          />
        ),
      };
    },
  });
  const grown =
    storyTrees.kind === "ready"
      ? storyTrees.trees.trees
          .filter((each) => each.removed)
          .map((each): TrashItem => {
            const title = treeName(each);
            return {
              key: `tree:${each.id}`,
              title,
              kind: "Story tree",
              place: "",
              note: null,
              restorable: true,
              pending: tree === each.id,
              restore: async () => {
                setTree(each.id);
                const problem = await trees.restore(each.id);
                setTree(null);
                return problem === null
                  ? {
                      kind: "done",
                      text: `Restored “${title}”.`,
                      open: (
                        <Link {...tabRoute(treeTab(each.id))} className="ref">
                          Open it
                        </Link>
                      ),
                    }
                  : {
                      kind: "error",
                      text: `“${title}” was not restored. ${problem}`,
                    };
              },
            };
          })
      : [];
  // Nothing in Trash records when it was removed, so names set the order.
  const items = [
    ...(view.kind === "ready" ? view.entries.map(written) : []),
    ...grown,
  ].sort(
    (a, b) => a.title.localeCompare(b.title) || a.key.localeCompare(b.key),
  );
  return (
    <article className="page-sheet trash-sheet" aria-labelledby={titleId}>
      <header className="page-head">
        <h1 className="page-title" id={titleId}>
          Trash
        </h1>
        {items.length > 0 && (
          <p className="page-meta">
            {items.length} {items.length === 1 ? "item" : "items"}
          </p>
        )}
      </header>
      {outcome && (
        <div
          className={
            outcome.kind === "error"
              ? "trash-outcome save-problem"
              : "trash-outcome"
          }
          role={outcome.kind === "error" ? "alert" : "status"}
          tabIndex={-1}
          ref={outcomeRef}
        >
          {outcome.text} {outcome.open}
        </div>
      )}
      {view.kind === "loading" && (
        <output className="empty">Reading Trash…</output>
      )}
      {view.kind === "error" && (
        <p className="save-problem trash-problem" role="alert">
          {view.message}{" "}
          <button
            type="button"
            className="text-action"
            onClick={() => void trash.refresh()}
          >
            Try again
          </button>
        </p>
      )}
      {view.kind === "ready" && items.length === 0 && (
        <p className="empty">
          Nothing here. What you move to Trash waits until you restore it.
        </p>
      )}
      {items.length > 0 && (
        <>
          {workspace.readOnly && (
            <p className="page-note">
              This tab is read-only. Restore from the tab that holds this world.
            </p>
          )}
          <ul className="rows trash-list" aria-label="Removed writing">
            {items.map((item) => (
              <TrashRow
                key={item.key}
                item={item}
                writable={!workspace.readOnly}
                onOutcome={setOutcome}
              />
            ))}
          </ul>
        </>
      )}
      <DeletedWriting />
    </article>
  );
}

function HistoryLink({
  documentId,
  title,
}: {
  documentId: string;
  title: string;
}) {
  return (
    <span className="trash-history">
      <Link
        {...tabRoute(historyTab(documentId))}
        className="button button-ghost button-small"
        aria-label={`History of ${title}`}
      >
        History
      </Link>
    </span>
  );
}

/**
 * Documents that are gone, which only the change log still knows. Reading it
 * takes a while in a long history, so they come after the rest.
 */
function DeletedWriting() {
  const { bible, workspace } = useServices();
  const documents = useStore(workspace.documents);
  const nameOf = useDocumentName();
  const [found, setFound] = useState<readonly DeletedDocument[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();
  // biome-ignore lint/correctness/useExhaustiveDependencies: a changed list is when to look again
  useEffect(() => {
    let current = true;
    void loadDeleted(bible.storage).then((read) => {
      if (!current) return;
      if (read.isOk()) setFound(read.value);
      setProblem(read.isErr() ? describeStorageError(read.error) : null);
    });
    return () => {
      current = false;
    };
  }, [bible, documents]);
  if (problem)
    return (
      <p className="save-problem" role="alert">
        Deleted writing could not be read. {problem}
      </p>
    );
  if (found.length === 0) return null;
  return (
    <section aria-labelledby={id} className="trash-deleted">
      <h2 id={id} className="section-title">
        Deleted writing
      </h2>
      <p className="page-note">
        Gone from this world. What it said can still be read and copied from its
        history.
      </p>
      <ul className="rows">
        {found.map(({ id, title, at }) => {
          // A scene or an article can outlast its prose, and still names it.
          const name = nameOf(id) || title || "Untitled";
          return (
            <li className="row" key={id}>
              <div className="object-name">
                <span className="trash-title">{name}</span>
                <p>Deleted {DELETED.format(at)}</p>
              </div>
              <HistoryLink documentId={id} title={name} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const DELETED = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

function TrashRow({
  item,
  writable,
  onOutcome,
}: {
  item: TrashItem;
  writable: boolean;
  onOutcome: (outcome: Outcome) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const noteId = useId();
  const menu = useMenu();
  const blocked = !item.restorable || !writable;
  const run = async () => {
    if (item.pending || blocked) return;
    const outcome = await item.restore();
    onOutcome(outcome);
    if (outcome.kind === "error") button.current?.focus();
  };
  const context = menu.context(item.title, () => [
    { label: "Restore", icon: Undo2, disabled: blocked, run: () => void run() },
  ]);
  return (
    <li className="row trash-row" {...context}>
      <div className="object-name">
        <span className="trash-title">{item.title}</span>
        <p>
          <span className="trash-kind">{item.kind}</span>
          {item.place && ` · ${item.place}`}
        </p>
        {item.note && (
          <p className="trash-note" id={noteId}>
            {item.note}
          </p>
        )}
      </div>
      {item.documentId !== undefined && (
        <HistoryLink documentId={item.documentId} title={item.title} />
      )}
      <button
        type="button"
        className="button button-ghost button-small trash-restore"
        ref={button}
        aria-label={`Restore ${item.title}`}
        aria-describedby={item.note ? noteId : undefined}
        disabled={blocked}
        // Not disabled while it runs: that would drop keyboard focus.
        aria-disabled={item.pending || undefined}
        onClick={() => void run()}
      >
        {item.pending ? "Restoring…" : "Restore"}
      </button>
      {menu.node}
    </li>
  );
}

/** Drafts can be edited from another pane or outlive the originating tab.
 * Keep the refusal and its actions tied to the live draft. */
function SummaryBlocker({
  subject,
  onSettled,
}: {
  subject: ArticleSubject;
  onSettled: () => void;
}) {
  const { articles } = useServices();
  const draft = articles.summary(subject);
  const { dirty, saving, problem } = useStore(draft.state);
  if (!dirty && !saving) return null;
  return (
    <>
      <p className="save-problem" role={saving ? "status" : "alert"}>
        {saving
          ? "Saving summary…"
          : problem
            ? `Not moved. Summary not saved. ${problem} Save again or discard the summary.`
            : "Not moved. Save or discard its unfinished summary first."}
      </p>
      <button
        type="button"
        className="button button-small"
        aria-disabled={saving || undefined}
        onClick={() => {
          if (saving) return;
          void articles.saveSummary(subject).then(() => {
            if (!draft.state.get().dirty) onSettled();
          });
        }}
      >
        {saving ? "Saving…" : "Save summary"}
      </button>
      <button
        type="button"
        className="button button-small"
        disabled={saving}
        onClick={() => {
          draft.discard();
          onSettled();
        }}
      >
        Discard summary
      </button>
    </>
  );
}

function TitleBlocker({
  draftKey,
  onSettled,
}: {
  draftKey: DraftKey;
  onSettled: () => void;
}) {
  const { titleDrafts } = useServices();
  const draft = titleDrafts.of(draftKey);
  const { problem } = useStore(draft.state);
  if (!draft.hasPending()) return null;
  return (
    <>
      <p className="save-problem" role="alert">
        Not moved. {problem && describeCommandError(problem)} Save or discard
        its edited title first.
      </p>
      <button
        type="button"
        className="button button-small"
        onClick={() => {
          draft.discard();
          onSettled();
        }}
      >
        Discard edited title
      </button>
    </>
  );
}

/**
 * The confirmation of a removal to Trash: cancellable, retried after a
 * refusal, with what blocks it settled in place. Focus stays on its button
 * while the removal runs and after a refusal, which rolled everything back.
 */
export function TrashConfirm({
  target,
  name,
  refused = null,
  onCancel,
  onRemoved,
}: {
  target: TrashIdentity;
  name: string;
  /** What already kept it from moving, when a menu tried first. */
  refused?: RemovalProblem | null;
  onCancel(): void;
  onRemoved(): void;
}) {
  const { trash, articles } = useServices();
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<RemovalProblem | null>(refused);
  const confirm = useRef<HTMLButtonElement>(null);
  const labelId = useId();
  useEffect(() => confirm.current?.focus(), []);
  const focusRetry = () => {
    const active = document.activeElement;
    const button = confirm.current;
    if (
      !active ||
      active === document.body ||
      !active.isConnected ||
      button?.closest("fieldset")?.contains(active)
    )
      button?.focus();
  };
  const run = async () => {
    if (
      pending ||
      problem?.blockers.some(
        (b) =>
          b.kind === "summary" &&
          articles.summary(b.subject).state.get().saving,
      )
    )
      return;
    setPending(true);
    const result = await trash.remove(target, name);
    setPending(false);
    if (result.ok) {
      onRemoved();
      return;
    }
    setProblem(result.problem);
    focusRetry();
  };
  return (
    <fieldset
      className="trash-confirm"
      aria-labelledby={labelId}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          if (!pending) onCancel();
        }
      }}
    >
      <p id={labelId}>Move “{name}” to Trash? You can restore it from there.</p>
      {problem && !problem.blockers.length && (
        <p className="save-problem" role="alert">
          Not moved. {problem.message}
        </p>
      )}
      <div className="trash-confirm-actions">
        {problem?.blockers.map((blocker) => {
          const key = blockerKey(blocker);
          return blocker.kind === "summary" ? (
            <SummaryBlocker
              key={key}
              subject={blocker.subject}
              onSettled={focusRetry}
            />
          ) : (
            <TitleBlocker
              key={key}
              draftKey={blocker.key}
              onSettled={focusRetry}
            />
          );
        })}
        <button
          type="button"
          className="button button-ghost"
          aria-disabled={pending || undefined}
          onClick={() => {
            if (!pending) onCancel();
          }}
        >
          Cancel
        </button>
        <button
          type="button"
          className="button button-danger-solid"
          ref={confirm}
          aria-label={
            problem
              ? `Try moving ${name} to Trash again`
              : `Move ${name} to Trash`
          }
          // Not disabled while it runs: that would drop keyboard focus.
          aria-disabled={pending || undefined}
          onClick={() => void run()}
        >
          {pending ? "Moving…" : problem ? "Try again" : "Move to Trash"}
        </button>
      </div>
    </fieldset>
  );
}

const blockerKey = (blocker: RemovalBlocker) =>
  blocker.kind === "summary"
    ? `summary:${formatRef(blocker.subject)}`
    : `title:${blocker.key}`;

/** What a page or link to writing in Trash shows instead of it. */
export function InTrash({ what }: { what: string }) {
  return (
    <div className="page-empty in-trash">
      <p>
        This {what} is in Trash.{" "}
        <Link to="/trash" className="ref">
          Open Trash
        </Link>
      </p>
    </div>
  );
}

/** Whether a removal to Trash holds any of these editor or field keys. */
export function useSuspended(keys: readonly DraftKey[]): boolean {
  const { trash } = useServices();
  const held = useStore(trash.suspended);
  return keys.some((key) => held.has(key));
}
