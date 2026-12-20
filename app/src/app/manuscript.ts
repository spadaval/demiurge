import { errAsync, ResultAsync } from "neverthrow";
import { nanoid } from "platejs";
import type { StorageError, StoredDocument } from "~/storage/types";
import type { ArticleRef, StoryCommand } from "~/story/commands";
import {
  containerPosition,
  containerProblem,
  containersInOrder,
} from "~/story/containers";
import { sceneNow } from "~/story/learning";
import { sceneOfDocument } from "~/story/scenes";
import { isScratchpadId } from "~/story/scratchpad-id";
import {
  addSceneWithDocument,
  articleOfDocument,
  type StoryStoreError,
  startSceneDocument,
} from "~/story/store";
import type { Story } from "~/story/story";
import type { Chronology } from "~/time/chronology";
import {
  createTimelineStore,
  type TimelineStore,
  type TimelineStoreError,
} from "~/time/store";
import { type Position, sceneEventId, WORLD_FRAME } from "~/time/timeline";
import { createStore, type Store } from "~/workspace/store";
import {
  type CommandError,
  UNTITLED,
  type Workspace,
} from "~/workspace/workspace";
import type { WorldStore } from "~/world/store";
import { activeStory } from "../story/trash";
import type { Bible } from "./bible";
import type { Renamed } from "./title-drafts";

/** A scene as the rail and header show it. */
export interface SceneRow {
  readonly id: string;
  readonly title: string;
  readonly documentId?: string;
  /** "4.2", or "3" in a book without chapters. */
  readonly position: string;
  readonly bookTitle: string;
  readonly chapterTitle: string;
  /** Where the scene lies on the world clock, if the timeline places it. */
  readonly time: Position | null;
  /** Earlier on the world clock than the scene before it in reading order. */
  readonly flashback: boolean;
}

export interface ManuscriptBook {
  readonly id: string;
  /** Null for scenes no book is named for. */
  readonly title: string | null;
  readonly scenes: readonly SceneRow[];
  readonly entries: readonly ManuscriptEntry[];
}

export type ManuscriptEntry =
  | SceneRow
  | {
      readonly kind: "chapter";
      readonly id: string;
      readonly title: string;
      readonly position: string;
      readonly scenes: readonly SceneRow[];
    };

export interface ManuscriptView {
  /** Grouping the current records would change the telling order. */
  readonly ungrouped: boolean;
  readonly books: readonly ManuscriptBook[];
  readonly allScenes: ReadonlyMap<string, SceneRow>;
  /** The scenes with prose, by document ID. */
  readonly scenes: ReadonlyMap<string, SceneRow>;
}

export type ManuscriptState =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly view: ManuscriptView }
  | { readonly kind: "error"; readonly message: string };

export interface Manuscript {
  readonly timeline: TimelineStore;
  readonly state: Store<ManuscriptState>;
  /** A first link can commit before the bible refresh, even without a timeline. */
  storedProseId(sceneId: string): string | undefined;
  /** Reloads the story bible and the timeline. */
  refresh(): Promise<void>;
  /** Opens the scene's one document, creating its link atomically if needed. */
  startProse(
    sceneId: string,
  ): ResultAsync<{ readonly documentId: string }, CommandError>;
  /**
   * Creates an empty document and a scene of the bible whose prose it is, at
   * the end of the reading order, and opens it as the active tab. Both are
   * written in one step: if either can't be, neither is.
   */
  createScene(): ResultAsync<{ readonly documentId: string }, CommandError>;
  /**
   * Renames what the document holds: the scene whose prose it is, with
   * `updateScene` (a linked document's name is its scene's title, stored
   * once), or else the loose document itself. Once saved, it says whether
   * the views have read the bible back since (a read can fail after a save
   * that worked).
   */
  rename(documentId: string, title: string): ResultAsync<Renamed, CommandError>;
  /**
   * Renames a World Wiki article: its actor, object or entity, with the
   * bible command, as `rename` does for a document that is its article.
   */
  renameArticle(
    subject: ArticleRef,
    title: string,
  ): ResultAsync<Renamed, CommandError>;
  /**
   * The model that wrote each AI segment of a document, by segment ID, from
   * the segments' provenance records.
   */
  segmentModels(
    documentId: string,
  ): ResultAsync<ReadonlyMap<string, string>, StorageError>;
}

