import { err, errAsync, ok, ResultAsync } from "neverthrow";
import { nanoid } from "platejs";
import { recordedAs } from "~/storage/origin";
import {
  addSceneWithDocument,
  type SceneDestination,
  type ScenePlan,
} from "~/story/store";
import { createStore } from "~/workspace/store";
import {
  type CommandError,
  UNTITLED,
  type Workspace,
} from "~/workspace/workspace";
import type { Bible } from "./bible";
import { describeCommandError, describeRefusal } from "./environment";

/** What a new scene is called when the writer has already said. */
export interface NamedScene extends ScenePlan {
  readonly title: string;
}

/** The reservation survives failed reads; only an explicit new request writes again. */
export function createSceneCreation(
  workspace: Workspace,
  bible: Bible,
  stored: (id: string) => void,
) {
  const creation = createStore({
    pending: false,
    problem: null as string | null,
    saved: null as string | null,
  });
  const titleFocus = createStore<string | null>(null);
  let pending: ResultAsync<{ documentId: string }, CommandError> | null = null;
  let retry: {
    destination: SceneDestination | undefined;
    named: NamedScene | undefined;
  } | null = null;
  let savedName: NamedScene | undefined;
  let savedDestination: SceneDestination | undefined;
  const dismissCreatedScene = () => {
    if (creation.get().pending) return;
    retry = null;
    creation.set({ pending: false, problem: null, saved: null });
  };
  workspace.tabs.subscribe(() => {
    const { active } = workspace.tabs.get();
    const { saved, pending } = creation.get();
    if (saved && !pending && active === saved) dismissCreatedScene();
    if (titleFocus.get() !== active) titleFocus.set(null);
  });
  bible.state.subscribe(() => {
    const state = bible.state.get();
    const { saved, pending } = creation.get();
    if (
      saved &&
      !pending &&
      state.kind === "ready" &&
      !state.story.scenes.some((s) => s.documentId === saved)
    )
      dismissCreatedScene();
  });

  const run = (
    destination?: SceneDestination,
    opener?: HTMLElement,
    named?: NamedScene,
    saved?: string,
  ) => {
    if (workspace.readOnly)
      return errAsync<{ documentId: string }, CommandError>({
        kind: "read_only",
      });
    if (pending) return pending;
    const origin = workspace.tabs.get().active;
    let departed = false;
    const stop = workspace.tabs.subscribe(() => {
      if (workspace.tabs.get().active !== origin) departed = true;
    });
    // Editing or focusing another control is a departure even on the same page.
    // Pointer activation can leave focus elsewhere. A repeat press on the
    // same button (including its SVG children) is still the original request.
    const leave = (event: Event) => {
      if (
        event.type === "input" ||
        !opener ||
        !event.composedPath().includes(opener)
      )
        departed = true;
    };
    for (const type of ["input", "focusin", "pointerdown"])
      globalThis.document.addEventListener(type, leave, true);
    const unwatch = () => {
      stop();
      for (const type of ["input", "focusin", "pointerdown"])
        globalThis.document.removeEventListener(type, leave, true);
    };
    creation.set({ pending: true, problem: null, saved: saved ?? null });
    const operation = async () => {
      let id = saved;
      try {
        if (!id) {
          const document = {
            id: nanoid(),
            title: named?.title ?? UNTITLED,
            content: [{ type: "p", id: nanoid(), children: [{ text: "" }] }],
            updatedAt: Date.now(),
          };
          const result = await addSceneWithDocument(
            recordedAs(bible.storage, { who: "writer", label: "addScene" }),
            document,
            document.updatedAt,
            destination,
            named,
          );
          if (result.isErr()) {
            const error: CommandError = {
              kind: "failure",
              operation: "save",
              message: describeRefusal(result.error),
              cause: result.error,
            };
            creation.set({
              pending: false,
              problem: describeCommandError(error),
              saved: null,
            });
            return err(error);
          }
          id = document.id;
          stored(id);
        }
        await bible.refresh();
        const documents = await workspace.refreshDocuments();
        const problem = bible.error.get();
        if (problem || documents.isErr()) {
          retry = { destination, named };
          const error: CommandError = documents.isErr()
            ? documents.error
            : {
                kind: "failure",
                operation: "list",
                message: problem ?? "The manuscript could not be read.",
                cause: null,
              };
          creation.set({
            pending: false,
            problem: describeCommandError(error),
            saved: id,
          });
          return err(error);
        }
        const state = bible.state.get();
        if (
          state.kind !== "ready" ||
          !state.story.scenes.some((s) => s.id === id && s.documentId === id)
        ) {
          creation.set({
            pending: false,
            problem: "The saved scene is unavailable.",
            saved: null,
          });
          retry = null;
          return err<never, CommandError>({
            kind: "not_found",
            collection: "documents",
            id,
          });
        }
        const held = workspace.hold(id);
        try {
          const loaded = await held.session;
          if (loaded.isErr()) {
            retry = { destination, named };
            creation.set({
              pending: false,
              problem: describeCommandError(loaded.error),
              saved: id,
            });
            return err(loaded.error);
          }
          retry = null;
          unwatch();
          if (!departed) {
            // Publish the kept tab synchronously after preloading. No late load
            // may activate it after the writer has chosen something else.
            workspace.commands.showTab(id);
            workspace.commands.keepTab(id);
            // One already named is to be read, not renamed.
            if (!named) titleFocus.set(id);
            const opened = await workspace.commands.openDocument(id, {
              background: true,
            });
            if (opened.isErr()) {
              retry = { destination, named };
              titleFocus.set(null);
              creation.set({
                pending: false,
                problem: describeCommandError(opened.error),
                saved: id,
              });
              return err(opened.error);
            }
          }
          creation.set({
            pending: false,
            problem: null,
            saved: departed && workspace.tabs.get().active !== id ? id : null,
          });
          return ok({ documentId: id });
        } finally {
          await held.release();
        }
      } finally {
        unwatch();
      }
    };
    pending = bible.edits.track(
      ResultAsync.fromSafePromise(operation()).andThen((result) => result),
    );
    void pending.then(() => {
      pending = null;
    });
    return pending;
  };
  const reopenScene = (opener?: HTMLElement) => {
    const saved = creation.get().saved;
    return saved
      ? run(savedDestination, opener, savedName, saved)
      : errAsync<{ documentId: string }, CommandError>({
          kind: "closed",
          documentId: "",
        });
  };
  const createScene = (
    destination?: SceneDestination,
    opener?: HTMLElement,
    named?: NamedScene,
  ) => {
    if (pending) return pending;
    if (
      retry &&
      retry.destination?.kind === destination?.kind &&
      retry.destination?.id === destination?.id &&
      retry.named?.title === named?.title
    )
      return reopenScene(opener);
    retry = null;
    savedDestination = destination;
    savedName = named;
    return run(destination, opener, named);
  };
  return {
    creation,
    titleFocus,
    createScene,
    reopenScene,
    dismissCreatedScene,
  };
}
