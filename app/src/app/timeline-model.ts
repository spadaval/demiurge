/**
 * The World Timeline's reading of the story: its events by era, nested as the
 * writer nested them, the order they stand in, and what a date typed on a row
 * or a row dragged to another place changes. Pure functions of a `Story`.
 */

import { err, ok, type Result } from "neverthrow";
import { writeWhen } from "~/story/calendar";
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
import { describePosition, gapText } from "~/story/render";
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

/** Where an event stands inside another whose group isn't its own: said in its
 * own group too, with the way there. The event itself is only listed once. */
export interface TimelineReference {
  readonly row: EventRow;
  /** What it is inside of, the outermost first. */
  readonly within: readonly EventId[];
}

export type SpineEntry = TimelineNode | TimelineReference;

export const isReference = (entry: SpineEntry): entry is TimelineReference =>
  "within" in entry;

/** The events of one era, or those with a date in none, or with no date. */
export type TimelineGroup<T> = { readonly key: string; readonly items: T[] } & (
  | { readonly kind: "era"; readonly era: Era }
  /** On the clock, at a time no era counts. */
  | { readonly kind: "outside" }
  | { readonly kind: "unplaced" }
);

export interface WorldTimeline {
  /** Events that are part of nothing, by their own dates, each with what is
   * inside it, and references to the ones inside that no one would find by
   * looking under their own era, or under Unplaced. */
  readonly spine: readonly TimelineGroup<SpineEntry>[];
  /** Every event by its own date, nested or not. Worked out when asked for:
   * comparing every two events costs as much again as the spine. */
  readonly table: () => readonly TimelineGroup<EventRow>[];
  readonly hierarchy: EventHierarchy;
}