/**
 * The manuscript as the app shows it: the story bible's scenes in telling
 * order (`Story.scenes`), packaged into books and chapters by durable IDs the
 * scenes carry, each placed in world time. It follows the bible as it
 * changes, so a scene added or moved by a command, the inspector or the
 * story agent shows at once. Documents no scene holds the prose of are not
 * in the view; the rail lists them on their own.
 *
 * A scene's time is the bible's (its latest placed event); a scene the bible
 * doesn't place falls back to the older timeline's scene event, which is
 * also what generation reads (`timeline`). Storage goes through the bible's
 * adapter, the workspace's connection (`createConnectedStorage`), so it
 * follows reconnects and its writes are refused in a read-only tab.
 */
export function createAppManuscript(
  workspace: Workspace,
  world: WorldStore,
  bible: Bible,
): Manuscript {
  const storage = bible.storage;
  const timeline = createTimelineStore(storage, world);
  const state = createStore<ManuscriptState>({ kind: "loading" });
  let chronology: Chronology | null = null;
  let timelineError: string | null = null;

  // Reserve per scene before any asynchronous work. Keep successful identities
  // independently of the bible read, including failed session opens and retries.
  const prose = new Map<
    string,
    {
      id: string;
      stored?: boolean;
      pending?: ResultAsync<{ documentId: string }, CommandError>;
    }
  >();

  const storedProseId = (sceneId: string) => {
    const link = prose.get(sceneId);
    return link?.stored ? link.id : undefined;
  };

  const show = () => {
    const story = bible.state.get();
    if (timelineError !== null) {
      state.set({ kind: "error", message: timelineError });
    } else if (story.kind === "error") {
      state.set(story);
    } else if (story.kind === "ready" && chronology !== null) {
      state.set({
        kind: "ready",
        view: manuscriptView(
          {
            ...story.story,
            scenes: story.story.scenes.map((scene) => {
              const documentId = storedProseId(scene.id);
              return !scene.documentId && documentId
                ? { ...scene, documentId }
                : scene;
            }),
          },
          chronology,
        ),
      });
    }
  };
  bible.state.subscribe(() => {
    const reading = bible.state.get();
    if (reading.kind === "ready")
      for (const [sceneId, identity] of prose) {
        if (
          identity.stored &&
          reading.story.scenes.find((s) => s.id === sceneId)?.documentId !==
            identity.id
        )
          prose.delete(sceneId);
      }
    show();
  });

  const refresh = async () => {
    const [loaded] = await Promise.all([timeline.load(), bible.refresh()]);
    if (loaded.isErr()) {
      const error = describeTimelineError(loaded.error);
      timelineError =
        typeof error === "string" ? error : describeStorage(error);
    } else {
      timelineError = null;
      chronology = loaded.value.chronology;
    }
    show();
  };

  const createScene = () => {
    if (workspace.readOnly) {
      return errAsync<{ documentId: string }, CommandError>({
        kind: "read_only",
      });
    }
    const document: StoredDocument = {
      id: nanoid(),
      title: UNTITLED,
      content: [{ type: "p", id: nanoid(), children: [{ text: "" }] }],
      updatedAt: Date.now(),
    };
    return bible.edits
      .track(addSceneWithDocument(storage, document, document.updatedAt))
      .mapErr(describeSceneError)
      .andThen(() =>
        ResultAsync.fromSafePromise(bible.refresh()).andThen(() =>
          workspace.refreshDocuments(),
        ),
      )
      .andThen(() => workspace.commands.openDocument(document.id))
      .map(() => ({ documentId: document.id }));
  };

  const startProse = (
    sceneId: string,
  ): ResultAsync<{ documentId: string }, CommandError> => {
    if (workspace.readOnly) return errAsync({ kind: "read_only" });
    let reserved = prose.get(sceneId);
    if (!reserved) {
      reserved = { id: nanoid() };
      prose.set(sceneId, reserved);
    }
    if (reserved.pending) return reserved.pending;
    const identity = reserved;
    const document: StoredDocument = {
      id: identity.id,
      title: UNTITLED,
      content: [{ type: "p", id: nanoid(), children: [{ text: "" }] }],
      updatedAt: Date.now(),
    };
    const saved = identity.stored
      ? ResultAsync.fromSafePromise(Promise.resolve(identity.id))
      : bible.edits
          .track(startSceneDocument(storage, sceneId, document))
          .mapErr(describeSceneError);
    const pending = saved.andThen((id) => {
      identity.id = id;
      identity.stored = true;
      show();
      // Do not wait for a bible refresh to open this known document.
      void workspace.refreshDocuments();
      return workspace.commands
        .openDocument(id)
        .map(() => ({ documentId: id }));
    });
    identity.pending = pending;
    void pending.then(() => {
      delete identity.pending;
    });
    return pending;
  };

  /**
   * Runs a rename's bible command. Every rename goes through the story
   * queue, even one to the name the bible shows now: an earlier rename may
   * still be queued ahead of it.
   */
  const renameRecord = (
    command: StoryCommand,
  ): ResultAsync<Renamed, CommandError> => {
    if (workspace.readOnly) return errAsync({ kind: "read_only" });
    return (
      bible
        .execute(command)
        .mapErr(describeRenameError)
        // A refresh now waits for a read that starts after the write; the
        // name every view shows is the stored one if that read worked.
        .andThen(() => ResultAsync.fromSafePromise(bible.refresh()))
        .map(() => ({
          seen: bible.error.get() === null,
          reading: bible.state.get(),
        }))
    );
  };

  const renameArticle = (subject: ArticleRef, title: string) => {
    const name = title.trim() || UNTITLED;
    return renameRecord(
      subject.kind === "actor"
        ? { type: "updateActor", id: subject.id, name }
        : subject.kind === "object"
          ? { type: "updateObject", id: subject.id, name }
          : { type: "updateEntity", id: subject.id, name },
    );
  };

  const rename = (
    documentId: string,
    title: string,
  ): ResultAsync<Renamed, CommandError> => {
    const story = bible.state.get();
    const ready = story.kind === "ready" ? story.story : undefined;
    const scene = ready && sceneOfDocument(ready, documentId);
    const pendingScene = [...prose].find(
      ([, value]) => value.stored && value.id === documentId,
    )?.[0];
    const sceneId = scene?.id ?? pendingScene;
    if (sceneId) {
      return renameRecord({
        type: "updateScene",
        id: sceneId,
        title: title.trim() || UNTITLED,
      });
    }
    const article = ready && articleOfDocument(ready, documentId);
    if (article) return renameArticle(article.ref, title);
    // A loose document: the session takes the name at once.
    return workspace.commands
      .renameDocument(documentId, title)
      .map(() => ({ seen: true, reading: bible.state.get() }));
  };

  const segmentModels = (documentId: string) =>
    storage.annotations.listForDocument(documentId).map(
      (records) =>
        new Map(
          records.flatMap((record) => {
            const data = record.data;
            if (record.kind !== "ai_provenance") return [];
            if (
              typeof data !== "object" ||
              data === null ||
              Array.isArray(data)
            )
              return [];
            const model = data.model;
            return typeof model === "string"
              ? [[record.id, model] as const]
              : [];
          }),
        ),
    );

  return {
    timeline,
    state,
    refresh,
    createScene,
    startProse,
    storedProseId,
    rename,
    renameArticle,
    segmentModels,
  };
}

