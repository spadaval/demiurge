/**
 * Which event is part of which (`TimeEvent.parentEventId`), as a forest.
 *
 * A command never makes an event part of itself or of something inside it,
 * and never names a parent that isn't there. Sync can: two devices, each
 * offline, make A part of B and B part of A, in two records that merge
 * cleanly; or one removes an event while the other puts one inside it. Such
 * a world must still open, and every device must read it the same way, so
 * the stored parents are resolved here rather than refused or rewritten:
 * - a loop is cut at its largest event ID, by code unit, which counts as part
 *   of nothing until the writer chooses, and is reported as a problem;
 * - a parent that isn't an event of the timeline counts as none.
 *
 * Read an event's parent through this, never from the field.
 */

import type { TimelineProblem } from "./chronology";
import type { EventId, TimeEvent } from "./timeline";

export interface EventHierarchy {
  /** Each nested event's parent. No loops, and every parent exists. */
  readonly parents: ReadonlyMap<EventId, EventId>;
  /** The events directly inside each parent, in the timeline's order. */
  readonly children: ReadonlyMap<EventId, readonly EventId[]>;
  /** One for each loop that was cut, in order of the event it was cut at. */
  readonly problems: readonly TimelineProblem[];
}

/** By the list itself, which no edit changes in place. */
const resolved = new WeakMap<readonly TimeEvent[], EventHierarchy>();

/** Linear in the number of events, once for each list of them. */
export function resolveEventHierarchy(
  events: readonly TimeEvent[],
): EventHierarchy {
  let hierarchy = resolved.get(events);
  if (hierarchy === undefined) {
    hierarchy = resolve(events);
    resolved.set(events, hierarchy);
  }
  return hierarchy;
}

function resolve(events: readonly TimeEvent[]): EventHierarchy {
  const ids = new Set(events.map(({ id }) => id));
  const parents = new Map<EventId, EventId>();
  for (const { id, parentEventId } of events)
    if (parentEventId !== undefined && ids.has(parentEventId))
      parents.set(id, parentEventId);

  const cycles: EventId[][] = [];
  const done = new Set<EventId>();
  for (const { id } of events) {
    // Each event has one parent, so walking up from any event either ends or
    // meets the walk itself: that part of it is the loop.
    const walk: EventId[] = [];
    const onWalk = new Map<EventId, number>();
    let at: EventId | undefined = id;
    while (at !== undefined && !done.has(at) && !onWalk.has(at)) {
      onWalk.set(at, walk.length);
      walk.push(at);
      at = parents.get(at);
    }
    const from = at === undefined ? undefined : onWalk.get(at);
    if (from !== undefined) cycles.push(walk.slice(from));
    for (const seen of walk) done.add(seen);
  }

  const problems = cycles
    .map((cycle): TimelineProblem & { kind: "event_cycle" } => {
      const severed = cycle.reduce((a, b) => (b > a ? b : a));
      parents.delete(severed);
      const start = cycle.indexOf(severed);
      const inOrder = [...cycle.slice(start), ...cycle.slice(0, start)];
      return {
        kind: "event_cycle",
        events: inOrder,
        severed,
        message: eventCycleMessage(inOrder),
      };
    })
    .sort((a, b) => (a.severed < b.severed ? -1 : 1));

  const children = new Map<EventId, EventId[]>();
  for (const id of ids) {
    const parent = parents.get(id);
    if (parent === undefined) continue;
    const siblings = children.get(parent);
    if (siblings === undefined) children.set(parent, [id]);
    else siblings.push(id);
  }
  return { parents, children, problems };
}

/** What a loop's problem says of its events, the one it was cut at first. */
export function eventCycleMessage(events: readonly string[]): string {
  const [severed = "", ...rest] = events;
  return `Events are recorded as part of each other, in a circle: ${[severed, ...rest, severed].join(" is part of ")}. ${severed} counts as part of nothing until you change what it is part of`;
}

/**
 * Whether `event` is `ancestor` or is recorded somewhere inside it. A loop
 * that a merge made ends the walk rather than running forever.
 */
export function eventWithin(
  events: readonly TimeEvent[],
  event: EventId,
  ancestor: EventId,
): boolean {
  const parents = new Map(events.map((e) => [e.id, e.parentEventId]));
  const seen = new Set<EventId>();
  let at: EventId | undefined = event;
  while (at !== undefined && !seen.has(at)) {
    if (at === ancestor) return true;
    seen.add(at);
    at = parents.get(at);
  }
  return false;
}

/** The event, part of `parent`, or of nothing when it is undefined. */
export function inParent(
  { parentEventId: _, ...event }: TimeEvent,
  parent: EventId | undefined,
): TimeEvent {
  return parent === undefined ? event : { ...event, parentEventId: parent };
}

/**
 * The events without `id`. What was directly inside it moves up to what it
 * was itself part of, as a removed folder's contents do. That goes by the
 * resolved parents, so removing one event of a loop changes nothing about
 * how the others are nested.
 */
export function withoutEvent(
  events: readonly TimeEvent[],
  id: EventId,
): TimeEvent[] {
  const up = resolveEventHierarchy(events).parents.get(id);
  return events
    .filter((event) => event.id !== id)
    .map((event) =>
      event.parentEventId === id
        ? inParent(event, up === event.id ? undefined : up)
        : event,
    );
}
