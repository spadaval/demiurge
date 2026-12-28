/**
 * What lies over the prose (beat headers, notes, agents' marks, the caret's
 * actions) is placed by measuring the prose, so it has to be placed again
 * whenever a paragraph moves. The sizes of the sheet and the prose say most of
 * that. The rest is said by whoever moves paragraphs without changing either:
 * one header closing as another opens, or a beat folding beside notes that
 * keep the page as tall.
 */
import { type RefObject, useEffect, useRef } from "react";
import { flushSync } from "react-dom";

const MOVED = "prosemoved";

/** Says that paragraphs in this sheet have moved. Call it before paint. */
export const proseMoved = (sheet: Element | null | undefined) =>
  sheet?.dispatchEvent(new Event(MOVED));

/**
 * Calls `measure` when the paragraphs of the sheet around `inside` have moved,
 * in the same frame. An edit is the caller's to follow, by the editor version.
 */
export function useProseMoves(
  inside: RefObject<Element | null>,
  measure: () => void,
) {
  const now = useRef(measure);
  now.current = measure;
  useEffect(() => {
    const sheet = inside.current?.closest(".sheet");
    if (!sheet) return;
    const moved = () => now.current();
    sheet.addEventListener(MOVED, moved);
    // Drawn now, not a frame after the text that moved.
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(() => flushSync(moved));
    observer?.observe(sheet);
    const prose = sheet.querySelector(".prose");
    if (prose) observer?.observe(prose);
    // A font can change where lines break and leave as many of them.
    let current = true;
    void document.fonts?.ready.then(() => current && moved());
    return () => {
      current = false;
      sheet.removeEventListener(MOVED, moved);
      observer?.disconnect();
    };
  }, [inside]);
}
