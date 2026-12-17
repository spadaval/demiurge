import {
  FilePlus2,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Pencil,
  Trash2,
} from "lucide-react";
import { useReloadGuard } from "~/workspace/reload-guard";
import { useRowDrag } from "./drag";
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
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { StoryCommand } from "~/story/commands";
import { formatRef } from "~/story/refs";
import type { StoryStoreError } from "~/story/store";
import type { Ref, Story, WikiFolder } from "~/story/story";
import {
  type ArticleKind,
  type WikiArticle,
  type WikiTreeFolder,
  wikiTree,
} from "~/story/wiki";
import { Chevron } from "./chevron";
import { describeStorageError } from "./environment";
import { useServices, useStore } from "./hooks";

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

/** The one form open in the tree, if any. */
type Mode =
  | { kind: "newFolder" }
  | { kind: "newArticle" }
  | { kind: "rename"; target: Target }
  | { kind: "move"; target: Target }
  | { kind: "delete"; target: Target };

/** What the last action came to, shown above the tree until dismissed. */
type Outcome = { kind: "done" | "error"; text: string; lines?: string[] };

const targetKey = (target: Target) =>
  target.kind === "folder"
    ? `folder:${target.folder.id}`
    : `article:${formatRef(target.ref)}`;

export function articleRef(article: WikiArticle): Ref {
  return { kind: article.kind, id: article.record.id };
}

