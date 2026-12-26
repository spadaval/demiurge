/**
 * The World Timeline's reading of the story: its events by era, nested as the
 * writer nested them, the order they stand in, and what a date typed on a row
 * or a row dragged to another place changes. Pure functions of a `Story`.
 */

import { err, ok, type Result } from "neverthrow";
import type { StoryCommand } from "~/story/commands";
import type { Contradiction } from "~/story/contradictions";
import {
  type Era,
  eraAt,
  eraIn,
  erasOf,
  eraYearName,
  parseEraWhen,
  writeEraWhen,
} from "~/story/eras";
import { eventsInStoryOrder } from "~/story/order";
import { describePosition } from "~/story/render";
import type { Story } from "~/story/story";
import { refLabel } from "~/story/touches";
import {
  type Chronology,
  compareEvents,
  compileChronology,
} from "~/time/chronology";
import { applyTimelineCommand, type TimelineCommand } from "~/time/commands";
import { type EventHierarchy, resolveEventHierarchy } from "~/time/hierarchy";
import {
  type Constraint,
  type EventId,
  type Position,
  type Timeline,
  type TimeRelation,
  WORLD_FRAME,
} from "~/time/timeline";
import {
  type EventRow,
  eventRows,
  momentInYear,
  positionYear,
} from "./inspector-model";

// ── Groups ───────────────────────────────────────────────────────────────

/** An event and, in order, the events directly inside it. */
export interface TimelineNode {
  readonly row: EventRow;
  readonly nested: readonly TimelineNode[];
}

/** The events of one era, or those with a date in none, or with no date. */
export type TimelineGroup<T> = { readonly key: string; readonly items: T[] } & (
  | { readonly kind: "era"; readonly era: Era }
  /** On the clock, at a time no era counts. */
  | { readonly kind: "outside" }
  | { readonly kind: "unplaced" }
);

export interface WorldTimeline {
  /** Events that are part of nothing, by their own dates, each with what is
   * inside it. */
  readonly spine: readonly TimelineGroup<TimelineNode>[];
  /** Every event by its own date, nested or not. Worked out when asked for:
   * comparing every two events costs as much again as the spine. */
  readonly table: () => readonly TimelineGroup<EventRow>[];
  readonly hierarchy: EventHierarchy;
}

export function worldTimeline(
  story: Story,
  contradictions: readonly Contradiction[],
): WorldTimeline {
  const { placed, unplaced } = eventRows(story, contradictions);
  const rows = new Map(
    [...placed, ...unplaced].map((row) => [row.event.id, row]),
  );
  const hierarchy = resolveEventHierarchy(story.timeline.events);
  const order = eventOrder(story);
  const rowsOf = (ids: readonly EventId[]) =>
    order(ids).flatMap((id) => rows.get(id) ?? []);
  // `resolveEventHierarchy` leaves no loop, so this always ends.
  const node = (row: EventRow): TimelineNode => ({
    row,
    nested: rowsOf(hierarchy.children.get(row.event.id) ?? []).map(node),
  });
  const spine = groupIds(story, rootsOf(story, hierarchy)).map((group) => ({
    ...group,
    items: rowsOf(group.items).map(node),
  }));
  const table = () => {
    const down = ({ row, nested }: TimelineNode): EventId[] => [
      row.event.id,
      ...nested.flatMap(down),
    ];
    // What starts together stands as the spine has it: an event, then what is
    // inside it.
    const start = (id: EventId) =>
      rows.get(id)?.position?.start ?? Number.MAX_VALUE;
    const flat = eventOrder(
      story,
      spine
        .flatMap(({ items }) => items.flatMap(down))
        .sort((a, b) => start(a) - start(b)),
    );
    return groupIds(story, [...rows.keys()]).map((group) => ({
      ...group,
      items: flat(group.items).flatMap((id) => rows.get(id) ?? []),
    }));
  };
  return { spine, table, hierarchy };
}

const rootsOf = (story: Story, hierarchy: EventHierarchy) =>
  story.timeline.events
    .map(({ id }) => id)
    .filter((id) => !hierarchy.parents.has(id));

const positionsOf = (story: Story): ReadonlyMap<EventId, Position> =>
  new Map(
    story.timeline.positions
      .filter((p) => p.frame === WORLD_FRAME)
      .map((p) => [p.event, p]),
  );

