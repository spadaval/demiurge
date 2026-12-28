/**
 * What a rule of the world is given (`./rules.ts`): a copy of the story as
 * plain data, and the functions that read it.
 *
 * `ruleWorldSnapshot` works out here what holds at every event and scene,
 * since the time engine isn't in the worker. `ruleWorldOf` runs in the worker
 * and only looks things up, so a rule needs no `await`.
 */

import { compareEvents, type EventOrder } from "../time/chronology";
import { type EventId, WORLD_FRAME } from "../time/timeline";
import { type TellingHow, toldBefore } from "./learning";
import { KIND_NAMES } from "./refs";
import type { EntityState, Ref, SceneView, StoryView } from "./story";
import {
  type SceneOpening,
  type ValueState,
  type WorldStateSnapshot,
  worldStates,
} from "./world-state";

/** One place where the story breaks a rule, as the rule returns it. */
export type RuleFinding = {
  /** Said to the writer, so it names what it is about. */
  message: string;
  /** What it is about, for a link to each: `event:siege`, or a `Ref`. */
  refs?: readonly (string | Ref)[];
};

/** The active story, its scenes with their beats' links, and not its rules. */
export type RuleStory = Omit<StoryView, "rules" | "trash">;

/** `WorldStateSnapshot` without `Map`s. Each key is a ref, as `actor:mara`. */
export type RuleState = Omit<
  WorldStateSnapshot,
  "entityStates" | "inventory"
> & {
  readonly entityStates: Readonly<
    Record<string, Readonly<Record<string, ValueState<EntityState>>>>
  >;
  readonly inventory: Readonly<
    Record<string, readonly ValueState<EntityState>[]>
  >;
};

export type RuleScene = RuleState & {
  /** With its beats' links among its own. */
  readonly scene: SceneView;
  /** The events it opens on. */
  readonly shows: readonly EventId[];
  /** False when nothing says when it is, so that every change is uncertain. */
  readonly placed: boolean;
  readonly storyEtudes: SceneOpening["storyEtudes"];
  /** What the scenes before it have told the reader, and how. */
  readonly told: readonly {
    readonly ref: Ref;
    readonly tellings: readonly { how: TellingHow; index: number }[];
  }[];
  /** What they held back and haven't told since. */
  readonly withheld: readonly Ref[];
};

/**
 * What a rule reads the story through. An event is its ID or its ref, and a
 * scene's ref is an event too. What doesn't exist gives undefined.
 */
export interface RuleWorld {
  readonly story: RuleStory;
  /** What holds as the event starts. What the event changes comes after. */
  stateAt(event: string): RuleState | undefined;
  valueOf(
    event: string,
    subject: string | Ref,
    attribute: string,
  ): ValueState<EntityState> | undefined;
  /** What the holder has or, where that is uncertain, may have. */
  inventoryOf(
    event: string,
    holder: string | Ref,
  ): readonly ValueState<EntityState>[];
  sceneAt(scene: string): RuleScene | undefined;
  /** How `a` lies to `b`: `before` when it ends before `b` starts. */
  compareEvents(a: string, b: string): EventOrder | undefined;
  /** From the start of `a` to that of `b`, in the calendar's unit. */
  span(a: string, b: string): number | undefined;
}

/**
 * The snapshot as it is sent, once for every rule. The same few states hold
 * at most events, so each is here once and named by its place in `values`.
 */
export interface RuleWorldSnapshot {
  readonly story: RuleStory;
  readonly kindNames: Readonly<Record<string, string>>;
  /** The timeline's events, then the scenes' in telling order. */
  readonly events: readonly EventId[];
  readonly scenes: readonly {
    readonly shows: readonly EventId[];
    readonly placed: boolean;
    readonly storyEtudes: SceneOpening["storyEtudes"];
    readonly withheld: readonly Ref[];
  }[];
  /** For each event, a letter for how it lies to each one after it. */
  readonly order: readonly string[];
  /** Where each event starts on the calendar. */
  readonly starts: readonly (number | null)[];
  readonly told: RuleScene["told"];
  /**
   * An entity state is its place in the story's, and an uncertain value leaves
   * out the event it was asked at (`relativeTo`), so that the same doubt at
   * two events is one value.
   */
  readonly values: readonly unknown[];
  /** The subject and attribute of each entity state. */
  readonly attributes: readonly (readonly [string, string])[];
  /**
   * For each event the values of `attributes`, then of the knowledge,
   * memberships, relationships, drives, counts and world arcs, as listed in
   * the story.
   */
  readonly states: readonly (readonly number[])[];
}