/** Folders in tree order, each with its depth, for the move and new forms. */
function flatFolders(
  folders: readonly WikiTreeFolder[],
  depth = 0,
): { folder: WikiFolder; depth: number }[] {
  return folders.flatMap((node) => [
    { folder: node.folder, depth },
    ...flatFolders(node.folders, depth + 1),
  ]);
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

/**
 * The tree, given to `children` in two parts so the sidebar can set them in
 * its World section: the heading's "+ Folder" and "+ Article" (null when
 * the world can't be written), and the body under it.
 */
export function WikiTree({
  children,
}: {
  children: (parts: { actions: ReactNode; body: ReactNode }) => ReactNode;
}) {
  const { bible, workspace, sidebar } = useServices();
  const state = useStore(bible.state);
  const story = state.kind === "ready" ? state.story : null;
  const tree = useMemo(() => (story ? wikiTree(story) : null), [story]);
  const navigate = useNavigate();
  const [dragging, setDragging] = useState(false);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [pending, setPending] = useState(false);
  const writable = !workspace.readOnly && story !== null;

  // Home's "New article" opens the form here.
  const { newArticle } = useStore(sidebar);
  const seen = useRef(newArticle);
  useEffect(() => {
    if (newArticle === seen.current) return;
    seen.current = newArticle;
    setOutcome(null);
    setMode({ kind: "newArticle" });
  }, [newArticle]);

  // A selected folder that was removed selects nothing.
  const selectedFolder =
    selected !== null && story?.folders.some((f) => f.id === selected)
      ? selected
      : null;

  /** Runs a command; resolves true when it was saved. */
  const run = async (command: StoryCommand, done: string) => {
    setPending(true);
    const result = await bible.execute(command);
    setPending(false);
    if (result.isErr()) {
      setOutcome({ kind: "error", text: describeError(result.error) });
      return false;
    }
    setOutcome({ kind: "done", text: done });
    setMode(null);
    return true;
  };

  const drag = useRowDrag<Target>((item) => setDragging(item !== null));
  const movable = writable && !pending && !mode;
  function dropIn(folder: WikiFolder | null) {
    return movable
      ? drag.drop("inside", async (target) => {
          const id = folder?.id ?? null;

          if (
            target.kind === "folder" &&
            (target.folder.id === id || target.folder.parentId === id)
          )
            return;
          if (
            target.kind === "article" &&
            story &&
            articleFolder(story, target.ref) === id
          )
            return;
          if (await moveTo(target, id, context)) {
            if (id)
              setFolded((old) => {
                const next = new Set(old);
                next.delete(id);
                return next;
              });
          }
        })
      : {};
  }

  const context: TreeContext = {
    drag: (target) => (movable ? drag.drag(target) : { draggable: false }),
    dropIn,
    story,
    folded,
    selected: selectedFolder,
    mode,
    pending,
    writable,
    toggle: (id) =>
      setFolded((was) => {
        const next = new Set(was);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    select: (id) => setSelected((was) => (was === id ? null : id)),
    setMode: (next) => {
      setOutcome(null);
      setMode(next);
    },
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
        text: `Deleted “${name}”. Its prose document is kept.`,
        lines: also.length > 0 ? [`Also removed: ${also.join(", ")}.`] : [],
      });
      setMode(null);
    },
    folders: tree ? flatFolders(tree.folders) : [],
  };

  const createArticle = async (
    name: string,
    kind: ArticleKind,
    folder: FolderChoice,
  ) => {
    const id = nanoid(10);
    const filed =
      folder.kind === "default"
        ? {}
        : { folderId: folder.kind === "top" ? null : folder.id };
    const command: StoryCommand =
      kind === "person" || kind === "organization"
        ? { type: "addActor", id, name, kind, notes: "", ...filed }
        : kind === "object"
          ? { type: "addObject", id, name, notes: "", ...filed }
          : { type: "addEntity", id, name, kind, notes: "", ...filed };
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
      await navigate({ to: "/world", search: { at: formatRef(ref) } });
    }
  };

  const actions = writable ? (
    <>
      <button
        type="button"
        className="rail-action"
        onClick={() => context.setMode({ kind: "newArticle" })}
      >
        <FilePlus2 size={16} aria-hidden="true" />
        New article
      </button>
      <button
        type="button"
        className="rail-action"
        onClick={() => context.setMode({ kind: "newFolder" })}
      >
        <FolderPlus size={16} aria-hidden="true" />
        New folder
      </button>
    </>
  ) : null;

  const body = (
    <div className="wiki">
      {dragging && (
        <div className="wiki-root-drop" {...dropIn(null)}>
          Move to Wiki root
        </div>
      )}
      <div aria-live="polite">
        {outcome && (
          <div
            className="wiki-outcome"
            role={outcome.kind === "error" ? "alert" : undefined}
            data-error={outcome.kind === "error" || undefined}
          >
            <p>
              {outcome.text}{" "}
              <button
                type="button"
                className="rail-action"
                onClick={() => setOutcome(null)}
              >
                Dismiss
              </button>
            </p>
            {outcome.lines?.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        )}
      </div>
      {state.kind === "error" && (
        <p className="rail-empty" role="alert">
          {state.message}
        </p>
      )}
      {mode?.kind === "newFolder" && (
        <NewFolderForm
          context={context}
          onSubmit={(name, parentId) =>
            run(
              { type: "addFolder", id: nanoid(10), name, parentId },
              `Added folder “${name}”.`,
            )
          }
        />
      )}
      {mode?.kind === "newArticle" && (
        <NewArticleForm context={context} onSubmit={createArticle} />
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
    </div>
  );

  return children({ actions, body });
}

type TreeContext = {
  drag(target: Target): React.HTMLAttributes<HTMLElement>;
  dropIn(folder: WikiFolder | null): React.HTMLAttributes<HTMLElement>;
  story: Story | null;
  folded: ReadonlySet<string>;
  selected: string | null;
  mode: Mode | null;
  pending: boolean;
  writable: boolean;
  toggle(id: string): void;
  select(id: string): void;
  setMode(mode: Mode | null): void;
  run(command: StoryCommand, done: string): Promise<boolean>;
  remove(ref: Ref, name: string): Promise<void>;
  folders: { folder: WikiFolder; depth: number }[];
};

const indent = (depth: number) => ({ paddingLeft: `${20 + depth * 14}px` });

function FolderRow({
  node,
  depth,
  ...context
}: TreeContext & { node: WikiTreeFolder; depth: number }) {
  const { folder, folders, articles } = node;
  const empty = folders.length === 0 && articles.length === 0;
  const open = !context.folded.has(folder.id);
  const target: Target = { kind: "folder", folder };
  const isSelected = context.selected === folder.id;
  return (
    <li className="wiki-folder">
      <div
        className="wiki-row"
        style={indent(depth)}
        {...context.dropIn(folder)}
      >
        {empty ? (
          <span className="wiki-chevron" aria-hidden="true" />
        ) : (
          <button
            type="button"
            className="wiki-chevron"
            aria-expanded={open}
            aria-label={`${open ? "Fold" : "Unfold"} ${folder.name}`}
            onClick={() => context.toggle(folder.id)}
          >
            <Chevron />
          </button>
        )}
        <button
          type="button"
          className="wiki-name"
          {...context.drag(target)}
          aria-pressed={isSelected}
          onClick={() => context.select(folder.id)}
        >
          {!empty && open ? (
            <FolderOpen aria-hidden="true" size={16} />
          ) : (
            <Folder aria-hidden="true" size={16} />
          )}
          <span>{folder.name}</span>
        </button>
        <RowActions target={target} {...context} />
      </div>
      <RowForm target={target} depth={depth} {...context} />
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
        <span className="wiki-chevron" aria-hidden="true" />
        <Link
          to="/world"
          search={{ at }}
          className="wiki-name"
          {...context.drag(target)}
          aria-current={current ? "page" : undefined}
        >
          <FileText size={15} aria-hidden="true" />
          <span>
            {article.record.name.trim() === ""
              ? "Untitled"
              : article.record.name}
          </span>
        </Link>
        <RowActions target={target} {...context} />
      </div>
      <RowForm target={target} depth={depth} {...context} />
    </li>
  );
}

function RowActions({ target, ...context }: TreeContext & { target: Target }) {
  if (!context.writable) return null;
  const name = target.kind === "folder" ? target.folder.name : target.name;
  return (
    <span className="wiki-row-actions">
      {(["rename", "move", "delete"] as const).map((kind) => (
        <button
          key={kind}
          type="button"
          className="rail-action"
          title={`${kind[0]?.toUpperCase()}${kind.slice(1)} ${name}`}
          aria-label={`${kind[0]?.toUpperCase()}${kind.slice(1)} ${name}`}
          onClick={() => context.setMode({ kind, target })}
        >
          {kind === "rename" ? (
            <Pencil size={13} />
          ) : kind === "move" ? (
            <FolderInput size={14} />
          ) : (
            <Trash2 size={13} />
          )}
        </button>
      ))}
    </span>
  );
}

/** The rename, move or delete form open on this row, if any. */
function RowForm({
  target,
  depth,
  ...context
}: TreeContext & { target: Target; depth: number }) {
  const { mode } = context;
  if (
    mode === null ||
    mode.kind === "newFolder" ||
    mode.kind === "newArticle" ||
    targetKey(mode.target) !== targetKey(target)
  ) {
    return null;
  }
  const close = () => context.setMode(null);
  const style = indent(depth + 1);
  if (mode.kind === "rename") {
    return (
      <RenameForm
        target={target}
        style={style}
        pending={context.pending}
        onCancel={close}
        onSubmit={(name) =>
          context.run(renameCommand(target, name), `Renamed to “${name}”.`)
        }
      />
    );
  }
  if (mode.kind === "move") {
    return (
      <MoveForm
        target={target}
        style={style}
        context={context}
        onCancel={close}
      />
    );
  }
  const story = context.story;
  if (target.kind === "folder") {
    const parent =
      target.folder.parentId === null
        ? null
        : (story?.folders.find((f) => f.id === target.folder.parentId) ?? null);
    return (
      <Confirm
        style={style}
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
      style={style}
      pending={context.pending}
      label={`Yes, delete ${target.name}`}
      onCancel={close}
      onConfirm={() => void context.remove(target.ref, target.name)}
    >
      Delete “{target.name}” from the story bible? What names it loses the link.
      Its prose document is kept.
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
  style,
  pending,
  onCancel,
  onSubmit,
}: {
  target: Target;
  style: CSSProperties;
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
    <form className="wiki-form" style={style} onSubmit={submit}>
      <input
        aria-label={`New name for ${was}`}
        value={name}
        // biome-ignore lint/a11y/noAutofocus: the writer just asked to rename this row
        autoFocus
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") onCancel();
        }}
      />
      <FormButtons
        submit="Rename"
        pending={pending || name.trim() === ""}
        onCancel={onCancel}
      />
    </form>
  );
}

/**
 * A folder select's values. A folder's option is `folder:<id>`, so no
 * folder ID, whatever it is, reads as "Top level" or "Its kind's folder".
 */
const TOP = "top";
const DEFAULT = "default";
const folderValue = (id: string | null) => (id === null ? TOP : `folder:${id}`);
/** The folder a select's value names: null for the top level. */
const chosenFolder = (value: string): string | null =>
  value.startsWith("folder:") ? value.slice("folder:".length) : null;

function FolderOptions({
  folders,
}: {
  folders: { folder: WikiFolder; depth: number }[];
}) {
  return folders.map(({ folder, depth }) => (
    <option key={folder.id} value={folderValue(folder.id)}>
      {" ".repeat(depth)}
      {folder.name}
    </option>
  ));
}

function moveTo(target: Target, folderId: string | null, context: TreeContext) {
  const name = target.kind === "folder" ? target.folder.name : target.name;
  const where =
    folderId === null
      ? "the top level"
      : `“${context.folders.find((f) => f.folder.id === folderId)?.folder.name ?? folderId}”`;
  return context.run(
    target.kind === "folder"
      ? { type: "moveFolder", id: target.folder.id, parentId: folderId }
      : { type: "fileArticle", ref: target.ref, folderId },
    `Moved “${name}” to ${where}.`,
  );
}

function MoveForm({
  target,
  style,
  context,
  onCancel,
}: {
  target: Target;
  style: CSSProperties;
  context: TreeContext;
  onCancel(): void;
}) {
  const at =
    target.kind === "folder"
      ? target.folder.parentId
      : context.story === null
        ? null
        : articleFolder(context.story, target.ref);
  const [to, setTo] = useState<string>(folderValue(at));
  const name = target.kind === "folder" ? target.folder.name : target.name;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const folderId = chosenFolder(to);
    void moveTo(target, folderId, context);
  };
  return (
    <form className="wiki-form" style={style} onSubmit={submit}>
      <select
        aria-label={`Move ${name} to`}
        value={to}
        onChange={(event) => setTo(event.target.value)}
      >
        <option value={TOP}>Top level</option>
        <FolderOptions folders={context.folders} />
      </select>
      <FormButtons
        submit="Move"
        pending={context.pending}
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
  style,
  pending,
  label,
  onCancel,
  onConfirm,
  children,
}: {
  style: CSSProperties;
  pending: boolean;
  label: string;
  onCancel(): void;
  onConfirm(): void;
  children: ReactNode;
}) {
  return (
    <div className="wiki-form wiki-confirm" style={style}>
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
        <button type="button" className="rail-action" onClick={onCancel}>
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

function NewFolderForm({
  context,
  onSubmit,
}: {
  context: TreeContext;
  onSubmit(name: string, parentId: string | null): Promise<boolean>;
}) {
  const [name, setName] = useState("");
  useReloadGuard(
    name ? "Save or cancel the new Wiki item before reloading." : null,
  );
  const [parent, setParent] = useState<string>(folderValue(context.selected));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() === "") return;
    void onSubmit(name.trim(), chosenFolder(parent));
  };
  const cancel = () => context.setMode(null);
  return (
    <form className="wiki-form" style={indent(0)} onSubmit={submit}>
      <input
        aria-label="Folder name"
        placeholder="Folder name"
        value={name}
        // biome-ignore lint/a11y/noAutofocus: the writer just asked for a new folder
        autoFocus
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") cancel();
        }}
      />
      <select
        aria-label="New folder in"
        value={parent}
        onChange={(event) => setParent(event.target.value)}
      >
        <option value={TOP}>Top level</option>
        <FolderOptions folders={context.folders} />
      </select>
      <FormButtons
        submit="Add folder"
        pending={context.pending || name.trim() === ""}
        onCancel={cancel}
      />
    </form>
  );
}

