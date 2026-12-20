import { err, ok, type Result } from "neverthrow";
import type { CraftMetadata } from "~/story/metadata";
import type { Story } from "~/story/story";
import { createStore } from "~/workspace/store";
import type { Bible } from "./bible";
import { describeStorageError } from "./environment";
import { describeImportError } from "./world-file";
import type { WorldManagement } from "./world-management";

export const HOME_FIELDS = [
  ["summary", "Summary", "A short introduction to this world."],
  ["premise", "Premise", "What sets this story in motion?"],
  ["genre", "Genre", "The kind of story you are telling."],
  ["style", "Style", "How the writing should feel."],
  ["tense", "Tense", "Past, present, or your own convention."],
  ["pov", "Point of view", "Whose eyes do we see through?"],
  ["eraNotes", "Era notes", "The age, its texture and its limits."],
] as const;
export type HomeField = keyof CraftMetadata | "premise" | "name";

interface FieldState {
  readonly text: string | null;
  readonly dirty: boolean;
  readonly saving: boolean;
  readonly problem: string | null;
}

/** A field belongs to this world, never to a mounted pane or preview tab. */
function createField() {
  const state = createStore<FieldState>({
    text: null,
    dirty: false,
    saving: false,
    problem: null,
  });
  let revision = 0;
  return {
    state,
    type(text: string) {
      revision++;
      state.set({ ...state.get(), text, dirty: true });
    },
    discard() {
      if (state.get().saving) return;
      revision++;
      state.set({ text: null, dirty: false, saving: false, problem: null });
    },
    observe() {
      if (!state.get().dirty && !state.get().saving) this.discard();
    },
    async save(write: (text: string) => Promise<Result<boolean, string>>) {
      const { text, saving, dirty } = state.get();
      if (text === null || saving || !dirty) return;
      const attempt = revision;
      state.set({ ...state.get(), saving: true, problem: null });
      const result = await write(text);
      const newer = attempt !== revision;
      state.set({
        text: result.isOk() && result.value && !newer ? null : state.get().text,
        dirty: result.isErr() || newer,
        saving: false,
        problem: result.isErr() ? result.error : null,
      });
    },
  };
}

export function createWorldHome(options: {
  name: string | null;
  worldId: string;
  writable: boolean;
  bible: Bible;
  worlds?: WorldManagement;
}) {
  const { bible } = options;
  const name = createStore(options.name);
  const drafts = new Map<HomeField, ReturnType<typeof createField>>();
  const field = (key: HomeField) => {
    let draft = drafts.get(key);
    if (!draft) {
      draft = createField();
      drafts.set(key, draft);
    }
    return draft;
  };
  // All registry renames, including those from the switcher, publish here.
  const management = options.worlds;
  const worlds: WorldManagement | undefined = management && {
    ...management,
    async rename(id, text) {
      const result = await management.rename(id, text);
      if (result.isOk() && id === options.worldId) name.set(result.value.name);
      return result;
    },
  };
  bible.state.subscribe(() => {
    if (bible.state.get().kind === "ready")
      for (const [key, draft] of drafts) if (key !== "name") draft.observe();
  });
  return {
    name,
    worlds,
    field,
    canRename: options.writable && worlds !== undefined,
    hasPending: () =>
      [...drafts.values()].some(
        (d) => d.state.get().dirty || d.state.get().saving,
      ),
    save: (key: HomeField) =>
      field(key).save(async (text) => {
        if (!options.writable) return err("This world is read-only.");
        if (key === "name") {
          if (!worlds) return err("The demo name cannot be changed.");
          const result = await worlds.rename(options.worldId, text);
          return result.isErr()
            ? err(
                "message" in result.error
                  ? result.error.message
                  : describeImportError(result.error),
              )
            : ok(true);
        }
        const result = await bible.execute(
          key === "premise"
            ? { type: "setPremise", premise: text }
            : { type: "setWorldMetadata", [key]: text === "" ? null : text },
        );
        if (result.isErr()) {
          const error = result.error;
          return err(
            "message" in error ? error.message : describeStorageError(error),
          );
        }
        await bible.refresh();
        return ok(bible.error.get() === null);
      }),
  };
}

export type WorldHome = ReturnType<typeof createWorldHome>;

/** Use authored metadata only; Scratchpad prose is never read by this page. */
export function homeValue(
  story: Story | null,
  key: Exclude<HomeField, "name">,
) {
  return story?.[key] ?? "";
}
