import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";

/**
 * The box around the scrolling page, which doesn't scroll itself: null
 * until it is in the document, undefined outside the page area.
 */
export const PageFrameContext = createContext<HTMLElement | null | undefined>(
  undefined,
);

/**
 * Puts its children on the page's frame, over the page, so nothing they do
 * can move what is on it, whatever the page around them is laid out as.
 */
export function OnPageFrame({ children }: { children: ReactNode }) {
  const frame = use(PageFrameContext);
  if (frame === null) return null;
  return frame === undefined ? children : createPortal(children, frame);
}

/**
 * Whether the page is at least this wide, for what a narrower one leaves out
 * altogether. What only looks different there is a container query on `pane`,
 * which has the same width. False until there is a page to measure.
 */
export function usePageAtLeast(width: number): boolean {
  const frame = use(PageFrameContext);
  return useSyncExternalStore(
    useCallback(
      (changed) => {
        if (!frame || typeof ResizeObserver === "undefined") return () => {};
        const observer = new ResizeObserver(changed);
        observer.observe(frame);
        return () => observer.disconnect();
      },
      [frame],
    ),
    () => (frame?.clientWidth ?? 0) >= width,
  );
}