/** Where a new article is filed: its kind's folder, the top, or a folder. */
type FolderChoice =
  | { kind: "default" }
  | { kind: "top" }
  | { kind: "folder"; id: string };

function NewArticleForm({
  context,
  onSubmit,
}: {
  context: TreeContext;
  onSubmit(
    name: string,
    kind: ArticleKind,
    folder: FolderChoice,
  ): Promise<void>;
}) {
  const [name, setName] = useState("");
  useReloadGuard(
    name ? "Save or cancel the new Wiki item before reloading." : null,
  );
  const [kind, setKind] = useState<ArticleKind>("person");
  const [folder, setFolder] = useState<string>(
    context.selected === null ? DEFAULT : folderValue(context.selected),
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() === "") return;
    const chosen = chosenFolder(folder);
    void onSubmit(
      name.trim(),
      kind,
      folder === DEFAULT
        ? { kind: "default" }
        : chosen === null
          ? { kind: "top" }
          : { kind: "folder", id: chosen },
    );
  };
  const cancel = () => context.setMode(null);
  return (
    <form className="wiki-form" style={indent(0)} onSubmit={submit}>
      <input
        aria-label="Article name"
        placeholder="Name"
        value={name}
        // biome-ignore lint/a11y/noAutofocus: the writer just asked for a new article
        autoFocus
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") cancel();
        }}
      />
      <select
        aria-label="Article kind"
        value={kind}
        onChange={(event) => {
          const chosen = ARTICLE_KINDS.find(
            (k) => k.kind === event.target.value,
          );
          if (chosen) setKind(chosen.kind);
        }}
      >
        {ARTICLE_KINDS.map(({ kind, label }) => (
          <option key={kind} value={kind}>
            {label}
          </option>
        ))}
      </select>
      <select
        aria-label="New article in"
        value={folder}
        onChange={(event) => setFolder(event.target.value)}
      >
        <option value={DEFAULT}>Its kind’s folder</option>
        <option value={TOP}>Top level</option>
        <FolderOptions folders={context.folders} />
      </select>
      <FormButtons
        submit="Add article"
        pending={context.pending || name.trim() === ""}
        onCancel={cancel}
      />
    </form>
  );
}
