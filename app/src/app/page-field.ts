import type { Result } from "neverthrow";
import { createStore } from "~/workspace/store";

interface FieldState {
  readonly text: string | null;
  readonly dirty: boolean;
  readonly saving: boolean;
  readonly problem: string | null;
}

/** A field belongs to its record, never to a mounted pane or preview tab. */
export function createPageField() {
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
        dirty: result.isErr() || !result.value || newer,
        saving: false,
        problem: result.isErr() ? result.error : null,
      });
    },
  };
}

export type PageField = ReturnType<typeof createPageField>;
