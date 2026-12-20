import { errAsync, ResultAsync } from "neverthrow";
import { nanoid } from "platejs";
import type { StorageError, StoredDocument } from "~/storage/types";
import type { ArticleRef, StoryCommand } from "~/story/commands";
import { sceneNow } from "~/story/learning";
import { sceneOfDocument } from "~/story/scenes";
import {
  addSceneWithDocument,
  articleOfDocument,
  type StoryStoreError,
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
import type { Bible } from "./bible";
import type { Renamed } from "./title-drafts";

/** A scene as the rail and header show it. */
export interface SceneRow {
  readonly documentId: string;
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
}

export interface ManuscriptView {
  readonly books: readonly ManuscriptBook[];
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
  /** Reloads the story bible and the timeline. */
  refresh(): Promise<void>;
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

  const show = () => {
    const story = bible.state.get();
    if (timelineError !== null) {
      state.set({ kind: "error", message: timelineError });
    } else if (story.kind === "error") {
      state.set(story);
    } else if (story.kind === "ready" && chronology !== null) {
      state.set({
        kind: "ready",
        view: manuscriptView(story.story, chronology),
      });
    }
  };
  bible.state.subscribe(show);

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
    if (scene) {
      return renameRecord({
        type: "updateScene",
        id: scene.id,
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
    rename,
    renameArticle,
    segmentModels,
  };
}

/**
 * The bible's scenes with prose, in telling order, as books of chapters. A
 * run of scenes naming the same book ID is one book, and within it a run naming
 * the same chapter ID is one chapter: a scene is numbered "chapter.scene" within
 * its book, or just by its place in the book when the book has no chapters.
 * A scene with no prose yet has no row: there is nothing to open.
 */
export function manuscriptView(
  story: Story,
  chronology: Pick<Chronology, "position">,
): ManuscriptView {
  const withProse = story.scenes.flatMap((scene) =>
    scene.documentId === undefined
      ? []
      : [{ scene, documentId: scene.documentId }],
  );
  const books: { id: string; title: string | null; scenes: SceneRow[] }[] = [];
  const scenes = new Map<string, SceneRow>();
  let previous: Position | null = null;
  let chapterRun = 0;
  let inChapter = 0;
  let lastChapter: string | undefined;
  let lastBook: string | undefined;
  for (const { scene, documentId } of withProse) {
    const title = story.books.find((b) => b.id === scene.bookId)?.title ?? null;
    let book = books.at(-1);
    if (book === undefined || scene.bookId !== lastBook) {
      book = {
        id: scene.bookId ?? `unassigned:${scene.id}`,
        title,
        scenes: [],
      };
      books.push(book);
      lastBook = scene.bookId;
      chapterRun = 0;
      lastChapter = undefined;
    }
    if (chapterRun === 0 || scene.chapterId !== lastChapter) {
      chapterRun += 1;
      inChapter = 0;
      lastChapter = scene.chapterId;
    }
    inChapter += 1;
    const time = sceneTime(story, scene, chronology);
    const row: SceneRow = {
      documentId,
      // Filled in below, once the book's chapters are known.
      position: `${chapterRun}.${inChapter}`,
      bookTitle: title ?? "",
      chapterTitle:
        story.chapters.find((c) => c.id === scene.chapterId)?.title ?? "",
      time,
      flashback:
        time !== null && previous !== null && time.end <= previous.start,
    };
    if (time !== null) previous = time;
    book.scenes.push(row);
  }
  const view = books.map((book) => {
    const chaptered = book.scenes.some((row) => row.chapterTitle !== "");
    return {
      id: book.id,
      title: book.title,
      scenes: book.scenes.map((row, s) =>
        chaptered ? row : { ...row, position: String(s + 1) },
      ),
    };
  });
  for (const book of view) {
    for (const row of book.scenes) {
      // A document is the prose of one scene at most.
      if (!scenes.has(row.documentId)) scenes.set(row.documentId, row);
    }
  }
  return { books: view, scenes };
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
