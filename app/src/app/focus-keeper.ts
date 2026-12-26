/**
 * Keeps the keyboard where the writer was when what they were on goes: a form
 * that saved, a button that made way for another, a row that was removed. The
 * browser drops focus to the page's top then, and the next Tab starts over.
 *
 * It is the net under each control's own choice of where focus goes: it acts
 * only when nothing else has, and only while the page around the control still
 * stands. A page the writer left takes its focus with it.
 */

/** A field's `ref`: puts focus in it as it opens, as `autoFocus` does. */
export const focusOnOpen = (field: HTMLElement | null) => field?.focus();

/** What focus may be kept in. Outside it, whatever took its place decides. */
const REGIONS =
  ".page > *, .event-panel, .document-tools, .review-dock, .co-author-body, .co-author-foot, dialog";
const CONTROLS =
  "a[href], button:not(:disabled), summary, [tabindex='0']:not([contenteditable])";

interface Place {
  readonly element: Element;
  /** Its ancestors up to its region, nearest first, each with what follows. */
  readonly around: readonly {
    readonly parent: Element;
    readonly next: readonly Element[];
  }[];
}

function placeOf(element: Element): Place | null {
  const region = element.closest(REGIONS);
  if (!region) return null;
  const around: { parent: Element; next: Element[] }[] = [];
  for (let at = element; at !== region; ) {
    const parent = at.parentElement;
    if (!parent) return null;
    const next: Element[] = [];
    for (let s = at.nextElementSibling; s; s = s.nextElementSibling)
      next.push(s);
    around.push({ parent, next });
    at = parent;
  }
  return { element, around };
}

const visible = (element: Element) =>
  !element.closest("[hidden], [inert]") &&
  (element as HTMLElement).checkVisibility?.({ visibilityProperty: true }) !==
    false;

/** The control nearest to where it was: the next one, or else the last. */
export function nearest({ around }: Place): HTMLElement | null {
  for (const { parent, next } of around) {
    if (!parent.isConnected) continue;
    const controls = [...parent.querySelectorAll<HTMLElement>(CONTROLS)].filter(
      visible,
    );
    if (controls.length === 0) continue;
    const after = next.find((s) => s.isConnected);
    return (
      (after &&
        controls.find(
          (c) =>
            after === c ||
            after.contains(c) ||
            after.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING,
        )) ??
      controls.at(-1) ??
      null
    );
  }
  return null;
}

/** Starts keeping focus; returns what stops it. */
export function keepFocus(): () => void {
  let last: Place | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const lost = () =>
    last !== null &&
    !last.element.isConnected &&
    (document.activeElement === document.body ||
      document.activeElement === null);
  const onFocus = ({ target }: FocusEvent) => {
    last = target instanceof Element ? placeOf(target) : null;
  };
  // Leaving a control that still stands is the writer's own doing.
  const onBlur = ({ relatedTarget }: FocusEvent) => {
    if (relatedTarget !== null) return;
    const left = last;
    queueMicrotask(() => {
      if (last === left && left?.element.isConnected) last = null;
    });
  };
  const observer = new MutationObserver(() => {
    if (!lost()) return;
    clearTimeout(timer);
    // Whoever removed it may still be about to put focus somewhere.
    timer = setTimeout(() => {
      if (!lost() || !last) return;
      const to = nearest(last);
      last = null;
      to?.focus({ preventScroll: true });
    }, 60);
  });
  document.addEventListener("focusin", onFocus);
  document.addEventListener("focusout", onBlur);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    clearTimeout(timer);
    observer.disconnect();
    document.removeEventListener("focusin", onFocus);
    document.removeEventListener("focusout", onBlur);
  };
}
