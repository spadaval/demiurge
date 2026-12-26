/**
 * An article's story in time: the events that name it, by the era they fall
 * in, each with the events nested in it. And where in all that the page is
 * being read, from how far down it is scrolled. Pure functions;
 * `./article-page.tsx` and `./horizon-bar.tsx` set them.
 */

import { type Era, eraAt, erasOf, eraYearName } from "~/story/eras";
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
  /** Its year, or years: `14 BT`, `14 BT – 12 BT`. Null without a date. */
  readonly date: string | null;
  /** What else its date says, the year left out: `4 October, dawn`. */
  readonly moment: string | null;
  /** The event it is part of, where that isn't shown around it. */
  readonly within: EventId | null;
  /** The events directly inside it, in story order. */
  readonly nested: readonly DossierEvent[];
  /** Whether something inside it names the article, and so is shown at once. */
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

  const node = (event: TimeEvent, within: EventId | null): DossierEvent => {
    const nested = [...(children.get(event.id) ?? [])]
      .sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0))
      .flatMap((id) => {
        const child = byId.get(id);
        return child ? [node(child, null)] : [];
      });
    const position = worldPosition(story, event.id);
    const oneYear =
      position !== undefined && positionYear(position) === lastYear(position);
    return {
      event,
      role: roles.get(event.id) ?? null,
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
      opens: nested.some((child) => child.role !== null || child.opens),
    };
  };

  /** Whether an event it is part of is shown, and so shows it. */
  const isInside = (id: EventId): boolean => {
    for (let up = parents.get(id); up !== undefined; up = parents.get(up))
      if (roles.has(up)) return true;
    return false;
  };

  /**
   * When an event is, to find its era: by its own date, or by the nearest
   * event it is part of, or by the first one inside it, since each of those
   * is in the same time.
   */
  const placeOf = (id: EventId): Position | undefined => {
    for (let at: EventId | undefined = id; at; at = parents.get(at)) {
      const position = worldPosition(story, at);
      if (position) return position;
    }
    const inside = (parent: EventId): Position[] =>
      (children.get(parent) ?? []).flatMap((child) => {
        const position = worldPosition(story, child);
        return position ? [position] : inside(child);
      });
    return inside(id).sort((a, b) => a.start - b.start)[0];
  };

  const outside =
    eras.length === 0
      ? { id: OUTSIDE, title: "Events" }
      : { id: OUTSIDE, title: "Outside any era" };
  const found = new Map<
    string,
    { title: string; events: DossierEvent[]; places: Position[] }
  >();
  for (const event of ordered) {
    if (!roles.has(event.id) || isInside(event.id)) continue;
    const place = placeOf(event.id);
    const era: Era | undefined = place && eraAt(place.start, eras);
    const chapter = !place
      ? { id: UNPLACED, title: "Unplaced" }
      : era
        ? { id: `era-${era.id}`, title: era.name }
        : outside;
    const into = found.get(chapter.id) ?? {
      title: chapter.title,
      events: [],
      places: [],
    };
    into.events.push(node(event, parents.get(event.id) ?? null));
    if (place) into.places.push(place);
    found.set(chapter.id, into);
  }

  const spanOf = (places: readonly Position[]): string | null => {
    if (places.length === 0) return null;
    const from = Math.min(...places.map(positionYear));
    const to = Math.max(...places.map(lastYear));
    return years(from, to, yearName);
  };
  const first = (places: readonly Position[]) =>
    Math.min(Number.POSITIVE_INFINITY, ...places.map(({ start }) => start));
  return {
    chapters: [...found]
      .sort(([, a], [, b]) => {
        const [x, y] = [first(a.places), first(b.places)];
        return x === y ? 0 : x - y;
      })
      .map(([id, { title, events, places }]) => ({
        id,
        title,
        span: events.length > 1 ? spanOf(places) : null,
        events,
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
