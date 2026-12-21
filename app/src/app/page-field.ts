import type { Result } from "neverthrow";
import { createStore } from "~/workspace/store";
import type { AppServices } from "./hooks";

interface FieldState {
  readonly text: string | null;
  readonly dirty: boolean;
  readonly saving: boolean;
  readonly problem: string | null;
}

/** A field belongs to its record, never to a mounted pane or preview tab. */
export function createPageField(storedText = (text: string) => text) {
  const state = createStore<FieldState>({
    text: null,
    dirty: false,
    saving: false,
    problem: null,
  });
  let revision = 0;
  // A committed write whose refresh failed still needs a matching read.
  // Neither a failed write nor a newer edit may be cleared by that read.
  let awaitingRead: number | null = null;
  return {
    state,
    get revision() {
      return revision;
    },
    type(text: string) {
      revision++;
      state.set({ ...state.get(), text, dirty: true });
    },
    discard() {
      const { saving, text, dirty, problem } = state.get();
      if (saving || (text === null && !dirty && problem === null)) return;
      revision++;
      state.set({ text: null, dirty: false, saving: false, problem: null });
    },
    observe(value: string) {
      const { saving, text } = state.get();
      if (
        awaitingRead === revision &&
        !saving &&
        text !== null &&
        value === storedText(text)
      )
        this.discard();
    },
    async save(write: (text: string) => Promise<Result<boolean, string>>) {
      const { text, saving, dirty } = state.get();
      if (text === null || saving || !dirty) return;
      const attempt = revision;
      state.set({ ...state.get(), saving: true, problem: null });
      const result = await write(storedText(text));
      const newer = attempt !== revision;
      awaitingRead = result.isOk() && !result.value ? attempt : null;
      state.set({
        text: result.isOk() && result.value && !newer ? null : state.get().text,
        dirty: result.isErr() || !result.value || newer,
        saving: false,
        problem: result.isErr() ? result.error : null,
      });
    },
  };
}

export type PageField = ReturnType<typeof createPageField>;

/** The same explicit-save drafts block checkout, world departure and reload,
 * even after the sheet that owns them has closed. */
export function pendingPageFields({
  sidebar,
  folders,
  home,
  articles,
  manuscriptPages,
}: Pick<
  AppServices,
  "sidebar" | "folders" | "home" | "articles" | "manuscriptPages"
>) {
  if (sidebar.get().planTarget) return "manuscript planning edits";
  if (manuscriptPages.hasPending()) return "manuscript fields";
  if (articles.hasPending()) return "article fields";
  if (folders.hasPending()) return "folder fields";
  if (home.hasPending()) return "World home fields";
  return null;
}
