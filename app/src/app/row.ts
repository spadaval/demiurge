/**
 * What a row in a page's list shares with one in the sidebar: the keys its
 * menu names, and somewhere for focus to go when the row does.
 */
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  useLayoutEffect,
  useRef,
} from "react";
import { useServices } from "./hooks";
import { isMac } from "./menu";
import { type ObjectTarget, objectKey } from "./objects";

const linkOf = (row: Element) =>
  row.querySelector<HTMLElement>("a, .conversation-open");

export function useRow<T extends HTMLElement>(
  target: ObjectTarget | undefined,
  /** Starts naming it; without it F2 does nothing. */
  rename: (() => void) | undefined,
): {
  readonly ref: RefObject<T | null>;
  readonly "data-object": string | undefined;
  /** Leaves a key it doesn't answer to whoever is next. */
  readonly onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void;
} {
  const { objects, workspace } = useServices();
  const ref = useRef<T>(null);
  // A row that leaves the list with focus in it hands that to the next one.
  useLayoutEffect(() => {
    const row = ref.current;
    return () => {
      if (!row?.contains(document.activeElement)) return;
      const list = [
        ...(row
          .closest(".page, .co-author")
          ?.querySelectorAll("[data-object]") ?? []),
      ];
      const at = list.indexOf(row);
      const next = [...list.slice(at + 1), ...list.slice(0, at).reverse()];
      queueMicrotask(() => {
        if (document.activeElement !== document.body) return;
        const left = next.find((each) => each.isConnected);
        if (left) linkOf(left)?.focus();
      });
    };
  }, []);
  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    // A menu opened from the row stands outside it, and its keys come here.
    if (
      !target ||
      !(event.target instanceof Element) ||
      !event.currentTarget.contains(event.target) ||
      event.target.closest("input, textarea, select") ||
      event.nativeEvent.isComposing
    )
      return;
    const command = event.metaKey || event.ctrlKey;
    if (
      command &&
      !event.altKey &&
      !event.shiftKey &&
      event.key.toLowerCase() === "z"
    ) {
      event.preventDefault();
      void objects.undo();
      return;
    }
    if (command || event.shiftKey || workspace.readOnly) return;
    const up = event.key === "ArrowUp";
    if (event.altKey) {
      if (!up && event.key !== "ArrowDown") return;
      if (
        target.kind === "scene" ||
        target.kind === "chapter" ||
        target.kind === "book"
      ) {
        event.preventDefault();
        void objects.step(target, up ? "up" : "down");
      }
      return;
    }
    if (event.key === "F2" && rename) {
      event.preventDefault();
      rename();
    } else if (
      target.kind !== "topic" &&
      // Backspace deletes in a list on a Mac, and goes back elsewhere.
      (event.key === "Delete" || (event.key === "Backspace" && isMac))
    ) {
      event.preventDefault();
      void objects.remove(target);
    }
  };
  return { ref, "data-object": target && objectKey(target), onKeyDown };
}