/** All scenes and durable empty containers, ordered only by telling boundaries.
 * Number empty chapters as well as populated ones, before filtering any prose. */
export function manuscriptView(
  story: Story,
  chronology: Pick<Chronology, "position">,
): ManuscriptView {
  story = activeStory(story);
  // Concurrent moves can leave a split run or mismatched parents. Never
  // gather scenes by those IDs: that can reorder, omit or repeat a scene.
  // Render the original sequence until the memberships agree again.
  const ungrouped = containerProblem(story) !== undefined;
  type Node = {
    kind: "book" | "chapter" | "scene";
    id: string;
    position: number;
    order: number;
    empty: boolean;
  };
  const nodes = (bookId?: string): Node[] => {
    const chapters = containersInOrder(story, "chapter", bookId);
    return [
      ...chapters.map(
        (c): Node => ({
          kind: "chapter",
          id: c.id,
          position: containerPosition(story, c, "chapter"),
          order: c.order,
          empty: !story.scenes.some((s) => s.chapterId === c.id),
        }),
      ),
      ...story.scenes.flatMap((s, i): Node[] =>
        s.bookId === bookId &&
        (s.chapterId === undefined ||
          !story.chapters.some((c) => c.id === s.chapterId))
          ? [{ kind: "scene", id: s.id, position: i, order: 0, empty: false }]
          : [],
      ),
    ];
  };
  const sort = (a: Node, b: Node) =>
    a.position - b.position ||
    Number(b.empty) - Number(a.empty) ||
    (a.empty ? a.order - b.order : 0) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  type Group = { id: string; title: string | null; nodes: Node[] };
  const grouped = (): Group[] => {
    const roots: Node[] = [
      ...nodes(),
      ...containersInOrder(story, "book").map(
        (b): Node => ({
          kind: "book",
          id: b.id,
          position: containerPosition(story, b, "book"),
          order: b.order,
          empty: !story.scenes.some((s) => s.bookId === b.id),
        }),
      ),
    ];
    // Missing parents are shown in place while sync delivers their records.
    for (const [i, s] of story.scenes.entries()) {
      if (s.bookId && !story.books.some((b) => b.id === s.bookId))
        roots.push({
          kind: "scene",
          id: s.id,
          position: i,
          order: 0,
          empty: false,
        });
    }
    roots.sort(sort);
    const groups: Group[] = [];
    for (const node of roots) {
      if (node.kind === "book") {
        const book = story.books.find((b) => b.id === node.id);
        if (!book) throw new Error(`Missing book ${node.id}`);
        groups.push({
          id: book.id,
          title: book.title,
          nodes: nodes(book.id).sort(sort),
        });
      } else {
        let last = groups.at(-1);
        if (!last || last.title !== null) {
          last = { id: `unassigned:${node.id}`, title: null, nodes: [] };
          groups.push(last);
        }
        last.nodes.push(node);
      }
    }
    return groups;
  };
  const groups: Group[] = ungrouped
    ? [
        {
          id: "ungrouped",
          title: null,
          nodes: story.scenes.map(({ id }, position) => ({
            kind: "scene",
            id,
            position,
            order: 0,
            empty: false,
          })),
        },
      ]
    : grouped();
  const allScenes = new Map<string, SceneRow>();
  const scenes = new Map<string, SceneRow>();
  let previous: Position | null = null;
  const books = groups.map((group): ManuscriptBook => {
    const chaptered = group.nodes.some((n) => n.kind === "chapter");
    let chapter = 0;
    let inChapter = 0;
    let direct = false;
    const rows: SceneRow[] = [];
    const row = (id: string): SceneRow => {
      const scene = story.scenes.find((s) => s.id === id);
      if (!scene) throw new Error(`Missing scene ${id}`);
      const time = sceneTime(story, scene, chronology);
      const value: SceneRow = {
        id,
        title: scene.title,
        ...(scene.documentId && !isScratchpadId(scene.documentId)
          ? { documentId: scene.documentId }
          : {}),
        position: chaptered
          ? `${chapter}.${++inChapter}`
          : String(rows.length + 1),
        bookTitle: group.title ?? "",
        chapterTitle:
          story.chapters.find((c) => c.id === scene.chapterId)?.title ?? "",
        time,
        flashback:
          time !== null && previous !== null && time.end <= previous.start,
      };
      if (time) previous = time;
      rows.push(value);
      allScenes.set(id, value);
      if (value.documentId) scenes.set(value.documentId, value);
      return value;
    };
    const entries = group.nodes.map((node): ManuscriptEntry => {
      if (node.kind === "chapter") {
        chapter++;
        inChapter = 0;
        direct = false;
        return {
          kind: "chapter",
          position: String(chapter),
          id: node.id,
          title: story.chapters.find((c) => c.id === node.id)?.title ?? "",
          scenes: story.scenes
            .filter((s) => s.chapterId === node.id)
            .map((s) => row(s.id)),
        };
      }
      if (!direct) {
        chapter++;
        inChapter = 0;
        direct = true;
      }
      return row(node.id);
    });
    return { id: group.id, title: group.title, entries, scenes: rows };
  });
  return { books, scenes, allScenes, ungrouped };
}