/** The events by the era their own date starts in, the eras as time has them. */
function groupIds(
  story: Story,
  ids: readonly EventId[],
): TimelineGroup<EventId>[] {
  const eras = erasOf(story);
  const positions = positionsOf(story);
  const groups = new Map<
    string,
    { group: TimelineGroup<EventId>; at: number }
  >();
  for (const id of ids) {
    const start = positions.get(id)?.start;
    const era = start === undefined ? undefined : eraAt(start, eras);
    const at = start ?? Number.POSITIVE_INFINITY;
    const key = era
      ? `era:${era.id}`
      : start === undefined
        ? "unplaced"
        : "outside";
    const known = groups.get(key);
    if (known) {
      known.group.items.push(id);
      known.at = Math.min(known.at, at);
      continue;
    }
    const items = [id];
    groups.set(key, {
      at,
      group: era
        ? { kind: "era", key, era, items }
        : { kind: start === undefined ? "unplaced" : "outside", key, items },
    });
  }
  return [...groups.values()]
    .sort((a, b) => a.at - b.at)
    .map(({ group }) => group);
}

// ── Order ────────────────────────────────────────────────────────────────

/** The events a constraint orders, the earlier one first. */
const pairOf = ({ relation, a, b }: Constraint) =>
  relation === "before"
    ? ([a, b] as const)
    : relation === "after"
      ? ([b, a] as const)
      : undefined;

const known = (chronology: Chronology, a: EventId, b: EventId) =>
  compareEvents(chronology, a, b) === "before";

/**
 * How a list of events stands: by what is known of their order, and where
 * nothing is, by date, by cause and then by name. An event set right after
 * another stands right after it, so that a row dropped between two others is
 * found there, although what the rest have between them is unknown.
 */
function eventOrder(
  story: Story,
  /** Dates, causes and names alone. What is said of the order goes first. */
  plain: readonly EventId[] = eventsInStoryOrder({
    ...story,
    timeline: { ...story.timeline, constraints: [] },
  }).map(({ id }) => id),
): (ids: readonly EventId[]) => EventId[] {
  const chronology = compileChronology(story.timeline, []);
  const positions = positionsOf(story);
  const rank = new Map(
    [
      ...plain.filter((id) => positions.has(id)),
      ...plain.filter((id) => !positions.has(id)),
    ].map((id, i) => [id, i]),
  );
  const next = new Map<EventId, EventId[]>();
  for (const constraint of story.timeline.constraints) {
    const pair = pairOf(constraint);
    if (pair) next.set(pair[0], [...(next.get(pair[0]) ?? []), pair[1]]);
  }
  return (ids) => {
    const own = (id: EventId) => rank.get(id) ?? ids.length;
    const among = new Set(ids);
    // One with no place of its own stands just before what it comes before.
    const place = new Map(
      ids.map((id) => [
        id,
        Math.min(
          own(id),
          ...(next.get(id) ?? []).filter((b) => among.has(b)).map(own),
        ),
      ]),
    );
    const by = (a: EventId, b: EventId) =>
      (place.get(a) ?? 0) - (place.get(b) ?? 0) || own(a) - own(b);
    const waiting = new Map(
      ids.map((id) => [
        id,
        ids.filter((other) => other !== id && known(chronology, other, id))
          .length,
      ]),
    );
    const left = [...ids].sort(by);
    const order: EventId[] = [];
    while (left.length > 0) {
      const after = next.get(order.at(-1) ?? "") ?? [];
      const free = (id: EventId) => waiting.get(id) === 0;
      const at = [
        left.findIndex((id) => free(id) && after.includes(id)),
        left.findIndex(free),
      ].find((i) => i !== -1);
      const [id] = left.splice(at ?? 0, 1);
      if (id === undefined) break;
      order.push(id);
      for (const other of left)
        if (known(chronology, id, other))
          waiting.set(other, (waiting.get(other) ?? 0) - 1);
    }
    return order;
  };
}

/** The events `event` stands among on the spine, itself included, in order. */
export function siblingsOf(story: Story, event: EventId): EventId[] {
  const hierarchy = resolveEventHierarchy(story.timeline.events);
  const parent = hierarchy.parents.get(event);
  const ids =
    parent === undefined
      ? groupIds(story, rootsOf(story, hierarchy)).find((group) =>
          group.items.includes(event),
        )?.items
      : hierarchy.children.get(parent);
  return ids === undefined ? [] : eventOrder(story)(ids);
}

const named = (story: Story, id: EventId) =>
  `“${refLabel(story, { kind: "event", id })}”`;

/**
 * What puts `event` right before or after `beside`, among the events it
 * stands with. It says that `event` comes after the one now before it and
 * before the one now after it, and takes back what said otherwise. The two it
 * stood between keep the order they had through it. What a date already says
 * isn't said again, and a date is never changed: a place it rules out is
 * refused, with why.
 */