const ORDER_LETTERS: Record<EventOrder, string> = {
  before: "b",
  after: "a",
  concurrent: "c",
  unordered: "u",
  contradictory: "x",
};

type RuleArc = Omit<WorldStateSnapshot["worldEtudes"][number], "etude">;

/** How long the page may wait on this at a time. */
const SLICE_MS = 10;

/** Lets the page go on. A timer would take a second each in a hidden tab. */
const breathe = () =>
  new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });

/** `each` of `list`, in slices the page can answer between. */
async function inSlices<T, R>(
  list: readonly T[],
  each: (item: T, index: number) => R,
): Promise<R[]> {
  const made: R[] = [];
  let from = performance.now();
  for (const [index, item] of list.entries()) {
    if (performance.now() - from > SLICE_MS) {
      await breathe();
      from = performance.now();
    }
    made.push(each(item, index));
  }
  return made;
}

/**
 * The story for a rule, worked out once a run. A book of 200 scenes takes
 * about half a second, in slices: a story never changes in place, so the
 * writer can go on meanwhile.
 */
export async function ruleWorldSnapshot(
  source: StoryView,
): Promise<RuleWorldSnapshot> {
  const { story: active, chronology, openings, at } = worldStates(source);
  const { rules: _rules, trash: _trash, ...story } = active;
  const values: unknown[] = [];
  const known = new Map<string, number>();
  const records = new Map<unknown, number>(
    active.entityStates.map((each, i) => [each, i]),
  );
  const placeAs = (key: string, value: () => unknown): number => {
    const place = known.get(key) ?? values.length;
    if (place === values.length) {
      known.set(key, place);
      values.push(value());
    }
    return place;
  };
  const short = (_: string, each: unknown) => records.get(each) ?? each;
  const placeOf = (state: ValueState<unknown> | RuleArc): number => {
    // Most of them are certain, and there is one for each record and event.
    // Quoted, since an event may be called `null`.
    if (state.status === "absent")
      return placeAs(`absent ${JSON.stringify(state.since)}`, () => state);
    if (state.status === "holds") {
      const value = short("", state.value);
      return placeAs(
        `holds ${String(value)} ${JSON.stringify(state.since)}`,
        () => ({ ...state, value }),
      );
    }
    const text = JSON.stringify(state, (name, each) =>
      name === "relativeTo" ? undefined : short(name, each),
    );
    return placeAs(text, () => JSON.parse(text));
  };
  let attributes: RuleWorldSnapshot["attributes"] | undefined;
  const stateOf = (state: WorldStateSnapshot): number[] => {
    // The same at every event: a subject has an attribute before it is set.
    attributes ??= [...state.entityStates].flatMap(([subject, fields]) =>
      [...fields.keys()].map((name) => [subject, name] as const),
    );
    return [
      ...[...state.entityStates.values()].flatMap((fields) =>
        [...fields.values()].map(placeOf),
      ),
      ...[
        ...state.knowledge,
        ...state.memberships,
        ...state.relationships,
        ...state.drives,
        ...state.counts,
      ].map((each) => placeOf(each.state)),
      ...state.worldEtudes.map(({ etude: _, ...rest }) => placeOf(rest)),
    ];
  };
  const own = story.timeline.events.map(({ id }) => id);
  const events = [...own, ...openings.map(({ eventId }) => eventId)];
  const states = [
    ...(await inSlices(own, (id) => stateOf(at(id)))),
    ...(await inSlices(openings, ({ eventId, shows }) =>
      stateOf(at(eventId, shows)),
    )),
  ];
  const startOf = new Map(
    story.timeline.positions.flatMap(({ event, frame, start }) =>
      frame === WORLD_FRAME ? [[event, start] as const] : [],
    ),
  );
  return {
    story,
    kindNames: KIND_NAMES,
    events,
    scenes: await inSlices(
      openings,
      ({ shows, placed, storyEtudes }, index) => ({
        shows,
        placed,
        storyEtudes,
        withheld: toldBefore(active, index).withheld,
      }),
    ),
    order: await inSlices(events, (a, i) =>
      events
        .slice(i + 1)
        .map(
          (b) => ORDER_LETTERS[compareEvents(chronology, a, b) ?? "unordered"],
        )
        .join(""),
    ),
    starts: [
      ...own.map((id) => startOf.get(id) ?? null),
      ...openings.map(
        ({ eventId, shows }) =>
          startOf.get(eventId) ??
          (shows.length === 1 ? startOf.get(shows[0] as EventId) : null) ??
          null,
      ),
    ],
    told: toldBefore(active, openings.length).told,
    values,
    attributes: attributes ?? [],
    states,
  };
}

