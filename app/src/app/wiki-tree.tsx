import { activeStory } from "~/story/trash";
/**
 * The World Wiki's folder tree in the sidebar's World section (DESIGN.md,
 * Sidebar, "World"): folders in their order, each with its articles, and articles in
 * no folder at the top, as `wikiTree` gives them. The writer adds, renames,
 * moves and deletes folders and articles here.
 *
 * Every change is a story command through the bible (`bible.execute`; an
 * article's removal through `bible.edit`, which reports what else went), and
 * the tree shows only what the stored bible holds: nothing is changed on
 * screen before the write lands, so a failed write leaves the tree as stored
 * and says why.
 */

import {
  Link,
  useNavigate,
  useRouterState,
  useSearch,
} from "@tanstack/react-router";
import { nanoid } from "platejs";
import {
  type CSSProperties,
  type FormEvent,
  type HTMLAttributes,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { StoryCommand } from "~/story/commands";
import { formatRef } from "~/story/refs";
import type { StoryStoreError } from "~/story/store";
import {
  type Ref,
  refExists,
  type Story,
  type WikiFolder,
} from "~/story/story";
import {
  type ArticleKind,
  defaultFolder,
  type WikiArticle,
  type WikiTreeFolder,
  wikiTree,
} from "~/story/wiki";
import { useReloadGuard } from "~/workspace/reload-guard";
import { Chevron } from "./chevron";
import { useRowDrag } from "./drag";
import { describeStorageError } from "./environment";
import { useServices, useStore } from "./hooks";
import { folderTab, useActiveTab } from "./tab-routes";

/** The kinds a new article can have, in the order `+ Article` offers them. */
export const ARTICLE_KINDS: readonly { kind: ArticleKind; label: string }[] = [
  { kind: "person", label: "Person" },
  { kind: "organization", label: "Organization" },
  { kind: "place", label: "Place" },
  { kind: "culture", label: "Culture" },
  { kind: "magic_system", label: "Magic system" },
  { kind: "technology", label: "Technology" },
  { kind: "natural_law", label: "Natural law" },
  { kind: "species", label: "Species" },
  { kind: "object", label: "Object" },
  { kind: "note", label: "Note" },
];

/** A row the writer acts on: a folder, or an article by its ref. */
type Target =
  | { kind: "folder"; folder: WikiFolder }
  | { kind: "article"; ref: Ref; name: string };

type Draft = {
  kind: "create";
  inside: string | null;
  name: string;
  article: ArticleKind;
  // Undefined follows the type until the writer specifies a destination.
  destination: string | null | undefined;
};

type Mode =
  | Draft
  | { kind: "actions" | "rename" | "move" | "delete"; target: Target };

/** What the last action came to, shown above the tree until dismissed. */
type Outcome = { kind: "done" | "error"; text: string; lines?: string[] };

const targetKey = (target: Target) =>
  target.kind === "folder"
    ? `folder:${target.folder.id}`
    : `article:${formatRef(target.ref)}`;

export function articleRef(article: WikiArticle): Ref {
  return { kind: article.kind, id: article.record.id };
}

type Destination = {
  folder: WikiFolder;
  path: string;
  ancestors: string[];
};

export function flatFolders(
  folders: readonly WikiTreeFolder[],
  ancestors: string[] = [],
  prefix = "",
): Destination[] {
  return folders.flatMap(({ folder, folders }) => {
    const path = prefix + folder.name;
    return [
      { folder, path, ancestors },
      ...flatFolders(folders, [...ancestors, folder.id], `${path} / `),
    ];
  });
}

export function suggestedKind(
  story: Story,
  folders: Destination[],
  inside: string,
): ArticleKind {
  const ancestors =
    folders.find((f) => f.folder.id === inside)?.ancestors ?? [];
  for (const id of [inside, ...ancestors.slice().reverse()]) {
    const explicit = story.folders.find((f) => f.id === id)?.defaultKind;
    if (explicit) return explicit;
    const match = ARTICLE_KINDS.find(
      (k) => defaultFolder(story, k.kind) === id,
    );
    if (match) return match.kind;
  }
  return "note";
}

function targetName(target: Target) {
  return target.kind === "folder" ? target.folder.name : target.name;
}

function parentOf(target: Target, story: Story) {
  return target.kind === "folder"
    ? target.folder.parentId
    : articleFolder(story, target.ref);
}

function canMove(target: Target, to: Destination | null, story: Story) {
  if (parentOf(target, story) === (to?.folder.id ?? null)) return false;
  return (
    target.kind !== "folder" ||
    !to ||
    (target.folder.id !== to.folder.id &&
      !to.ancestors.includes(target.folder.id))
  );
}

function describeError(error: StoryStoreError): string {
  switch (error.kind) {
    case "failure":
    case "read_only":
    case "not_found":
      return `Not saved. ${describeStorageError(error)}`;
    default:
      return `Not changed: ${error.message.replace(/\.?$/, ".")}`;
  }
}

export function WikiTree({
  children,
}: {
  children(body: ReactNode): ReactNode;
}) {
  const { bible, workspace, sidebar, folders: folderPages } = useServices();
  const state = useStore(bible.state);
  const folderCreation = useStore(folderPages.creation);
  const story = state.kind === "ready" ? activeStory(state.story) : null;
  const tree = useMemo(() => (story ? wikiTree(story) : null), [story]);
  const navigate = useNavigate();
  const [dragging, setDragging] = useState<Target | null>(null);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [mode, setMode] = useState<Mode | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [pending, setPending] = useState(false);
  const writable = !workspace.readOnly && story !== null;
  const folders = useMemo(
    () => (tree ? flatFolders(tree.folders) : []),
    [tree],
  );
  const wiki = useRef<HTMLFieldSetElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  // Requests made on a sheet can open a drawer that covers the invoking
  // button. On cancel, focus the corresponding row inside that drawer.
  const requestedFrom = useRef<string | null>(null);
  const draft = mode?.kind === "create" ? mode : null;
  useReloadGuard(
    draft?.name ? "Save or cancel the new Wiki item before reloading." : null,
  );

  useEffect(() => {
    if (outcome?.kind === "error")
      wiki.current
        ?.querySelector(".wiki-outcome")
        ?.scrollIntoView({ block: "nearest" });
  }, [outcome]);

  // A command can finish before the bible has read its writes back from
  // IndexedDB. Focus the row in the refreshed tree, never its old location.
  const [focus, setFocus] = useState<{
    key: string;
    before: Story | null;
  } | null>(null);
  useEffect(() => {
    if (!focus || mode || focus.before === story) return;
    const row = Array.from(
      wiki.current?.querySelectorAll<HTMLElement>("[data-wiki-key]") ?? [],
    ).find((el) => el.dataset.wikiKey === focus.key);
    const opener =
      focus.key === "trigger" && trigger.current?.isConnected
        ? trigger.current
        : null;
    (
      row ??
      opener ??
      wiki.current?.querySelector<HTMLButtonElement>(".wiki-toolbar button")
    )?.focus();
    setFocus(null);
  }, [focus, mode, story]);

  function change(next: Mode | null) {
    setOutcome(null);
    if (!mode || mode.kind === "actions") {
      if (
        next &&
        document.activeElement instanceof HTMLElement &&
        !document.activeElement.closest(".wiki-tools")
      )
        trigger.current = document.activeElement;
    }
    if (next) requestedFrom.current = null;
    setFocus(
      next ? null : { key: requestedFrom.current ?? "trigger", before: null },
    );
    setMode(next);
  }

  function create(article: boolean, inside: string | null) {
    if (!story) return;
    if (!article) {
      change(null);
      void folderPages.create(inside);
      return;
    }
    const type =
      inside === null ? "person" : suggestedKind(story, folders, inside);
    change({
      kind: "create",
      inside,
      name: "",
      article: type,
      destination: inside === null && article ? undefined : inside,
    });
  }

  // Home also unfolds the section. Keep an unfinished name on a repeat request.
  const { newArticle, newArticleIn, folderAction } = useStore(sidebar);
  const seen = useRef(newArticle);
  useEffect(() => {
    if (newArticle === seen.current || !writable || !story || pending) return;
    seen.current = newArticle;
    setFocus(null);
    if (mode && mode.kind !== "actions") {
      wiki.current
        ?.querySelector<HTMLElement>(".wiki-form :is(input,select,button)")
        ?.focus();
    } else {
      setOutcome(null);
      requestedFrom.current =
        newArticleIn === null ? "toolbar" : `folder:${newArticleIn}`;
      trigger.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      setMode({
        kind: "create",
        article:
          newArticleIn === null
            ? "person"
            : suggestedKind(story, folders, newArticleIn),
        destination: newArticleIn === null ? undefined : newArticleIn,
        inside: newArticleIn,
        name: "",
      });
    }
  }, [newArticle, newArticleIn, writable, pending, mode, story, folders]);

  // Sync can remove the row being edited. Don't strand a hidden form that
  // locks every other action. Keep an unfinished name for a new destination.
  useEffect(() => {
    if (!story || !mode || pending) return;
    if (mode.kind === "create") {
      const id = mode.destination;
      if (id != null && !folders.some((f) => f.folder.id === id)) {
        setMode({ ...mode, inside: null, destination: null });
        setOutcome({
          kind: "error",
          text: "The folder was removed. Choose where to save.",
        });
      }
      return;
    }
    const target = mode.target;
    if (
      target.kind === "folder"
        ? !folders.some((f) => f.folder.id === target.folder.id)
        : !refExists(story, target.ref)
    ) {
      setMode(null);
    }
  }, [story, folders, mode, pending]);

  const reveal = useCallback(
    (id: string | null) => {
      const to = folders.find((f) => f.folder.id === id);
      if (!to) return;
      setFolded((old) => {
        const next = new Set(old);
        for (const parent of [...to.ancestors, to.folder.id])
          next.delete(parent);
        return next;
      });
    },
    [folders],
  );

  const seenFolderAction = useRef(folderAction);
  useEffect(() => {
    if (
      !folderAction ||
      folderAction === seenFolderAction.current ||
      !story ||
      pending
    )
      return;
    seenFolderAction.current = folderAction;
    const folder = story.folders.find((f) => f.id === folderAction.id);
    if (!folder) return;
    reveal(folder.id);
    if (mode && mode.kind !== "actions") {
      wiki.current
        ?.querySelector<HTMLElement>(".wiki-form :is(input,select,button)")
        ?.focus();
      return;
    }
    requestedFrom.current = `folder:${folder.id}`;
    setMode(
      folderAction.kind === "reveal"
        ? null
        : { kind: folderAction.kind, target: { kind: "folder", folder } },
    );
    if (folderAction.kind === "reveal")
      setFocus({ key: `folder:${folder.id}`, before: null });
  }, [folderAction, story, pending, mode, reveal]);

  function focusParent() {
    setFocus({
      key: editingPath ? `folder:${editingPath.folder.id}` : "toolbar",
      before: null,
    });
  }

  /** Runs a command; resolves true when it was saved. */
  const run = async (
    command: StoryCommand,
    done: string,
    options: { keepDraft?: boolean; focusKey?: string } = {},
  ) => {
    if (command.type === "removeFolder" && folderPages.pending(command.id)) {
      setOutcome({
        kind: "error",
        text: "Save or discard this folder’s unfinished fields before deleting it.",
      });
      return false;
    }
    setPending(true);
    const result = await bible.execute(command);
    setPending(false);
    if (result.isErr()) {
      setOutcome({ kind: "error", text: describeError(result.error) });
      return false;
    }
    setOutcome({ kind: "done", text: done });
    if (!options.keepDraft) {
      const key =
        options.focusKey ??
        (mode?.kind === "rename" ? targetKey(mode.target) : null);
      if (key) {
        // Unchanged names write no records, so no refresh will follow.
        setFocus({ key, before: result.value.changes.length ? story : null });
      } else if (mode?.kind === "delete") focusParent();
      setMode(null);
    }
    return true;
  };

  const drag = useRowDrag<Target>(setDragging);
  const movable =
    writable && !pending && (!mode || mode.kind === "actions" || !!draft);
  function move(target: Target, id: string | null) {
    const to = folders.find((f) => f.folder.id === id);
    const where = to ? `“${to.path}”` : "the top level";
    return run(
      target.kind === "folder"
        ? { type: "moveFolder", id: target.folder.id, parentId: id }
        : { type: "fileArticle", ref: target.ref, folderId: id },
      `Moved “${targetName(target)}” to ${where}.`,
      { keepDraft: !!draft, focusKey: targetKey(target) },
    ).then((saved) => {
      if (saved) reveal(id);
    });
  }
  function dropIn(id: string | null) {
    if (
      !dragging ||
      !story ||
      !canMove(dragging, folders.find((f) => f.folder.id === id) ?? null, story)
    )
      return {};
    return {
      "data-accept": true,
      ...drag.drop("inside", (target) => void move(target, id)),
    };
  }

  // Keep the active form reachable until it is submitted or cancelled.
  const editingIn =
    !mode || mode.kind === "actions" || !story
      ? null
      : mode.kind === "create"
        ? mode.inside
        : parentOf(mode.target, story);
  const editingPath = folders.find((f) => f.folder.id === editingIn);
  const context: TreeContext = {
    editingPath,
    drag: (target) => (movable ? drag.drag(target) : { draggable: false }),
    dropIn,
    move,
    create,
    story,
    folded,
    mode,
    pending,
    writable,
    toggle: (id) => {
      if (mode?.kind === "actions") setMode(null);
      setFolded((was) => {
        const next = new Set(was);
        if (!next.delete(id)) next.add(id);
        return next;
      });
    },
    setMode: change,
    run,
    remove: async (ref, name) => {
      const command: StoryCommand =
        ref.kind === "actor"
          ? { type: "removeActor", id: ref.id }
          : ref.kind === "object"
            ? { type: "removeObject", id: ref.id }
            : { type: "removeEntity", id: ref.id };
      setPending(true);
      const result = await bible.edit(command);
      setPending(false);
      if (result.isErr()) {
        setOutcome({ kind: "error", text: describeError(result.error) });
        return;
      }
      const answer = result.value;
      if (!answer.ok) {
        setOutcome({
          kind: "error",
          text: `Not changed: ${answer.error.message.replace(/\.?$/, ".")}`,
        });
        return;
      }
      const also =
        answer.kind === "mutation" ? answer.warnings.alsoRemoved : [];
      setOutcome({
        kind: "done",
        text: `Moved “${name}” to Trash. Its prose and references are kept.`,
        lines: also.length > 0 ? [`Also removed: ${also.join(", ")}.`] : [],
      });
      focusParent();
      setMode(null);
    },
    folders,
    saveDraft: async (draft, folderId) => {
      const name = draft.name.trim();
      if (!name || pending) return;
      const id = nanoid(10);
      const kind = draft.article;

      const command: StoryCommand =
        kind === "person" || kind === "organization"
          ? { type: "addActor", id, name, kind, notes: "", folderId }
          : kind === "object"
            ? { type: "addObject", id, name, notes: "", folderId }
            : { type: "addEntity", id, name, kind, notes: "", folderId };
      const ref: Ref = {
        kind:
          kind === "person" || kind === "organization"
            ? "actor"
            : kind === "object"
              ? "object"
              : "entity",
        id,
      };
      if (await run(command, `Added “${name}”.`)) {
        reveal(folderId);
        await navigate({ to: "/world", search: { at: formatRef(ref) } });
      }
    },
  };

  const quiet = outcome?.kind === "done" && !outcome.lines;
  const body = (
    <fieldset
      disabled={pending}
      className="wiki"
      aria-label="Wiki files"
      ref={wiki}
      onKeyDown={(event) => {
        if (
          mode &&
          event.key === "Escape" &&
          !event.nativeEvent.isComposing &&
          !pending
        ) {
          event.preventDefault();
          change(null);
        }
      }}
    >
      {writable && (
        <div className="wiki-toolbar">
          {dragging ? (
            <div className="wiki-root-drop" {...dropIn(null)}>
              {parentOf(dragging, story) === null
                ? "Drop onto a folder"
                : "Move to wiki root"}
            </div>
          ) : (
            <CreateButtons context={context} inside={null} />
          )}
        </div>
      )}
      {draft && draft.inside === null && (
        <CreateForm draft={draft} context={context} />
      )}
      <div aria-live="polite">
        {outcome && (
          <div
            className={quiet ? "visually-hidden" : "wiki-outcome"}
            role={outcome.kind === "error" ? "alert" : undefined}
            data-error={outcome.kind === "error" || undefined}
          >
            <p>
              {outcome.text}{" "}
              {!quiet && (
                <button
                  type="button"
                  className="rail-action"
                  onClick={() => setOutcome(null)}
                >
                  Dismiss
                </button>
              )}
            </p>
            {outcome.lines?.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        )}
      </div>
      {state.kind === "error" && (
        // Leave the message visible in the drawer. The page announces it.
        <p className="rail-empty">{state.message}</p>
      )}
      {tree && (
        <ul className="wiki-tree" aria-label="World articles">
          {tree.folders.map((node) => (
            <FolderRow
              key={node.folder.id}
              node={node}
              depth={0}
              {...context}
            />
          ))}
          {tree.articles.map((article) => (
            <ArticleRow
              key={formatRef(articleRef(article))}
              article={article}
              depth={0}
              {...context}
            />
          ))}
        </ul>
      )}
      {folderCreation.problem && (
        <p className="wiki-outcome" data-error role="alert">
          Folder not created. {folderCreation.problem} Try New folder again.
        </p>
      )}
      {writable && tree && tree.folders.length > 0 && (
        <p className="wiki-hint">Drag to a folder or choose More</p>
      )}
    </fieldset>
  );

  return children(body);
}

type TreeContext = {
  editingPath: Destination | undefined;
  drag(target: Target): HTMLAttributes<HTMLElement>;
  dropIn(id: string | null): HTMLAttributes<HTMLElement>;
  move(target: Target, id: string | null): Promise<void>;
  create(article: boolean, inside: string | null): void;
  saveDraft(draft: Draft, id: string | null): Promise<void>;
  story: Story | null;
  folded: ReadonlySet<string>;
  mode: Mode | null;
  pending: boolean;
  writable: boolean;
  toggle(id: string): void;
  setMode(mode: Mode | null): void;
  run(command: StoryCommand, done: string): Promise<boolean>;
  remove(ref: Ref, name: string): Promise<void>;
  folders: Destination[];
};

const indent = (depth: number) => ({
  paddingLeft: `calc(6px + ${Math.min(depth, 6)} * var(--wiki-step))`,
});

function busy(context: TreeContext) {
  return (
    context.pending ||
    (context.mode !== null && context.mode.kind !== "actions")
  );
}

function CreateButtons({
  context,
  inside,
}: {
  context: TreeContext;
  inside: WikiFolder | null;
}) {
  return (
    <div className="sidebar-actions">
      <button
        type="button"
        className="rail-action"
        disabled={busy(context)}
        aria-label={inside ? `New article in ${inside.name}` : undefined}
        onClick={() => context.create(true, inside?.id ?? null)}
      >
        New article
      </button>
      <button
        type="button"
        className="rail-action"
        disabled={busy(context)}
        aria-label={inside ? `New folder in ${inside.name}` : undefined}
        onClick={() => context.create(false, inside?.id ?? null)}
      >
        New folder
      </button>
    </div>
  );
}

function activeRow(mode: Mode | null, target: Target) {
  if (!mode) return false;
  if (mode.kind === "create")
    return target.kind === "folder" && target.folder.id === mode.inside;
  return targetKey(mode.target) === targetKey(target);
}

function FolderRow({
  node,
  depth,
  ...context
}: TreeContext & { node: WikiTreeFolder; depth: number }) {
  const { folder, folders, articles } = node;
  const count = folders.length + articles.length;
  const empty = count === 0;
  const target: Target = { kind: "folder", folder };
  const active = activeRow(context.mode, target);
  const containsForm =
    context.editingPath?.folder.id === folder.id ||
    context.editingPath?.ancestors.includes(folder.id) === true;
  const open = containsForm || !context.folded.has(folder.id);
  const locked = containsForm;
  const current = useActiveTab() === folderTab(folder.id);
  return (
    <li
      className="wiki-folder"
      style={
        {
          "--branch": `calc(15px + ${Math.min(depth, 6)} * var(--wiki-step))`,
        } as CSSProperties
      }
    >
      <div
        className="wiki-row"
        style={indent(depth)}
        data-active={active || undefined}
        {...context.dropIn(folder.id)}
      >
        <button
          type="button"
          className="wiki-disclosure"
          aria-label={`Show contents of ${folder.name}`}
          aria-disabled={locked}
          aria-expanded={open}
          onClick={() => {
            if (!locked) context.toggle(folder.id);
          }}
        >
          <Chevron />
        </button>
        <Link
          to="/folder"
          search={{ id: folder.id }}
          className="wiki-name"
          title={folder.name}
          data-wiki-key={targetKey(target)}
          {...context.drag(target)}
          aria-current={current ? "page" : undefined}
        >
          <span>{folder.name}</span>
        </Link>
        {count > 0 && <span className="wiki-count">{count}</span>}
        <RowActions target={target} {...context} />
      </div>
      <RowForm target={target} {...context} />
      {open && !empty && (
        <ul>
          {folders.map((child) => (
            <FolderRow
              key={child.folder.id}
              node={child}
              depth={depth + 1}
              {...context}
            />
          ))}
          {articles.map((article) => (
            <ArticleRow
              key={formatRef(articleRef(article))}
              article={article}
              depth={depth + 1}
              {...context}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

function ArticleRow({
  article,
  depth,
  ...context
}: TreeContext & { article: WikiArticle; depth: number }) {
  const ref = articleRef(article);
  const at = formatRef(ref);
  const onWorld = useRouterState({
    select: (router) => router.location.pathname === "/world",
  });
  const search = useSearch({ strict: false });
  const current = onWorld && search.at === at;
  const target: Target = { kind: "article", ref, name: article.record.name };
  return (
    <li className="wiki-article">
      <div className="wiki-row" style={indent(depth)}>
        <Link
          to="/world"
          search={{ at }}
          className="wiki-name"
          title={target.name}
          data-wiki-key={targetKey(target)}
          {...context.drag(target)}
          aria-current={current ? "page" : undefined}
        >
          <span>
            {article.record.name.trim() === ""
              ? "Untitled"
              : article.record.name}
          </span>
        </Link>
        <RowActions target={target} {...context} />
      </div>
      <RowForm target={target} {...context} />
    </li>
  );
}

function RowActions({ target, ...context }: TreeContext & { target: Target }) {
  if (!context.writable) return null;
  const open = activeRow(context.mode, target);
  return (
    <button
      type="button"
      className="wiki-more"
      aria-label={`More actions for ${targetName(target)}`}
      disabled={busy(context)}
      aria-expanded={open}
      onClick={() => context.setMode(open ? null : { kind: "actions", target })}
    >
      More
    </button>
  );
}

function RowForm({ target, ...context }: TreeContext & { target: Target }) {
  const { mode } = context;
  if (!mode || !activeRow(mode, target)) return null;
  if (mode.kind === "create")
    return <CreateForm draft={mode} context={context} />;
  const close = () => context.setMode(null);
  if (mode.kind === "actions") {
    return (
      <div className="wiki-tools">
        {target.kind === "folder" && (
          <CreateButtons context={context} inside={target.folder} />
        )}
        <div className="wiki-form-buttons">
          {(["rename", "move", "delete"] as const).map((kind) => {
            const label = kind[0]?.toUpperCase() + kind.slice(1);
            return (
              <button
                key={kind}
                type="button"
                className="rail-action"
                aria-label={`${label} ${targetName(target)}`}
                onClick={() => context.setMode({ kind, target })}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
    );
  }
  if (mode.kind === "rename") {
    return (
      <RenameForm
        target={target}
        pending={context.pending}
        onCancel={close}
        onSubmit={(name) =>
          context.run(renameCommand(target, name), `Renamed to “${name}”.`)
        }
      />
    );
  }
  if (mode.kind === "move") {
    return <MoveForm target={target} context={context} onCancel={close} />;
  }
  const story = context.story;
  if (target.kind === "folder") {
    const parent =
      target.folder.parentId === null
        ? null
        : (story?.folders.find((f) => f.id === target.folder.parentId) ?? null);
    return (
      <Confirm
        pending={context.pending}
        label={`Yes, delete folder ${target.folder.name}`}
        onCancel={close}
        onConfirm={() =>
          void context.run(
            { type: "removeFolder", id: target.folder.id },
            `Deleted folder “${target.folder.name}”.`,
          )
        }
      >
        Delete the folder “{target.folder.name}”? What it holds moves up{" "}
        {parent === null ? "to the top level" : `into “${parent.name}”`}; no
        article is deleted.
      </Confirm>
    );
  }
  return (
    <Confirm
      pending={context.pending}
      label={`Yes, delete ${target.name}`}
      onCancel={close}
      onConfirm={() => void context.remove(target.ref, target.name)}
    >
      Move “{target.name}” to Trash? Its prose and references are kept for
      restore.
    </Confirm>
  );
}

function renameCommand(target: Target, name: string): StoryCommand {
  if (target.kind === "folder") {
    return { type: "renameFolder", id: target.folder.id, name };
  }
  const { ref } = target;
  return ref.kind === "actor"
    ? { type: "updateActor", id: ref.id, name }
    : ref.kind === "object"
      ? { type: "updateObject", id: ref.id, name }
      : { type: "updateEntity", id: ref.id, name };
}

function RenameForm({
  target,
  pending,
  onCancel,
  onSubmit,
}: {
  target: Target;
  pending: boolean;
  onCancel(): void;
  onSubmit(name: string): Promise<boolean>;
}) {
  const was = target.kind === "folder" ? target.folder.name : target.name;
  const [name, setName] = useState(was);
  useReloadGuard(
    name !== was ? "Finish or cancel the Wiki rename before reloading." : null,
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() === "") return;
    void onSubmit(name.trim());
  };
  return (
    <form className="wiki-form" onSubmit={submit}>
      <input
        aria-label={`New name for ${was}`}
        value={name}
        disabled={pending}
        // biome-ignore lint/a11y/noAutofocus: the writer just asked to rename this row
        autoFocus
        onChange={(event) => setName(event.target.value)}
      />
      <FormButtons
        submit="Rename"
        pending={pending || name.trim() === ""}
        onCancel={onCancel}
      />
    </form>
  );
}

const TOP = "top";
const folderValue = (id: string | null) => (id === null ? TOP : `folder:${id}`);
const chosenFolder = (value: string): string | null =>
  value.startsWith("folder:") ? value.slice("folder:".length) : null;

function FolderOptions({ folders }: { folders: Destination[] }) {
  return folders.map(({ folder, path }) => (
    <option key={folder.id} value={folderValue(folder.id)}>
      {path}
    </option>
  ));
}

function MoveForm({
  target,
  context,
  onCancel,
}: {
  target: Target;
  context: TreeContext;
  onCancel(): void;
}) {
  const { story, folders } = context;
  const [to, setTo] = useState("");
  if (!story) return null;
  const choices = folders.filter((f) => canMove(target, f, story));
  const top = canMove(target, null, story);
  const valid =
    (top && to === TOP) || choices.some((f) => folderValue(f.folder.id) === to);
  return (
    <form
      className="wiki-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) void context.move(target, chosenFolder(to));
      }}
    >
      <select
        aria-label={`Move ${targetName(target)} to`}
        value={to}
        disabled={context.pending}
        // biome-ignore lint/a11y/noAutofocus: the writer just requested a move
        autoFocus
        onChange={(e) => setTo(e.target.value)}
      >
        <option disabled value="">
          {top || choices.length ? "Move to…" : "No other folders"}
        </option>
        {top && <option value={TOP}>Wiki root</option>}
        <FolderOptions folders={choices} />
      </select>
      <FormButtons
        submit="Move"
        pending={context.pending || !valid}
        onCancel={onCancel}
      />
    </form>
  );
}

/** The folder an article is filed in, or null at the top. */
function articleFolder(story: Story, ref: Ref): string | null {
  const records =
    ref.kind === "actor"
      ? story.actors
      : ref.kind === "object"
        ? story.objects
        : story.entities;
  const folderId = records.find((r) => r.id === ref.id)?.folderId;
  return folderId !== undefined && story.folders.some((f) => f.id === folderId)
    ? folderId
    : null;
}

function Confirm({
  pending,
  label,
  onCancel,
  onConfirm,
  children,
}: {
  pending: boolean;
  label: string;
  onCancel(): void;
  onConfirm(): void;
  children: ReactNode;
}) {
  return (
    <div className="wiki-form wiki-confirm">
      <p>{children}</p>
      <span className="wiki-form-buttons">
        <button
          type="button"
          className="rail-action"
          aria-label={label}
          disabled={pending}
          onClick={onConfirm}
        >
          Delete
        </button>
        <button
          type="button"
          className="rail-action"
          // biome-ignore lint/a11y/noAutofocus: focus the safe choice in the confirmation
          autoFocus
          onClick={onCancel}
        >
          Cancel
        </button>
      </span>
    </div>
  );
}

function FormButtons({
  submit,
  pending,
  onCancel,
}: {
  submit: string;
  pending: boolean;
  onCancel(): void;
}) {
  return (
    <span className="wiki-form-buttons">
      <button type="submit" className="rail-action" disabled={pending}>
        {submit}
      </button>
      <button type="button" className="rail-action" onClick={onCancel}>
        Cancel
      </button>
    </span>
  );
}

function CreateForm({
  context,
  draft,
}: {
  context: TreeContext;
  draft: Draft;
}) {
  const { article, name, inside, destination } = draft;
  const folderId =
    destination === undefined && context.story
      ? defaultFolder(context.story, article)
      : (destination ?? null);
  return (
    <form
      className="wiki-form"
      onSubmit={(event) => {
        event.preventDefault();
        void context.saveDraft(draft, folderId);
      }}
    >
      <input
        aria-label="Article name"
        placeholder="Article name"
        value={name}
        disabled={context.pending}
        // biome-ignore lint/a11y/noAutofocus: the writer just asked to name this article
        autoFocus
        onChange={(event) =>
          context.setMode({ ...draft, name: event.target.value })
        }
      />
      <div className="wiki-details">
        <label>
          {inside !== null && "Type"}
          <select
            aria-label="Article kind"
            value={article}
            disabled={context.pending}
            onChange={(event) => {
              const type = ARTICLE_KINDS.find(
                (k) => k.kind === event.target.value,
              );
              if (type) context.setMode({ ...draft, article: type.kind });
            }}
          >
            {ARTICLE_KINDS.map(({ kind, label }) => (
              <option key={kind} value={kind}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {inside === null && (
          <label>
            in
            <select
              aria-label="New article in"
              value={folderValue(folderId)}
              disabled={context.pending}
              onChange={(event) =>
                context.setMode({
                  ...draft,
                  destination: chosenFolder(event.target.value),
                })
              }
            >
              <option value={TOP}>Wiki root</option>
              <FolderOptions folders={context.folders} />
            </select>
          </label>
        )}
      </div>
      <FormButtons
        submit="Add article"
        pending={context.pending || !name.trim()}
        onCancel={() => context.setMode(null)}
      />
    </form>
  );
}
