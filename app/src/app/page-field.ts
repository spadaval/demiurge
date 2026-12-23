import type { Result } from "neverthrow";
import { createStore } from "~/workspace/store";
import type { AppServices } from "./hooks";

interface FieldState {
  readonly text: string | null;
  readonly dirty: boolean;
  readonly saving: boolean;
  readonly problem: string | null;
}

type Write = (text: string) => Promise<Result<boolean, string>>;

/** A field belongs to its record, never to a mounted page or preview tab. */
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
  // One write at a time. A save asked for meanwhile is about words the
  // running one doesn't have, so it is remembered and made after it.
  let running: Promise<void> | null = null;
  let next: Write | null = null;
  const settle = async (write: Write, first: string) => {
    let text = first;
    let by = write;
    for (;;) {
      const attempt = revision;
      next = null;
      state.set({ ...state.get(), saving: true, problem: null });
      const result = await by(storedText(text));
      const now = state.get().text ?? text;
      const saved = result.isOk();
      // Typed back to what was just saved is nothing new.
      const newer =
        attempt !== revision &&
        !(saved && storedText(now) === storedText(text));
      if (newer && next !== null) {
        by = next;
        text = now;
        continue;
      }
      const seen = result.isOk() && result.value;
      awaitingRead = saved && !seen && !newer ? revision : null;
      state.set({
        text: seen && !newer ? null : state.get().text,
        dirty: !seen || newer,
        saving: false,
        problem: result.isErr() ? result.error : null,
      });
      return;
    }
  };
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
    /**
     * Saves what is typed. Asked again while a save runs, it saves the later
     * words once that one settles; both calls resolve when all is settled.
     */
    save(write: Write): Promise<void> {
      const { text, dirty } = state.get();
      if (text === null || !dirty) return Promise.resolve();
      if (running) {
        next = write;
        return running;
      }
      running = settle(write, text).finally(() => {
        running = null;
      });
      return running;
    },
  };
}

export type PageField = ReturnType<typeof createPageField>;

/** The same drafts block checkout, world departure and reload,
 * even after the sheet that owns them has closed. */
export function pendingPageFields({
  folders,
  home,
  articles,
  manuscriptPages,
  objects,
  records,
  forms,
}: Pick<
  AppServices,
  | "folders"
  | "home"
  | "articles"
  | "manuscriptPages"
  | "objects"
  | "records"
  | "forms"
>) {
  if (objects.renames.hasPending()) return "names";
  if (records.hasPending()) return "record fields";
  if (forms.hasPending()) return "forms";
  if (manuscriptPages.hasPending()) return "manuscript fields";
  if (articles.hasPending()) return "article fields";
  if (folders.hasPending()) return "folder fields";
  if (home.hasPending()) return "World home fields";
  return null;
}