export function worldTimeline(
  story: Story,
  contradictions: readonly Contradiction[],
  /** The only events to list, where not every one is. */
  only: ReadonlySet<EventId> | null = null,
): WorldTimeline {
  const { placed, unplaced } = eventRows(story, contradictions);
  const rows = new Map(
    [...placed, ...unplaced].map((row) => [row.event.id, row]),
  );
  const hierarchy = resolveEventHierarchy(story.timeline.events);
  const chronology = compileChronology(story.timeline, []);
  const order = eventOrder(story, undefined, chronology);
  const rowsOf = (ids: readonly EventId[]) =>
    order(ids).flatMap((id) => rows.get(id) ?? []);
  // `resolveEventHierarchy` leaves no loop, so this always ends.
  const node = (row: EventRow): TimelineNode => ({
    row,
    nested: rowsOf(hierarchy.children.get(row.event.id) ?? []).map(node),
  });
  const roots = new Set(rootsOf(story, hierarchy));
  const away = strays(story, hierarchy);
  const spine = groupIds(story, [...roots, ...away.keys()]).map((group) => ({
    ...group,
    items: withReferences(
      rowsOf(group.items.filter((id) => roots.has(id))).map(node),
      rowsOf(group.items.filter((id) => away.has(id))).map((row) => ({
        row,
        within: away.get(row.event.id) ?? [],
      })),
      chronology,
    ),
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
        .flatMap(({ items }) =>
          items.flatMap((entry) => (isReference(entry) ? [] : down(entry))),
        )
        .sort((a, b) => start(a) - start(b)),
    );
    const listed = [...rows.keys()].filter((id) => only?.has(id) ?? true);
    return groupIds(story, listed).map((group) => ({
      ...group,
      items: flat(group.items).flatMap((id) => rows.get(id) ?? []),
    }));
  };
  if (!only) return { spine, table, hierarchy };
  // What an event is inside of may not be listed, so each stands by its own
  // date and says what it is part of.
  return {
    spine: table().map((group) => ({
      ...group,
      items: group.items.map((row) => ({ row, nested: [] })),
    })),
    table,
    hierarchy,
  };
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

/** The key of the group an event's own date puts it in. */
function groupKeys(story: Story): (id: EventId) => string {
  const eras = erasOf(story);
  const positions = positionsOf(story);
  return (id) => {
    const start = positions.get(id)?.start;
    if (start === undefined) return "unplaced";
    const era = eraAt(start, eras);
    return era ? `era:${era.id}` : "outside";
  };
}

/**
 * The events with nothing above them in their own group, each with what it is
 * inside of: a day in 12 BT of a war with no date, a truce in 2 AT of a war
 * that began in BT, or a day still to be dated of a war that has its years.
 */
function strays(
  story: Story,
  { parents }: EventHierarchy,
): ReadonlyMap<EventId, readonly EventId[]> {
  const key = groupKeys(story);
  const found = new Map<EventId, readonly EventId[]>();
  for (const id of parents.keys()) {
    const own = key(id);
    const within: EventId[] = [];
    for (
      let at = parents.get(id);
      at !== undefined && key(at) !== own;
      at = parents.get(at)
    )
      within.unshift(at);
    const top = within[0];
    if (top !== undefined && !parents.has(top)) found.set(id, within);
  }
  return found;
}

/** The references among the events of their group, respecting known order
 * from the compiled chronology and breaking ties by date. Root order stays
 * unchanged so drag siblings remain exact. */
function withReferences(
  nodes: readonly TimelineNode[],
  references: readonly TimelineReference[],
  chronology: Chronology,
): SpineEntry[] {
  const start = ({ row }: SpineEntry) =>
    row.position?.start ?? Number.POSITIVE_INFINITY;
  const entries: SpineEntry[] = [...nodes];
  for (const reference of references) {
    const refId = reference.row.event.id;
    let minIndex = 0;
    let maxIndex = entries.length;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (!entry) continue;
      const id = entry.row.event.id;
      if (known(chronology, id, refId)) minIndex = Math.max(minIndex, i + 1);
      if (known(chronology, refId, id)) maxIndex = Math.min(maxIndex, i);
    }
    const later = entries.findIndex((entry) => start(entry) > start(reference));
    const preferred = later === -1 ? entries.length : later;
    const index =
      minIndex <= maxIndex
        ? Math.min(Math.max(preferred, minIndex), maxIndex)
        : minIndex;
    entries.splice(index, 0, reference);
  }
  return entries;
}

/** The events by the era their own date starts in, the eras as time has them. */
function groupIds(
  story: Story,
  ids: readonly EventId[],
): TimelineGroup<EventId>[] {
  const eras = erasOf(story);
  const positions = positionsOf(story);
  const keyOf = groupKeys(story);
  const groups = new Map<
    string,
    { group: TimelineGroup<EventId>; at: number }
  >();
  for (const id of ids) {
    const start = positions.get(id)?.start;
    const era = start === undefined ? undefined : eraAt(start, eras);
    const at = start ?? Number.POSITIVE_INFINITY;
    const key = keyOf(id);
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

/** Rounds of settling the list, for links that lead on to others. More only
 * matter to links that go in a circle, which nothing settles. */
const ROUNDS = 5;

/**
 * How a list of events stands: by what is known of their order, and where
 * nothing is, by date, by cause and then by name.
 *
 * A "before" or "after" that this alone gets wrong moves the event it was set
 * on, `a`, to right beside the other. So a row dragged past others is found
 * where it was dropped, although nothing is known between it and those, and
 * the list says so only here: no link is saved for it. "A after E" takes A
 * down to E and "E before A" takes E up to A, though they mean the same.
 *
 * It goes by the links themselves and never by their place in the story, which
 * storage doesn't keep.
 */
function eventOrder(
  story: Story,
  /** Dates, causes and names alone. What is said of the order goes first. */
  plain: readonly EventId[] = eventsInStoryOrder({
    ...story,
    timeline: { ...story.timeline, constraints: [] },
  }).map(({ id }) => id),
  chronology: Chronology = compileChronology(story.timeline, []),
): (ids: readonly EventId[]) => EventId[] {
  const positions = positionsOf(story);
  const rank = new Map(
    [
      ...plain.filter((id) => positions.has(id)),
      ...plain.filter((id) => !positions.has(id)),
    ].map((id, i) => [id, i]),
  );
  const own = (id: EventId) => rank.get(id) ?? rank.size;
  const links = story.timeline.constraints
    .filter((constraint) => pairOf(constraint) && constraint.a !== constraint.b)
    .sort((x, y) => own(x.a) - own(y.a) || own(x.b) - own(y.b));
  return (ids) => {
    const among = new Set(ids);
    const here = links.filter(({ a, b }) => among.has(a) && among.has(b));
    const left = [...ids].sort((a, b) => own(a) - own(b));
    for (let round = 0; round < ROUNDS; round++) {
      let settled = true;
      for (const { a, relation, b } of here) {
        const after = relation === "after";
        if (left.indexOf(a) > left.indexOf(b) === after) continue;
        settled = false;
        left.splice(left.indexOf(a), 1);
        left.splice(left.indexOf(b) + Number(after), 0, a);
      }
      if (settled) break;
    }
    // What follows from several links, or from dates, has the last word.
    const waiting = new Map(
      ids.map((id) => [
        id,
        ids.filter((other) => other !== id && known(chronology, other, id))
          .length,
      ]),
    );
    const order: EventId[] = [];
    while (left.length > 0) {
      const at = left.findIndex((id) => waiting.get(id) === 0);
      const [id] = left.splice(Math.max(at, 0), 1);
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
 * before the one now after it, and takes back what said otherwise of it and
 * the rows beside it, before the move or after. The two it stood between keep
 * the order they had through it. Nothing is said of any other two, and what is
 * known already isn't said again. A date, a gap or an order with a row further
 * off is never changed: a place one rules out is refused, with why.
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
  const from = order.indexOf(event);
  const [above, below] = [order[from - 1], order[from + 1]];
  const [last, next] = [wanted[index - 1], wanted[index + 1]];
  // What the new place says isn't so.
  const contrary = timeline.constraints.filter((constraint) => {
    const pair = pairOf(constraint);
    return (
      pair?.includes(event) &&
      pair.every((id) => place.has(id)) &&
      at(pair[0]) > at(pair[1])
    );
  });
  // The row was put past its neighbours, so their order with it is what the
  // move changes. One set with a row further off was not in question, and a gap
  // would be lost with the link that has it.
  const neighbours = new Set([above, below, last, next]);
  for (const { a, relation, b, duration } of contrary) {
    const other = a === event ? b : a;
    if (duration === null && neighbours.has(other)) continue;
    const side = (relation === "before") === (a === event) ? "before" : "after";
    const gap = duration === null ? "" : `${gapText(story, duration)} `;
    return err(
      `${named(story, event)} is set to happen ${gap}${side} ${named(story, other)}. Remove that to move it past`,
    );
  }

  let { constraints } = timeline;
  const compiled = (now = constraints) =>
    compileChronology({ ...timeline, constraints: now }, []);
  const shown = (now: readonly Constraint[]) =>
    eventOrder({ ...story, timeline: { ...timeline, constraints: [...now] } })(
      wanted,
    );
  /** Set on the event that moves, which is how the list tells which did. */
  const say = (
    a: EventId | undefined,
    relation: "before" | "after",
    b: EventId | undefined,
  ) => {
    if (a === undefined || b === undefined) return;
    const [first, second] = relation === "before" ? [a, b] : [b, a];
    if (known(compiled(), first, second)) return;
    constraints = [
      ...constraints,
      {
        id: newId(),
        a,
        relation,
        b,
        duration: null,
        authority: { level: "asserted" },
      },
    ];
  };

  const joined =
    above !== undefined &&
    below !== undefined &&
    known(compiled(), above, below);
  constraints = constraints.filter((c) => !contrary.includes(c));
  // What still follows from the rest would put the row somewhere else.
  const rest = compiled();
  const held = others.find((id) =>
    at(id) < index ? known(rest, event, id) : known(rest, id, event),
  );
  if (held !== undefined)
    return err(
      `${named(story, event)} comes ${at(held) < index ? "before" : "after"} ${named(story, held)} because of how other events are set, so it can’t move past it`,
    );
  if (joined) say(above, "before", below);
  say(event, "after", last);
  say(event, "before", next);

  // What stood between the old neighbours, and between the new ones, may now
  // follow from the rest. One with a gap says more than the order.
  const spliced = [
    [above, event],
    [event, below],
    [last, next],
  ];
  for (const constraint of timeline.constraints) {
    const pair = pairOf(constraint);
    if (
      !pair ||
      constraint.duration !== null ||
      !constraints.includes(constraint) ||
      !spliced.some(([a, b]) => a === pair[0] && b === pair[1])
    )
      continue;
    const without = constraints.filter((c) => c !== constraint);
    if (!known(compiled(without), ...pair)) continue;
    const stands = shown(constraints);
    if (shown(without).every((id, i) => id === stands[i]))
      constraints = without;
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
  const eras = erasOf(story);
  if (position === undefined)
    return {
      start: "",
      era: eras.some(({ id }) => id === era) ? era : "",
      end: "",
      precision: "",
    };
  const precision = position.precision ?? "";
  if (!inYears(story)) {
    const { start, end } = position;
    return {
      start: `${start}`,
      era: "",
      end: start === end ? "" : `${end}`,
      precision,
    };
  }
  const { start, end } = writeEraWhen(position, eras);
  const from = eraIn(start, eras);
  const to = end === undefined ? undefined : eraIn(end, eras);
  // An end no era can say would be read in the start's, so both are said in
  // the calendar's own years.
  if (from && end !== undefined && !to) {
    const plain = writeWhen(position);
    return { start: plain.start, era: "", end: plain.end ?? "", precision };
  }
  return {
    start: from?.rest ?? start,
    era: from?.era.id ?? "",
    end: (to && to.era === from?.era ? to.rest : end) ?? "",
    precision,
  };
}

/** A date's form with what it was opened on, so that what the writer typed can
 * be told from what the form had, wherever the form is kept meanwhile. */
export interface WhenDraft extends TypedWhen {
  readonly opened: { readonly when: TypedWhen; readonly eras: readonly Era[] };
}

export function openWhen(
  story: Story,
  position: Position | undefined,
  era?: string,
): WhenDraft {
  const when = typedWhen(story, position, era);
  return { ...when, opened: { when, eras: erasOf(story) } };
}

/** Whether the date itself was typed in. Its parts are read together. */
const dateTyped = ({ opened: { when }, ...typed }: WhenDraft) =>
  typed.start !== when.start ||
  typed.era !== when.era ||
  typed.end !== when.end;

export const whenTyped = (draft: WhenDraft): boolean =>
  dateTyped(draft) || draft.precision !== draft.opened.when.precision;

/** The draft with what nobody typed in it as the story has it `now`. */
export function refreshWhen<T extends WhenDraft>(draft: T, now: WhenDraft): T {
  const { opened } = draft;
  const precision =
    draft.precision === opened.when.precision ? now.precision : draft.precision;
  if (!dateTyped(draft)) return { ...draft, ...now, precision };
  const when = { ...opened.when, precision: now.precision };
  return { ...draft, precision, opened: { ...opened, when } };
}

/** What the eras having changed made of a date typed before, if it means
 * another time now. */
export function whenShifted(
  story: Story,
  draft: WhenDraft,
): WhenProblem | undefined {
  if (!dateTyped(draft)) return undefined;
  const { eras } = draft.opened;
  const [was, is] = [{ ...story, eraConfig: { eras } }, story].map((each) =>
    readWhen(each, draft).unwrapOr(undefined),
  );
  if (!was || !is || (was.start === is.start && was.end === is.end))
    return undefined;
  const field = was.start === is.start ? "end" : "start";
  const year = (span: { start: number; end: number }) => {
    const plain = writeWhen(span);
    return field === "end" ? (plain.end ?? plain.start) : plain.start;
  };
  return {
    field,
    message: `The eras have changed: “${draft[field].trim()}” was ${year(was)} in your calendar and is now ${year(is)}. Set the date again if that is right`,
  };
}

export type WhenProblem = {
  readonly field: "start" | "end";
  readonly message: string;
};

/** A clock that doesn't count years has only its numbers, as its rows say them:
 * "day 3 to 6" is from 3 to 6, and "day 3" is that moment. */
const readNumber = (
  text: string,
  unit: string,
): Result<{ start: number; end: number }, string> => {
  const at = Number(text);
  return text === "" || !Number.isFinite(at)
    ? err(`“${text}” is not a number of ${unit}s`)
    : ok({ start: at, end: at });
};

/** The span the form's words mean, or which of them says none. */
export function readWhen(
  story: Story,
  typed: TypedWhen,
): Result<{ start: number; end: number; precision?: string }, WhenProblem> {
  const eras = erasOf(story);
  const era = eras.find(({ id }) => id === typed.era);
  // Its years would be read as the calendar's.
  if (inYears(story) && typed.era !== "" && !era)
    return err({
      field: "start",
      message: "The era this was in has been removed. Choose another",
    });
  const read = (field: "start" | "end") => {
    const text = typed[field].trim();
    const span = inYears(story)
      ? parseEraWhen(
          era && !eraIn(text, eras) ? `${text} ${era.label}` : text,
          eras,
        )
      : readNumber(text, story.timeline.worldUnit);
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
