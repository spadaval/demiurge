/**
 * An article's story in time: the events that name it or change something
 * about it, by the era they fall in, each with the events nested in it. And where in all that the page is
 * being read, from how far down it is scrolled. Pure functions;
 * `./article-page.tsx` and `./horizon-bar.tsx` set them.
 */

import { type Era, eraAt, erasOf, eraYearName } from "~/story/eras";
import { changesOf, type Predicate } from "~/story/event-changes";
import { eventsInStoryOrder } from "~/story/order";
import { formatRef } from "~/story/refs";
import { describePosition } from "~/story/render";
import type { Ref, Story } from "~/story/story";
import { resolveEventHierarchy } from "~/time/hierarchy";
import type { EventId, Position, TimeEvent } from "~/time/timeline";
import { momentInYear, positionYear, worldPosition } from "./inspector-model";

export interface DossierEvent {
  readonly event: TimeEvent;
  /** The article's part in it: null when the event doesn't name it. */
  readonly role: string | null;
  /** What it changed about the article, each with its verb first. */
  readonly predicates: readonly Predicate[];
  /** Its year, or years: `14 BT`, `14 BT – 12 BT`. Null without a date. */
  readonly date: string | null;
  /** What else its date says, the year left out: `4 October, dawn`. */
  readonly moment: string | null;
  /** The event it is part of, where that isn't shown around it. */
  readonly within: EventId | null;
  /** The events directly inside it, in story order. */
  readonly nested: readonly DossierEvent[];
  /** Whether something inside it is about the article, and so is shown at
   * once. */
  readonly opens: boolean;
}

export interface EraChapter {
  readonly id: string;
  readonly title: string;
  /** From the first of its events to the last, when that is more than one
   * date. */
  readonly span: string | null;
  readonly events: readonly DossierEvent[];
}

export interface Dossier {
  /** In the order of time, and last what has no date. */
  readonly chapters: readonly EraChapter[];
  /** From the article's first dated event to its last. */
  readonly span: string | null;
}

export const UNPLACED = "unplaced";
const OUTSIDE = "outside";

/** The last whole year a span touches: it may end as the next one begins. */
const lastYear = (position: Position): number =>
  Math.max(positionYear(position), Math.ceil(position.end) - 1);

function years(
  from: number,
  to: number,
  yearName: (year: number) => string,
): string {
  return from === to ? yearName(from) : `${yearName(from)} – ${yearName(to)}`;
}

/** When the first of these begins; without any, after everything. */
const startOf = (places: readonly Position[]): number =>
  Math.min(Number.POSITIVE_INFINITY, ...places.map(({ start }) => start));

/**
 * Those with a start in the order of it, ties as they came. One without keeps
 * its place among them, which is all that is known of when it was.
 */
function byStart<T>(items: readonly T[], start: (item: T) => number): T[] {
  const dated = items
    .map((item) => ({ item, at: start(item) }))
    .filter(({ at }) => Number.isFinite(at));
  const sorted = [...dated].sort((a, b) => a.at - b.at).values();
  const known = new Set(dated.map(({ item }) => item));
  return items.map((item) =>
    known.has(item) ? (sorted.next().value?.item ?? item) : item,
  );
}