/**
 * The `RuleWorld` over a snapshot. The worker is given the text of this
 * function (`./rules.ts`), so it uses nothing from outside itself.
 *
 * All a rule sees is frozen. That tells its author of a rule that tries to
 * change the story, which would do nothing: this is a copy.
 */
export function ruleWorldOf(snapshot: RuleWorldSnapshot): RuleWorld {
  const frozen = <T>(value: T): T => {
    if (
      typeof value === "object" &&
      value !== null &&
      !Object.isFrozen(value)
    ) {
      Object.freeze(value);
      for (const each of Object.values(value)) frozen(each);
    }
    return value;
  };
  const { story, events, scenes, values, attributes, starts } =
    frozen(snapshot);
  const lists = [
    ["knowledge", "record", story.knowledge],
    ["memberships", "membership", story.memberships],
    ["relationships", "relationship", story.relationships],
    ["drives", "drive", story.drives],
    ["counts", "count", story.counts],
  ] as const;
  const arcs = story.etudes.filter(({ scope }) => scope === "world");

  const places = new Map<string, number>();
  const named = (name: string, place: number) => {
    if (!places.has(name)) places.set(name, place);
  };
  const first = events.length - scenes.length;
  events.forEach(named);
  events.slice(0, first).forEach((id, i) => {
    named(`event:${id}`, i);
  });
  const sceneOf = new Map<string, number>();
  story.scenes.forEach(({ id }, i) => {
    named(`scene:${id}`, first + i);
    sceneOf.set(id, i).set(`scene:${id}`, i);
  });

  const textOf = (ref: string | Ref): string =>
    typeof ref === "string"
      ? ref
      : `${snapshot.kindNames[ref.kind] ?? ref.kind}:${ref.kind === "candidate" ? `${ref.questionId}/` : ref.kind === "beat" ? `${ref.sceneId}/` : ""}${ref.id}`;
  /** As `normalizeStateAttribute` has it. */
  const attributeOf = (name: string): string => {
    const key = name
      .replace(/[\s_-]+/g, " ")
      .trim()
      .toLowerCase();
    if (key === "held by" || key === "heldby") return "heldBy";
    return key === "loc" ? "location" : key;
  };

  /** A value with the event it was asked at back in its reasons. */
  const asked = <T>(
    state: ValueState<T>,
    relativeTo: EventId,
  ): ValueState<T> => {
    // An arc has `reasons` too, when it is uncertain.
    if (!("reasons" in state) || state.reasons === undefined) return state;
    return {
      ...state,
      reasons: state.reasons.map((reason) =>
        reason.kind === "during" || reason.kind === "unordered"
          ? { ...reason, relativeTo }
          : reason,
      ),
    };
  };
  const recordAt = (i: number) => story.entityStates[i] as EntityState;
  const recorded = (state: ValueState<number>): ValueState<EntityState> =>
    state.status === "holds"
      ? { ...state, value: recordAt(state.value) }
      : state.status === "uncertain"
        ? {
            ...state,
            candidates: state.candidates.map(({ value, since }) => ({
              value: value === null ? null : recordAt(value),
              since,
            })),
          }
        : state;

  const made = new Map<number, RuleState>();
  const stateOf = (place: number): RuleState => {
    const known = made.get(place);
    if (known !== undefined) return known;
    const eventId = events[place] as EventId;
    const at = (snapshot.states[place] ?? []).map((i) =>
      asked(values[i] as ValueState<unknown>, eventId),
    );
    // Keys come from the world, and one may be `__proto__`.
    const entityStates: Record<
      string,
      Record<string, ValueState<EntityState>>
    > = Object.create(null);
    const inventory: Record<string, ValueState<EntityState>[]> =
      Object.create(null);
    attributes.forEach(([subject, attribute], i) => {
      const state = recorded(at[i] as ValueState<number>);
      entityStates[subject] ??= Object.create(null) as Record<
        string,
        ValueState<EntityState>
      >;
      (entityStates[subject] as Record<string, unknown>)[attribute] = state;
      if (attribute !== "heldBy") return;
      const held =
        state.status === "uncertain"
          ? state.candidates.map(({ value }) => value)
          : state.status === "holds"
            ? [state.value]
            : [];
      const holders = new Set(
        held.flatMap((each) =>
          each === null || typeof each.value === "string"
            ? []
            : [textOf(each.value)],
        ),
      );
      for (const holder of holders) {
        inventory[holder] ??= [];
        inventory[holder].push(state);
      }
    });
    let next = attributes.length;
    const state: Record<string, unknown> = {
      eventId,
      entityStates,
      inventory,
    };
    for (const [list, name, records] of lists)
      state[list] = records.map((record) => ({
        [name]: record,
        state: at[next++],
      }));
    state.worldEtudes = arcs.map((etude) => ({
      etude,
      ...(at[next++] as object),
    }));
    const whole = frozen(state) as unknown as RuleState;
    made.set(place, whole);
    return whole;
  };
  const stateAt = (event: string): RuleState | undefined => {
    const place = places.get(event);
    return place === undefined ? undefined : stateOf(place);
  };

  const words: Readonly<Record<string, EventOrder>> = {
    b: "before",
    a: "after",
    c: "concurrent",
    u: "unordered",
    x: "contradictory",
  };
  const compare = (a: string, b: string): EventOrder | undefined => {
    const [i, j] = [places.get(a), places.get(b)];
    if (i === undefined || j === undefined) return undefined;
    if (i === j) return "concurrent";
    const word =
      words[snapshot.order[Math.min(i, j)]?.[Math.abs(i - j) - 1] ?? "u"];
    if (i < j) return word;
    return word === "before" ? "after" : word === "after" ? "before" : word;
  };

  return Object.freeze({
    story,
    stateAt,
    valueOf: (event: string, subject: string | Ref, attribute: string) =>
      stateAt(event)?.entityStates[textOf(subject)]?.[attributeOf(attribute)],
    inventoryOf: (event: string, holder: string | Ref) =>
      stateAt(event)?.inventory[textOf(holder)] ?? [],
    sceneAt(id: string): RuleScene | undefined {
      const index = sceneOf.get(id);
      const opening = index === undefined ? undefined : scenes[index];
      const scene = index === undefined ? undefined : story.scenes[index];
      if (index === undefined || !opening || !scene) return undefined;
      return frozen({
        ...stateOf(first + index),
        scene,
        ...opening,
        told: snapshot.told.flatMap(({ ref, tellings }) => {
          const before = tellings.filter((telling) => telling.index < index);
          return before.length === 0 ? [] : [{ ref, tellings: before }];
        }),
      });
    },
    compareEvents: compare,
    span(a: string, b: string): number | undefined {
      const [from, to] = [a, b].map((event) => starts[places.get(event) ?? -1]);
      return from == null || to == null ? undefined : to - from;
    },
  });
}
