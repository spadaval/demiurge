/**
 * What is typed in a form and not sent: a new fact, an event, an answer, a
 * rewritten name. It belongs to its page's tab rather than to the mounted
 * form, so leaving the page keeps it. The page opens the form again as it
 * was, and Home lists it under Unfinished until it is saved or discarded.
 */
import { createContext, useContext, useEffect, useState } from "react";
import { createStore } from "~/workspace/store";
import { useServices, useStore } from "./hooks";

export interface FormDraft {
  readonly value: unknown;
  /** Whether there is anything to lose. */
  readonly dirty: boolean;
  /** What the form is for, as Home calls it. */
  readonly name: string;
  /** The words themselves, for Home: what they were for may have gone. */
  readonly text: string;
  readonly tab: string | null;
}

export function createFormDrafts() {
  const all = createStore<ReadonlyMap<string, FormDraft>>(new Map());
  return {
    all,
    keep: (key: string, draft: FormDraft) =>
      all.set(new Map(all.get()).set(key, draft)),
    drop(key: string) {
      if (!all.get().has(key)) return;
      const next = new Map(all.get());
      next.delete(key);
      all.set(next);
    },
    hasPending: () => [...all.get().values()].some(({ dirty }) => dirty),
  };
}
export type FormDrafts = ReturnType<typeof createFormDrafts>;

/** The tab a page is shown in, where its forms are found again. */
export const SheetTab = createContext<string | null>(null);

/** One form that is open. */
export interface OpenForm {
  readonly key: string;
  /** Puts it away with what is typed in it. */
  readonly close: () => void;
}

/**
 * The forms of one place on a page, by a name each. Showing one puts away
 * another only when nothing is typed there.
 */
export function useForms(place: string) {
  const { forms } = useServices();
  const at = JSON.stringify([useContext(SheetTab), place]);
  const typedIn = (): ReadonlySet<string> =>
    new Set(
      [...forms.all.get()]
        .filter(([key, { dirty }]) => dirty && key.startsWith(at))
        .map(([key]) => key.slice(at.length)),
    );
  const [state, setState] = useState(() => ({ at, open: typedIn() }));
  let now = state;
  // The page can go on to another record without mounting again.
  if (state.at !== at) {
    now = { at, open: typedIn() };
    setState(now);
  }
  return {
    /** The form of this name while it is open, or null. */
    open: (name: string): OpenForm | null =>
      now.open.has(name)
        ? {
            key: at + name,
            close() {
              forms.drop(at + name);
              setState((current) =>
                current.at === at
                  ? {
                      at,
                      open: new Set(
                        [...current.open].filter((n) => n !== name),
                      ),
                    }
                  : current,
              );
            },
          }
        : null,
    /** What follows `prefix` in the names of those open. */
    named: (prefix: string): string[] =>
      [...now.open]
        .filter((name) => name.startsWith(prefix))
        .map((name) => name.slice(prefix.length)),
    show: (name: string) =>
      setState({ at, open: new Set([...typedIn(), name]) }),
    /** A form that is always there. Closing it only empties it. */
    standing: (name: string): OpenForm => ({
      key: at + name,
      close: () => forms.drop(at + name),
    }),
  };
}
export type Forms = ReturnType<typeof useForms>;

/** What is typed in a form, or `initial` before anything is. */
export function useFormDraft<T>(
  { key }: OpenForm,
  initial: T,
  about: {
    readonly name: string;
    readonly text: (value: T) => string;
    readonly dirty: (value: T) => boolean;
  },
): readonly [T, (value: T) => void] {
  const { forms } = useServices();
  const tab = useContext(SheetTab);
  const kept = useStore(forms.all).get(key);
  // Words changed back to what they were are nothing to keep: what they were
  // may be rewritten elsewhere before the form opens again.
  useEffect(
    () => () => {
      if (forms.all.get().get(key)?.dirty === false) forms.drop(key);
    },
    [forms, key],
  );
  return [
    // A key has one form, so what it holds is what that form put there.
    kept ? (kept.value as T) : initial,
    (value) =>
      value === initial
        ? forms.drop(key)
        : forms.keep(key, {
            value,
            dirty: about.dirty(value),
            name: about.name,
            text: about.text(value),
            tab,
          }),
  ];
}
