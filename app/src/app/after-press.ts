/**
 * Holds back what would move the page under a press. Focus leaves a beat's
 * header as the mouse goes down or, for a finger, just before the click, and
 * the header closing there would leave the press ending on something else.
 */
import { useCallback, useEffect, useRef } from "react";
import { flushSync } from "react-dom";

interface Press {
  /** What was pressed, to keep under the pointer; null if nothing moves it. */
  readonly on: Element | null;
  down: boolean;
  /** What moves the page. It is done before the click. */
  readonly moves: (() => void)[];
  /** What can wait for the click to have done its own. */
  readonly rest: (() => unknown)[];
  /** The click waits for the page to have moved. */
  waiting: boolean;
}

const pressable = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest(".page") &&
  // It keeps the focus where it is, and what it drags moves by itself.
  !target.closest(".beat-grip")
    ? target.closest("button, a, input, select, textarea, .prose > *")
    : null;

/** Makes the moves with what was pressed kept in place. True if any moved it. */
function settle(press: Press): boolean {
  const moves = press.moves.splice(0);
  const { on } = press;
  if (moves.length === 0 || !on) return false;
  const page = on.closest(".page");
  const at = () => [
    on.getBoundingClientRect().top,
    page?.scrollTop ?? 0,
    page?.scrollHeight ?? 0,
  ];
  const before = at();
  flushSync(() => {
    for (const move of moves) move();
  });
  const after = at();
  if (page && on.isConnected)
    page.scrollTop += (after[0] ?? 0) - (before[0] ?? 0);
  return after.some((value, i) => value !== before[i]);
}
const finish = (press: Press) =>
  Promise.all(press.rest.splice(0).map((act) => act()));
const frame = () => new Promise(requestAnimationFrame);

/**
 * Runs `move` now, or once the press under way has ended. `rest` comes after
 * what the press itself does, and is waited for if it opens a menu.
 */
export function useAfterPress(): (
  move: () => void,
  rest?: () => unknown,
) => void {
  const last = useRef<Press | null>(null);
  const end = useCallback((press: Press) => {
    // A click comes right after its press ends, before any timer.
    setTimeout(() => {
      if (press.waiting) return;
      settle(press);
      void finish(press);
    });
  }, []);
  useEffect(() => {
    const down = (event: PointerEvent) => {
      last.current = {
        on: pressable(event.target),
        down: true,
        moves: [],
        rest: [],
        waiting: false,
      };
    };
    // Cancelled, as when a finger's press turns into a scroll, it is over too.
    const up = () => {
      const press = last.current;
      if (!press) return;
      press.down = false;
      end(press);
      // A finger's press moves focus only after it is lifted.
      setTimeout(() => {
        if (last.current === press) last.current = null;
      }, 300);
    };
    const click = (event: MouseEvent) => {
      const press = last.current;
      if (!press) return;
      const moved = settle(press);
      const control =
        event.target instanceof Element && event.target.closest("button, a");
      if (!control) return;
      // What is saved can say so in a line of its own, and move a menu too.
      const opens =
        press.rest.length > 0 && control.matches("[aria-haspopup=menu]");
      if (!moved && !opens) return;
      // The page tells of having scrolled only in its next frame. What opens
      // at the control would be placed too early, and close on hearing it.
      event.preventDefault();
      event.stopImmediatePropagation();
      press.waiting = true;
      void (async () => {
        if (opens) await finish(press);
        await frame();
        await frame();
        control.dispatchEvent(new MouseEvent("click", event));
        await finish(press);
      })();
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", up, true);
    document.addEventListener("click", click, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", up, true);
      document.removeEventListener("click", click, true);
    };
  }, [end]);
  return useCallback(
    (move, rest) => {
      const press = last.current;
      if (!press?.on) {
        move();
        rest?.();
        return;
      }
      press.moves.push(move);
      if (rest) press.rest.push(rest);
      if (!press.down) end(press);
    },
    [end],
  );
}
