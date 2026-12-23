import { err, errAsync, ok, ResultAsync } from "neverthrow";
import { nanoid } from "platejs";
import { recordedAs } from "~/storage/origin";
import { addSceneWithDocument, type SceneDestination } from "~/story/store";
import { createStore } from "~/workspace/store";
import { paneOf } from "~/workspace/tabs";
import {
  type CommandError,
  UNTITLED,
  type Workspace,
} from "~/workspace/workspace";
import type { Bible } from "./bible";
import { describeCommandError } from "./environment";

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
  const titleFocus = createStore<{ tab: string; paneId: string } | null>(null);
  let pending: ResultAsync<{ documentId: string }, CommandError> | null = null;
  let retry: { destination: SceneDestination | undefined } | null = null;
  let savedDestination: SceneDestination | undefined;
  const dismissCreatedScene = () => {
    if (creation.get().pending) return;
    retry = null;
    creation.set({ pending: false, problem: null, saved: null });
  };
  workspace.tabs.subscribe(() => {
    const tabs = workspace.tabs.get();
    const { saved, pending } = creation.get();
    if (saved && !pending && paneOf(tabs).active === saved)
      dismissCreatedScene();
    const focus = titleFocus.get();
    if (
      focus &&
      (tabs.activePaneId !== focus.paneId ||
        paneOf(tabs, focus.paneId).active !== focus.tab)
    )
      titleFocus.set(null);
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
    opener?: HTMLButtonElement,
    saved?: string,
  ) => {
    if (workspace.readOnly)
      return errAsync<{ documentId: string }, CommandError>({
        kind: "read_only",
      });
    if (pending) return pending;
    const origin = paneOf(workspace.tabs.get());
    let departed = false;
    const stop = workspace.tabs.subscribe(() => {
      const tabs = workspace.tabs.get();
      if (
        tabs.activePaneId !== origin.id ||
        !tabs.panes.some(
          (p) => p.id === origin.id && p.active === origin.active,
        )
      )
        departed = true;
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
            title: UNTITLED,
            content: [{ type: "p", id: nanoid(), children: [{ text: "" }] }],
            updatedAt: Date.now(),
          };
          const result = await addSceneWithDocument(
            recordedAs(bible.storage, { who: "writer", label: "addScene" }),
            document,
            document.updatedAt,
            destination,
          );
          if (result.isErr()) {
            const error: CommandError = {
              kind: "failure",
              operation: "save",
              message:
                "message" in result.error
                  ? result.error.message
                  : "The scene could not be saved.",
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
          retry = { destination };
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
            retry = { destination };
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
            workspace.commands.keepTab(id, origin.id);
            titleFocus.set({ tab: id, paneId: origin.id });
            const opened = await workspace.commands.openDocument(id, {
              paneId: origin.id,
              background: true,
            });
            if (opened.isErr()) {
              retry = { destination };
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
            saved:
              departed && paneOf(workspace.tabs.get()).active !== id
                ? id
                : null,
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
  const reopenScene = (opener?: HTMLButtonElement) => {
    const saved = creation.get().saved;
    return saved
      ? run(savedDestination, opener, saved)
      : errAsync<{ documentId: string }, CommandError>({
          kind: "closed",
          documentId: "",
        });
  };
  const createScene = (
    destination?: SceneDestination,
    opener?: HTMLButtonElement,
  ) => {
    if (pending) return pending;
    if (
      retry &&
      retry.destination?.kind === destination?.kind &&
      retry.destination?.id === destination?.id
    )
      return reopenScene(opener);
    retry = null;
    savedDestination = destination;
    return run(destination, opener);
  };
  return {
    creation,
    titleFocus,
    createScene,
    reopenScene,
    dismissCreatedScene,
  };
}
