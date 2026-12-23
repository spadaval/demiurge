import { createContext, type ReactNode, use } from "react";
import { createPortal } from "react-dom";

/**
 * The box around a pane's scrolling page, which doesn't scroll itself: null
 * until it is in the document, undefined outside a pane.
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
