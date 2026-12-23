/**
 * A name edited where it stands: Enter or leaving the field saves, Escape
 * puts it back. A refusal keeps the field open and says why; only Enter or
 * more typing tries again. Give it a
 * `rename` when what is typed must outlast the field.
 */
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useReloadGuard } from "~/workspace/reload-guard";
import { useServices, useStore } from "./hooks";
import { type ObjectTarget, objectKey } from "./objects";
import { createRename, type Rename } from "./renames";

export function InlineRename({
  name,
  label,
  placeholder,
  rename,
  takeFocus = true,
  clears = false,
  onSave,
  onClose,
}: {
  name: string;
  rename?: Rename;
  /** False for a field that comes back with its page, unasked. */
  takeFocus?: boolean;
  /** What is being named, for a screen reader: "Name of Chapter IV". */
  label: string;
  /** What it is called while it has no name. */
  placeholder?: string;
  /** Emptied, it goes back to a name of its own instead of staying as it was. */
  clears?: boolean;
  /** Saves the trimmed name; resolves to a problem to show, or null. */
  onSave: (name: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const [own] = useState(createRename);
  const draft = rename ?? own;
  const { to, saving, problem } = useStore(draft.state);
  const text = to ?? name;
  const field = useRef<HTMLInputElement>(null);
  const problemId = useId();
  // Asked as the page is about to go; a save already running is waited for
  // by whoever is asking.
  const unfinished = useCallback(() => {
    const now = draft.state.get();
    const next = (now.to ?? "").trim();
    const kept = next === "" && (!clears || now.to === null);
    return now.saving || kept || next === name
      ? null
      : "Finish renaming before leaving.";
  }, [draft, name, clears]);
  useReloadGuard(unfinished);
  // The field goes with focus in it: the name that takes its place has it.
  useLayoutEffect(() => {
    const input = field.current;
    const holder = input?.parentElement;
    return () => {
      if (document.activeElement !== input) return;
      queueMicrotask(() => {
        if (document.activeElement === document.body)
          holder?.querySelector<HTMLElement>("a, button")?.focus();
      });
    };
  }, []);
  const focuses = useRef(takeFocus);
  useEffect(() => {
    if (!focuses.current) return;
    field.current?.focus();
    field.current?.select();
  }, []);
  // The same name can be edited in two places. Settled in the other one,
  // there is nothing left to do in this one.
  const settling = useRef(false);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    let typed = draft.state.get().to !== null;
    return draft.state.subscribe(() => {
      const now = draft.state.get().to !== null;
      const settled = typed && !now;
      typed = now;
      if (settled && !settling.current) close.current();
    });
  }, [draft]);
  /** Settles the draft from here, where this field closes itself. */
  const here = (settle: () => void) => {
    settling.current = true;
    settle();
    settling.current = false;
  };
  // Enter saves and then the field goes, which blurs it: by then there is
  // nothing typed left to save.
  const save = async () => {
    const now = draft.state.get();
    if (now.saving) return;
    const next = (now.to ?? name).trim();
    if ((next === "" && !clears) || next === name) {
      here(draft.discard);
      return onClose();
    }
    draft.begin();
    const refused = await onSave(next);
    here(() => draft.settle(refused));
    if (refused === null) onClose();
    else field.current?.focus();
  };
  return (
    <>
      <input
        ref={field}
        className="inline-rename"
        aria-label={label}
        aria-invalid={problem !== null || undefined}
        aria-describedby={problem === null ? undefined : problemId}
        placeholder={placeholder}
        value={text}
        readOnly={saving}
        onChange={(event) => draft.type(event.target.value)}
        // A refused name waits, with its reason, for Enter or new words: the
        // refusal put focus back here, and leaving again must be possible.
        onBlur={() => {
          if (draft.state.get().problem === null) void save();
        }}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void save();
          }
          if (event.key === "Escape") {
            event.preventDefault();
            if (draft.state.get().saving) return;
            here(draft.discard);
            onClose();
          }
        }}
      />
      {problem !== null && (
        <span className="rename-problem" id={problemId} role="alert">
          Not renamed. {problem}
        </span>
      )}
    </>
  );
}

/**
 * The name of a row in a page's list, edited in place. It shares its draft
 * with the sidebar's row for the same thing, and one left unsaved is open
 * again when its page comes back, unless the sidebar has taken it over.
 */
export function useRowRename(target: ObjectTarget | undefined) {
  const { objects } = useServices();
  const key = target && objectKey(target);
  const [renaming, setRenaming] = useState<false | "asked" | "left">(() =>
    key !== undefined &&
    objects.renaming.get() !== key &&
    typeof objects.renames.peek(key)?.state.get().to === "string"
      ? "left"
      : false,
  );
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return {
    renaming: renaming !== false,
    start: () => setRenaming("asked"),
    field: (name: string) =>
      target && (
        <InlineRename
          name={name}
          label={`Name of ${name}`}
          rename={objects.renames.of(objectKey(target))}
          takeFocus={renaming === "asked"}
          onSave={(next) =>
            objects.saveName(target, next, () => mounted.current)
          }
          onClose={() => setRenaming(false)}
        />
      ),
  };
}