export function dossierOf(story: Story, subject: Ref): Dossier {
  const eras = erasOf(story);
  const inYears = story.timeline.worldUnit === "year";
  const named = eraYearName(eras);
  const yearName = (year: number) =>
    named(year) ??
    (inYears ? `${year}` : `${story.timeline.worldUnit} ${year}`);
  const { parents, children } = resolveEventHierarchy(story.timeline.events);
  const ordered = eventsInStoryOrder(story);
  const order = new Map(ordered.map(({ id }, i) => [id, i]));
  const byId = new Map(ordered.map((event) => [event.id, event]));

  const own = formatRef(subject);
  const roles = new Map<EventId, string>();
  for (const { event, who, role } of story.participants)
    if (formatRef(who) === own && byId.has(event))
      roles.set(
        event,
        [roles.get(event), role.trim()].filter(Boolean).join(", "),
      );

  const changes = changesOf(story, subject);
  /** Whether an event is part of the article's story. */
  const isOwn = (id: EventId) => roles.has(id) || changes.has(id);

  /** An event's own date, or else the dates of what is inside it. */
  const datesOf = (id: EventId): readonly Position[] => {
    const own = worldPosition(story, id);
    return own ? [own] : (children.get(id) ?? []).flatMap(datesOf);
  };

  const node = (event: TimeEvent, within: EventId | null): DossierEvent => {
    const inside = [...(children.get(event.id) ?? [])].sort(
      (a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0),
    );
    const nested = byStart(inside, (id) => startOf(datesOf(id))).flatMap(
      (id) => {
        const child = byId.get(id);
        return child ? [node(child, null)] : [];
      },
    );
    const position = worldPosition(story, event.id);
    const oneYear =
      position !== undefined && positionYear(position) === lastYear(position);
    return {
      event,
      role: roles.get(event.id) ?? null,
      predicates: changes.get(event.id) ?? [],
      date: !position
        ? null
        : inYears
          ? years(positionYear(position), lastYear(position), yearName)
          : describePosition(story, { ...position, precision: null }),
      moment: !position
        ? null
        : inYears && oneYear
          ? momentInYear(story, position)
          : position.precision,
      within,
      nested,
      opens: nested.some((child) => isOwn(child.event.id) || child.opens),
    };
  };

  /** Whether an event it is part of is shown, and so shows it. */
  const isInside = (id: EventId): boolean => {
    for (let up = parents.get(id); up !== undefined; up = parents.get(up))
      if (isOwn(up)) return true;
    return false;
  };

  /**
   * When an event is, to find its era and its place there: by its own date,
   * or by those inside it, which are what the page shows, or else by the
   * nearest event it is part of. Each of those is in the same time.
   */
  const placesOf = (id: EventId): readonly Position[] => {
    const dates = datesOf(id);
    if (dates.length > 0) return dates;
    for (let up = parents.get(id); up !== undefined; up = parents.get(up)) {
      const position = worldPosition(story, up);
      if (position) return [position];
    }
    return [];
  };

  const outside =
    eras.length === 0
      ? { id: OUTSIDE, title: "Events" }
      : { id: OUTSIDE, title: "Outside any era" };
  const found = new Map<
    string,
    {
      title: string;
      roots: { event: TimeEvent; start: number }[];
      places: Position[];
    }
  >();
  for (const event of ordered) {
    if (!isOwn(event.id) || isInside(event.id)) continue;
    const places = placesOf(event.id);
    const start = startOf(places);
    const era: Era | undefined =
      places.length > 0 ? eraAt(start, eras) : undefined;
    const chapter = !places.length
      ? { id: UNPLACED, title: "Unplaced" }
      : era
        ? { id: `era-${era.id}`, title: era.name }
        : outside;
    const into = found.get(chapter.id) ?? {
      title: chapter.title,
      roots: [],
      places: [],
    };
    into.roots.push({ event, start });
    into.places.push(...places);
    found.set(chapter.id, into);
  }

  const spanOf = (places: readonly Position[]): string | null => {
    if (places.length === 0) return null;
    const from = Math.min(...places.map(positionYear));
    const to = Math.max(...places.map(lastYear));
    return years(from, to, yearName);
  };
  return {
    chapters: [...found]
      .sort(([, a], [, b]) => {
        const [x, y] = [startOf(a.places), startOf(b.places)];
        return x === y ? 0 : x - y;
      })
      .map(([id, { title, roots, places }]) => ({
        id,
        title,
        span: places.length > 1 ? spanOf(places) : null,
        events: byStart(roots, ({ start }) => start).map(({ event }) =>
          node(event, parents.get(event.id) ?? null),
        ),
      })),
    span: spanOf([...found.values()].flatMap(({ places }) => places)),
  };
}

// ── Where the page is being read ─────────────────────────────────────────

/** How far down the window a reader's eye rests while there is more to come. */
const EYE = 0.3;

/**
 * The height in the window of the line being read. It is a third of the way
 * down, but starts at the top and ends at the foot, so that everything on the
 * page is read at some point of the scroll, however short the page's last
 * part, or the page, is.
 */
export function eyeLine(
  scrolled: number,
  { room, height }: { room: number; height: number },
): number {
  if (room <= 0) return 0;
  const at = Math.min(Math.max(scrolled, 0), room);
  if (room < height) return (at / room) * height;
  const rest = height * EYE;
  const left = room - at;
  return at < rest ? at : left < height - rest ? height - left : rest;
}