export function moveEvent(
  story: Story,
  event: EventId,
  { beside, after }: { readonly beside: EventId; readonly after: boolean },
  newId: () => string,
): Result<StoryCommand[], string> {
  const order = siblingsOf(story, event);
  const others = order.filter((id) => id !== event);
  const target = others.indexOf(beside);
  if (target === -1 || others.length === order.length)
    return err("An event moves only among those it stands with");
  const index = target + Number(after);
  const wanted = [...others.slice(0, index), event, ...others.slice(index)];
  if (wanted.every((id, i) => id === order[i])) return ok([]);
  const place = new Map(wanted.map((id, i) => [id, i]));
  const at = (id: EventId) => place.get(id) ?? -1;

  const clock = compileChronology({ ...story.timeline, constraints: [] }, []);
  const against = others.find((id) =>
    at(id) < index ? known(clock, event, id) : known(clock, id, event),
  );
  if (against !== undefined)
    return err(
      `${named(story, event)} is dated ${at(against) < index ? "before" : "after"} ${named(story, against)}. Change the date to move it past`,
    );

  const { timeline } = story;
  let { constraints } = timeline;
  const compiled = (now = constraints) =>
    compileChronology({ ...timeline, constraints: now }, []);
  const say = (a: EventId | undefined, b: EventId | undefined) => {
    if (a === undefined || b === undefined || known(compiled(), a, b)) return;
    constraints = [
      ...constraints,
      {
        id: newId(),
        a,
        relation: "before",
        b,
        duration: null,
        authority: { level: "asserted" },
      },
    ];
  };

  // What the new place says isn't so.
  const before = compiled();
  constraints = constraints.filter((constraint) => {
    const pair = pairOf(constraint);
    return (
      !pair?.includes(event) ||
      !pair.every((id) => place.has(id)) ||
      at(pair[0]) < at(pair[1])
    );
  });
  const now = compiled();
  others.forEach((id, i) => {
    const last = others[i - 1];
    if (last !== undefined && known(before, last, id) && !known(now, last, id))
      say(last, id);
  });
  const [last, next] = [wanted[index - 1], wanted[index + 1]];
  say(last, event);
  say(event, next);

  // What stood between the old neighbours, and between the new ones, now
  // follows from the rest. One with a gap says more than the order.
  const from = order.indexOf(event);
  const spliced = [
    [order[from - 1], event],
    [event, order[from + 1]],
    [last, next],
  ];
  for (const constraint of timeline.constraints) {
    const pair = pairOf(constraint);
    if (
      !pair ||
      constraint.duration !== null ||
      !spliced.some(([a, b]) => a === pair[0] && b === pair[1])
    )
      continue;
    const without = constraints.filter(({ id }) => id !== constraint.id);
    if (known(compiled(without), ...pair)) constraints = without;
  }

  // Where that isn't enough for the list to stand as it was left, the event
  // that would slip ahead is held after the one above it.
  for (const _ of wanted) {
    const shown = eventOrder({
      ...story,
      timeline: { ...timeline, constraints },
    })(wanted);
    const slipped = shown.find((id, i) => id !== wanted[i]);
    if (slipped === undefined) break;
    say(wanted[at(slipped) - 1], slipped);
  }

  const were = new Set(timeline.constraints);
  const are = new Set(constraints);
  const commands = [
    ...timeline.constraints
      .filter((c) => !are.has(c))
      .map(({ id }) => ({ type: "removeConstraint", id }) as const),
    ...constraints
      .filter((c) => !were.has(c))
      .map(
        ({ id, a, relation, b }) =>
          ({ type: "constrain", id, a, relation, b }) as const,
      ),
  ];
  const fits = commands.reduce<Result<Timeline, unknown>>(
    (now, command: TimelineCommand) =>
      now.andThen((t) => applyTimelineCommand(t, command, [])),
    ok(timeline),
  );
  return fits.isErr()
    ? err(
        `What is known of when it happens rules that place out for ${named(story, event)}`,
      )
    : ok(commands);
}

// ── Dates ────────────────────────────────────────────────────────────────

const inYears = (story: Story) => story.timeline.worldUnit === "year";

/** The last whole year of a span. */
const lastYear = (position: Position) =>
  Math.max(positionYear(position), Math.ceil(position.end) - 1);

/** Two times by their eras, the era said once when it is the same. */
function between(story: Story, first: number, last: number): string {
  const eras = erasOf(story);
  const say = (year: number) => eraYearName(eras)(year) ?? `${year}`;
  const era = eraAt(first, eras);
  return first === last
    ? say(first)
    : era !== undefined && era === eraAt(last, eras)
      ? `${say(first).slice(0, -era.label.length - 1)} to ${say(last)}`
      : `${say(first)} to ${say(last)}`;
}

/** An event's place on the clock as its row's margin has it: `312 BT`. */
export const coordinate = (story: Story, position: Position): string =>
  inYears(story)
    ? between(story, positionYear(position), lastYear(position))
    : describePosition(story, { ...position, precision: null });