/**
 * When the scene is: the bible's latest placed event it shows, else the
 * older timeline's event for its document.
 */
function sceneTime(
  story: Story,
  scene: Story["scenes"][number],
  chronology: Pick<Chronology, "position">,
): Position | null {
  const now = sceneNow(story, scene);
  const placed =
    now === undefined
      ? undefined
      : story.timeline.positions.find(
          (p) => p.event === now && p.frame === WORLD_FRAME,
        );
  if (placed !== undefined) return placed;
  return scene.documentId === undefined
    ? null
    : (chronology.position(sceneEventId(scene.documentId), WORLD_FRAME) ??
        null);
}

function describeRenameError(error: StoryStoreError): CommandError {
  switch (error.kind) {
    case "failure":
    case "not_found":
    case "read_only":
      return error;
    default:
      return {
        kind: "failure",
        operation: "save",
        collection: "storyRecords",
        message: `The name was refused: ${error.message}`,
        cause: error,
      };
  }
}

function describeSceneError(error: StoryStoreError): CommandError {
  switch (error.kind) {
    case "failure":
    case "not_found":
    case "read_only":
      return error;
    default:
      return {
        kind: "failure",
        operation: "save",
        collection: "storyRecords",
        message: `The scene could not be added: ${error.message}`,
        cause: error,
      };
  }
}

function describeStorage(error: StorageError): string {
  switch (error.kind) {
    case "ownership_conflict":
    case "failure":
      return `The manuscript could not be read: ${error.message}`;
    case "not_found":
      return "The manuscript could not be read: a record is missing.";
    case "read_only":
      return "This tab is read-only, so the manuscript can't be changed here.";
  }
}

function describeTimelineError(
  error: TimelineStoreError,
): string | StorageError {
  switch (error.kind) {
    case "failure":
    case "not_found":
    case "read_only":
      return error;
    case "invalid_timeline":
      return `The timeline could not be read: ${error.reason}`;
    default:
      return "The timeline could not be read.";
  }
}

/**
 * The story-time stamp: "Frost 12, 1203 · night". A position's precision is
 * a display label; when it isn't just "year", its first part names the day
 * and the year follows it.
 */
export function formatStoryTime(position: Position): string {
  const year = Math.floor(position.start);
  if (position.precision === null || position.precision === "year") {
    return String(year);
  }
  const [day, ...rest] = position.precision.split(" · ");
  return [`${day}, ${year}`, ...rest].join(" · ");
}
