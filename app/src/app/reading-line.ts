/**
 * Keeps the line being read where it is while the page takes another width:
 * the prose wraps again, once, and the writer goes on reading.
 */

/** How far down the page a reader's eye is, without a caret to say. */
const EYE = 0.3;

/** The line with the caret, if it can be seen, or the one being read. */
function lineIn(page: HTMLElement): Range | null {
  const box = page.getBoundingClientRect();
  const isSeen = (rect: DOMRect | undefined) =>
    rect !== undefined &&
    rect.height > 0 &&
    rect.top >= box.top &&
    rect.bottom <= box.bottom;
  const selection = document.getSelection();
  if (selection?.focusNode && page.contains(selection.focusNode)) {
    const range = document.createRange();
    range.setStart(selection.focusNode, selection.focusOffset);
    if (isSeen(range.getClientRects()[0])) return range;
  }
  const prose = page.querySelector(".prose")?.getBoundingClientRect() ?? box;
  const x = prose.left + Math.min(prose.width / 2, 120);
  // Between two paragraphs there is no line: look a little further down.
  for (let y = box.top + box.height * EYE; y < box.bottom; y += 12) {
    const at = document.caretPositionFromPoint?.(x, y);
    if (!at || !page.contains(at.offsetNode)) continue;
    const range = document.createRange();
    range.setStart(at.offsetNode, at.offset);
    if (isSeen(range.getClientRects()[0])) return range;
  }
  return null;
}

/** Call it before the page changes width, and what it gives after. */
export function holdReadingLine(page: HTMLElement | null): () => void {
  // At the top, the page's title is what is read, and it stays there.
  if (!page || page.scrollTop === 0) return () => {};
  const line = lineIn(page);
  const before = line?.getClientRects()[0]?.top;
  if (!line || before === undefined) return () => {};
  return () => {
    const after = line.getClientRects()[0]?.top;
    if (after !== undefined) page.scrollTop += after - before;
  };
}