/** What the coordinate leaves out: `12 November, 21:00`, `autumn`. */
export function moment(story: Story, position: Position): string | null {
  if (inYears(story) && positionYear(position) === lastYear(position))
    return momentInYear(story, position);
  const whole =
    !inYears(story) ||
    (Number.isInteger(position.start) && Number.isInteger(position.end));
  return (
    [
      whole ? "" : describePosition(story, { ...position, precision: null }),
      position.precision ?? "",
    ]
      .filter(Boolean)
      .join(", ") || null
  );
}

/** From the first of these events to the last, as `coordinate` says it. */
export function eraSpan(
  story: Story,
  rows: readonly EventRow[],
): string | null {
  const positions = rows.flatMap(({ position }) => position ?? []);
  if (!inYears(story) || positions.length === 0) return null;
  return between(
    story,
    Math.min(...positions.map(positionYear)),
    Math.max(...positions.map(lastYear)),
  );
}

/** A date as its form has it. `era` is an era's ID, or empty for none. */
export interface TypedWhen {
  readonly start: string;
  readonly era: string;
  /** The last of a span, in `era` unless it names another. */
  readonly end: string;
  /** The writer's own words for how exact it is. */
  readonly precision: string;
}

export function typedWhen(
  story: Story,
  position: Position | undefined,
  /** The era a new date starts in. */
  era = "",
): TypedWhen {
  if (position === undefined) return { start: "", era, end: "", precision: "" };
  const eras = erasOf(story);
  const { start, end } = writeEraWhen(position, eras);
  const from = eraIn(start, eras);
  const to = end === undefined ? undefined : eraIn(end, eras);
  return {
    start: from?.rest ?? start,
    era: from?.era.id ?? "",
    end: (to && to.era === from?.era ? to.rest : end) ?? "",
    precision: position.precision ?? "",
  };
}

export type WhenProblem = {
  readonly field: "start" | "end";
  readonly message: string;
};

/** The span the form's words mean, or which of them says none. */
export function readWhen(
  story: Story,
  typed: TypedWhen,
): Result<{ start: number; end: number; precision?: string }, WhenProblem> {
  const eras = erasOf(story);
  const era = eras.find(({ id }) => id === typed.era);
  const read = (field: "start" | "end") => {
    const text = typed[field].trim();
    // Dates are only for a clock that counts years.
    const span =
      !inYears(story) && !Number.isFinite(Number(text))
        ? err(`“${text}” is not a number of ${story.timeline.worldUnit}s`)
        : parseEraWhen(
            era && !eraIn(text, eras) ? `${text} ${era.label}` : text,
            eras,
          );
    return span.mapErr((message): WhenProblem => ({ field, message }));
  };
  const precision = typed.precision.trim();
  const as = (span: { start: number; end: number }) => ({
    ...span,
    ...(precision === "" ? {} : { precision }),
  });
  return read("start").andThen((from) =>
    typed.end.trim() === ""
      ? ok(as(from))
      : read("end").andThen((to) =>
          to.end < from.start
            ? err({
                field: "end" as const,
                message: "It would end before it starts",
              })
            : ok(as({ start: from.start, end: to.end })),
        ),
  );
}

// ── Before and after ─────────────────────────────────────────────────────

/** What a constraint says of one of its events: where it is to the other. */
export interface EventRelation {
  readonly id: string;
  readonly relation: TimeRelation;
  readonly other: EventId;
}

/** A relation as a row says it, before the other event's name. */
export const RELATION_WORDS: Record<TimeRelation, string> = {
  before: "before",
  after: "after",
  during: "during",
  simultaneous: "at the same time as",
};

/** Everything set about when `event` is by another, whichever one it was set
 * on. That another is during it isn't one: it says when the other is. */
export function eventRelations(story: Story, event: EventId): EventRelation[] {
  const turned = {
    before: "after",
    after: "before",
    simultaneous: "simultaneous",
  } as const;
  return story.timeline.constraints.flatMap(({ id, a, relation, b }) =>
    a === event
      ? [{ id, relation, other: b }]
      : b === event && relation !== "during"
        ? [{ id, relation: turned[relation], other: a }]
        : [],
  );
}

/** What `event` can be set before or after: neither what it is part of nor
 * what is inside it, which are as long as it or shorter. */
export function relatable(story: Story, event: EventId): EventId[] {
  const { parents } = resolveEventHierarchy(story.timeline.events);
  const above = (id: EventId) => {
    const found = new Set<EventId>();
    for (
      let at: EventId | undefined = id;
      at !== undefined;
      at = parents.get(at)
    )
      found.add(at);
    return found;
  };
  const own = above(event);
  return eventOrder(story)(
    story.timeline.events
      .map(({ id }) => id)
      .filter((id) => !own.has(id) && !above(id).has(event)),
  );
}
