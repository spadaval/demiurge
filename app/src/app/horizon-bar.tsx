/**
 * The slim bar that stays over an article while its story scrolls under it:
 * the name, the date being read, a way to each era, and how far down the
 * page is. It reads all of that off the page as it scrolls, by the marks the
 * page carries: `data-horizon` on each part it can go to, and `data-event` on
 * each event, whose dates it is given.
 */
import { type RefObject, useEffect, useRef, useState } from "react";
import { eyeLine } from "./dossier-model";
import { useMediaQuery } from "./media";

export interface HorizonStop {
  /** The part's `data-horizon`. */
  readonly id: string;
  readonly label: string;
}

/** What the bar says of an event while it is the one being read. */
export interface HorizonMoment {
  readonly date: string;
  readonly label: string;
}

interface Reading {
  readonly stop: string | null;
  readonly event: string | null;
}

const NOWHERE: Reading = { stop: null, event: null };

const marked = (page: ParentNode, name: "horizon" | "event") =>
  [...page.querySelectorAll<HTMLElement>(`[data-${name}]`)].filter(
    // What is folded away isn't being read.
    (part) => !part.closest("details:not([open]) > :not(summary)"),
  );

export function HorizonBar({
  root,
  name,
  span,
  stops,
  moments,
}: {
  /** The article the bar stands over. */
  root: RefObject<HTMLElement | null>;
  name: string;
  /** From its first date to its last, said until an event is being read. */
  span: string | null;
  /** In the page's order. */
  stops: readonly HorizonStop[];
  /** The events that have a date. */
  moments: ReadonlyMap<string, HorizonMoment>;
}) {
  const bar = useRef<HTMLElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const progress = useRef<HTMLDivElement>(null);
  const [{ stop, event }, setReading] = useState(NOWHERE);
  /** The part just gone to, which is the one being read until the writer
   * scrolls: a short one can't always reach the top. */
  const chosen = useRef<string | null>(null);
  const measure = useRef(() => {});
  const still = useMediaQuery("(prefers-reduced-motion: reduce)");

  useEffect(() => {
    const article = root.current;
    const page = article?.closest<HTMLElement>(".page");
    if (!article || !page) return;
    const read = () => {
      const height = page.clientHeight;
      const room = page.scrollHeight - height;
      if (progress.current)
        progress.current.style.transform = `scaleX(${room > 0 ? Math.min(1, page.scrollTop / room) : 0})`;
      const top = page.getBoundingClientRect().top;
      const eye = top + eyeLine(page.scrollTop, { room, height });
      const passed = (parts: HTMLElement[]) =>
        parts.filter((part) => part.getBoundingClientRect().top <= eye).at(-1);
      const parts = marked(article, "horizon");
      const part =
        parts.find((each) => each.dataset.horizon === chosen.current) ??
        passed(parts) ??
        parts[0];
      const events = part ? marked(part, "event") : [];
      const at = chosen.current === null ? passed(events) : undefined;
      const now: Reading = {
        stop: part?.dataset.horizon ?? null,
        event: (at ?? events[0])?.dataset.event ?? null,
      };
      setReading((was) =>
        was.stop === now.stop && was.event === now.event ? was : now,
      );
    };
    measure.current = read;
    let frame = 0;
    const soon = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(read);
    };
    const release = () => {
      chosen.current = null;
    };
    read();
    page.addEventListener("scroll", soon, { passive: true });
    const hands = ["wheel", "touchmove", "pointerdown", "keydown"] as const;
    for (const hand of hands)
      page.addEventListener(hand, release, { passive: true });
    // Writing, unfolding and another width all move what is on the page.
    const size =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(soon);
    size?.observe(article);
    size?.observe(page);
    return () => {
      cancelAnimationFrame(frame);
      page.removeEventListener("scroll", soon);
      for (const hand of hands) page.removeEventListener(hand, release);
      size?.disconnect();
    };
  }, [root]);

  // The era being read stays in sight in a strip too narrow for all of them.
  useEffect(() => {
    const list = strip.current;
    const item = list?.querySelector<HTMLElement>("[aria-current]");
    if (!list || !item || stop === null) return;
    list.scrollTo?.({
      left: item.offsetLeft - (list.clientWidth - item.offsetWidth) / 2,
      behavior: still ? "auto" : "smooth",
    });
  }, [stop, still]);

  const go = (id: string) => {
    const article = root.current;
    const page = article?.closest<HTMLElement>(".page");
    const part = article?.querySelector<HTMLElement>(
      `[data-horizon="${CSS.escape(id)}"]`,
    );
    if (!page || !part) return;
    chosen.current = id;
    measure.current();
    const first = stops[0]?.id === id;
    page.scrollTo({
      top: first
        ? 0
        : page.scrollTop +
          part.getBoundingClientRect().top -
          page.getBoundingClientRect().top -
          (bar.current?.offsetHeight ?? 0) +
          // The rule over it goes under the bar, which has its own.
          1,
      behavior: still ? "auto" : "smooth",
    });
    // The keyboard and a screen reader go on from there.
    part.focus({ preventScroll: true });
  };

  const moment = event === null ? undefined : moments.get(event);
  const date = moment?.date ?? (stop === stops[0]?.id ? span : null);
  return (
    <header className="horizon-bar" ref={bar}>
      <div className="horizon-inner">
        {/* The page's title, said again only for the eye. */}
        <span className="horizon-name" aria-hidden="true">
          {name}
        </span>
        {date !== null && (
          <span className="horizon-now">
            <span className="tabular time">{date}</span>
            {moment && <span className="horizon-event">{moment.label}</span>}
          </span>
        )}
        {stops.length > 1 && (
          <nav className="horizon-stops" aria-label="Eras" ref={strip}>
            {stops.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-current={stop === id ? "true" : undefined}
                onClick={() => go(id)}
              >
                {label}
              </button>
            ))}
          </nav>
        )}
      </div>
      <div className="horizon-progress" ref={progress} aria-hidden="true" />
    </header>
  );
}
