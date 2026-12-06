import type { Story } from "~/story/story";
import { createStore, type Store } from "~/workspace/store";
import type { Workspace } from "~/workspace/workspace";
import type { Bible } from "./bible";

export interface SceneNames {
  /**
   * Why a linked scene doesn't have its document's saved title yet, by
   * document ID. A name stays owed, and is tried again, until it is stored.
   */
  readonly problems: Store<ReadonlyMap<string, string>>;
  /** Gives each linked scene the name it is owed now. */
  sync(): Promise<void>;
}

/**
 * Keeps a bible scene's name and its prose document's title one name.
 *
 * The document's saved title leads: when a save stores a new title (a rename
 * in the title field, or a failed save that succeeds later), the scene whose
 * prose it is takes it. A scene renamed in the bible (by the inspector or
 * the story agent) renames its document, and the scene keeps its new name
 * while that save is on its way. On the first read of the bible, a scene
 * whose name lags its document's title takes it, so a name owed when the
 * last tab closed is not lost.
 *
 * A scene rename that fails is kept and tried again whenever a document is
 * saved or the bible is read, and its error is in `problems` until then.
 */
export function syncSceneNames(workspace: Workspace, bible: Bible): SceneNames {
  const problems = createStore<ReadonlyMap<string, string>>(new Map());
  /** Documents whose saved title their scene doesn't have yet. */
  const owed = new Set<string>();
  /** Titles the bible gave documents, by document ID, until they are saved. */
  const fromBible = new Map<string, string>();
  const savedTitles = () =>
    new Map(workspace.documents.get().map((d) => [d.id, d.title]));
  let titles = savedTitles();
  let named: Story | null = null;

  workspace.documents.subscribe(() => {
    const next = savedTitles();
    for (const [id, title] of next) {
      const was = titles.get(id);
      if (was === undefined || was === title) continue;
      if (fromBible.get(id) === title) fromBible.delete(id);
      else owed.add(id);
    }
    titles = next;
    void sync();
  });

  bible.state.subscribe(() => {
    const current = bible.state.get();
    if (current.kind !== "ready") return;
    const before = named;
    named = current.story;
    const was = new Map(before?.scenes.map((s) => [s.id, s.title]));
    for (const scene of current.story.scenes) {
      const documentId = scene.documentId;
      if (documentId === undefined) continue;
      const title = titles.get(documentId);
      if (title === undefined || title === scene.title) continue;
      if (before === null) {
        owed.add(documentId);
      } else if (
        was.has(scene.id) &&
        was.get(scene.id) !== scene.title &&
        !workspace.readOnly
      ) {
        owed.delete(documentId);
        fromBible.set(documentId, scene.title);
        void workspace.commands.renameDocument(documentId, scene.title);
      }
    }
    void sync();
  });

  const once = async () => {
    const story = bible.state.get();
    if (workspace.readOnly || story.kind !== "ready") return;
    const next = new Map(problems.get());
    for (const documentId of [...owed]) {
      const title = titles.get(documentId);
      const scene = story.story.scenes.find((s) => s.documentId === documentId);
      if (title === undefined || scene === undefined || scene.title === title) {
        owed.delete(documentId);
        next.delete(documentId);
        continue;
      }
      const renamed = await bible.execute({
        type: "updateScene",
        id: scene.id,
        title,
      });
      if (renamed.isOk()) {
        owed.delete(documentId);
        next.delete(documentId);
      } else {
        next.set(
          documentId,
          `The story bible still names this scene “${scene.title}”: ${renamed.error.kind === "read_only" ? "this tab is read-only" : "message" in renamed.error ? renamed.error.message : "a record is missing"}. It is tried again on the next save.`,
        );
      }
    }
    problems.set(next);
  };

  let running: Promise<void> | null = null;
  let again = false;
  function sync(): Promise<void> {
    if (running !== null) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await once();
      } while (again);
    })().finally(() => {
      running = null;
    });
    return running;
  }

  return { problems, sync };
}
