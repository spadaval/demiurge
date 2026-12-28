/**
 * What an event changes in the world: every turn of the story's state that is
 * anchored to it, as someone, a verb and what it is about. Memberships, ties,
 * places, belongings, knowledge, motivations, quantities and Etudes say when
 * they turn by naming an event; this reads them from the event's side, and
 * from the side of each thing they are about.
 *
 * A new kind of state that turns at events adds a source here and a function
 * in `SOURCES`. What shows the list reads only `parts` and `sides`.
 */
import { compileChronology } from "../time/chronology";
import { valueAt } from "../time/holds";
import type { EventId } from "../time/timeline";
import { countSeries, seriesTexts } from "./counts";
import { formatRef } from "./refs";
import type {
  Drive,
  DriveTurnHow,
  EntityState,
  Etude,
  Ref,
  Relationship,
  StoryView,
} from "./story";
import { normalizeStateAttribute, refExists } from "./story";
import { activeStory } from "./trash";

export type EventChangeSource =
  | "membership"
  | "relationship"
  | "state"
  | "knowledge"
  | "drive"
  | "count"
  | "etude";

/** What a verb says of the one it is said of. Its colour only repeats it. */
export type VerbTone = "good" | "danger" | "time" | "arc" | "neutral";

/** A change reads as its parts in a row: "Ivo", "joined", "Kestrel Guild". */
export type ChangePart =
  | { readonly kind: "ref"; readonly ref: Ref }
  /** An Etude, which has a place on the Etudes page and no page of its own. */
  | { readonly kind: "etude"; readonly id: string; readonly title: string }
  | { readonly kind: "verb"; readonly text: string; readonly tone: VerbTone }
  | { readonly kind: "text"; readonly text: string };

/** A change as the page of one thing has it, which needn't name that thing:
 * "obtained Brass Astrolabe". The verb comes first. */
export interface ChangeSide {
  readonly subject: Ref;
  readonly parts: readonly ChangePart[];
}

export interface EventChange {
  /** Its own in the event's list, and the same after an edit elsewhere. */
  readonly key: string;
  readonly source: EventChangeSource;
  readonly at: EventId;
  /** The record that says so, where it can be referred to. */
  readonly record: Ref | null;
  readonly parts: readonly ChangePart[];
  readonly sides: readonly ChangeSide[];
  readonly note: string;
}

const ref = (to: Ref): ChangePart => ({ kind: "ref", ref: to });
const verb = (text: string, tone: VerbTone = "neutral"): ChangePart => ({
  kind: "verb",
  text,
  tone,
});
const words = (text: string): ChangePart => ({ kind: "text", text });
const actor = (id: string): Ref => ({ kind: "actor", id });
const driveRef = (id: string): Ref => ({ kind: "drive", id });
const same = (a: Ref, b: Ref) => formatRef(a) === formatRef(b);

/** Whose changes are asked for: an event's, everything about one thing, or
 * every event's. */
type Asked =
  | { readonly event: EventId }
  | { readonly subject: Ref }
  | { readonly every: true };

type Source = (story: StoryView, asked: Asked) => EventChange[];

/** Whether a turn at `event` is asked for. */
const isAt = (asked: Asked, event: EventId | undefined): event is EventId =>
  event !== undefined && (!("event" in asked) || asked.event === event);

const memberships: Source = (story, asked) =>
  story.memberships.flatMap((m) => {
    const [member, group] = [actor(m.member), actor(m.group)];
    const turn = (end: "since" | "until", at: EventId): EventChange => {
      const said = end === "since" ? "joined" : "left";
      return {
        key: `membership/${m.id}/${end}`,
        source: "membership",
        at,
        record: null,
        parts: [ref(member), verb(said), ref(group)],
        sides: [
          { subject: member, parts: [verb(said), ref(group)] },
          { subject: group, parts: [verb(`${said} by`), ref(member)] },
        ],
        note: "",
      };
    };
    return [
      ...(isAt(asked, m.since) ? [turn("since", m.since)] : []),
      ...(isAt(asked, m.until) ? [turn("until", m.until)] : []),
    ];
  });

/** A tie as each end has it. One that names no inverse reads the same from
 * both: "sibling of". */
export const tieSides = ({
  from,
  to,
  kind,
  inverseKind,
}: Relationship): readonly {
  readonly subject: Ref;
  readonly kind: string;
  readonly other: Ref;
}[] => [
  { subject: from, kind, other: to },
  { subject: to, kind: inverseKind ?? kind, other: from },
];

const relationships: Source = (story, asked) =>
  story.relationships.flatMap((tie) => {
    const turn = (end: "since" | "until", at: EventId): EventChange => ({
      key: `relationship/${tie.id}/${end}`,
      source: "relationship",
      at,
      record: null,
      parts: [
        ref(tie.from),
        verb(`${end === "since" ? "now" : "no longer"} ${tie.kind}`),
        ref(tie.to),
      ],
      sides: tieSides(tie).map(({ subject, kind, other }) => ({
        subject,
        parts: [verb(end === "since" ? kind : `no longer ${kind}`), ref(other)],
      })),
      note: tie.note.trim(),
    });
    return [
      ...(isAt(asked, tie.since) ? [turn("since", tie.since)] : []),
      ...(isAt(asked, tie.until) ? [turn("until", tie.until)] : []),
    ];
  });

// ── Where things are, who has them and how they fare ─────────────────────

/** How a status opens when it says which way things went. */
const WORSE =
  /^(?:worsened|worse|wounded|injured|hurt|maimed|crippled|ill|sick|dying|dead|died|killed|slain|captured|imprisoned|missing|exiled|cursed|poisoned|broken|damaged|ruined|destroyed)\b/i;
const BETTER =
  /^(?:recovered|recovering|better|healed|healthy|well|cured|freed|free|rescued|restored|repaired|mended|revived)\b/i;

const toneOf = (status: string): VerbTone =>
  WORSE.test(status) ? "danger" : BETTER.test(status) ? "good" : "neutral";

/** "worsened: frostbite" is a turn, and what turned. */
const TURNED = /^(worsened|recovered)\b[\s:,;–—-]*(.*)$/is;

/** Words that say a thing is in nobody's hands. */
const NOBODY = /^(?:|nobody|no one|no-one|none|nowhere)$/i;

const valueParts = (value: EntityState["value"]): ChangePart[] =>
  typeof value !== "string"
    ? [ref(value)]
    : value.trim() === ""
      ? []
      : [words(value.trim())];

type Said = Pick<EventChange, "parts" | "sides"> & { readonly turn?: string };

/** A thing's status, as itself: "worsened frostbite", "wounded". */
export function statusParts(
  value: EntityState["value"],
  note = "",
): readonly ChangePart[] {
  if (typeof value !== "string") return [verb("became"), ref(value)];
  const text = value.trim();
  const turned = TURNED.exec(text);
  const what = turned?.[2]?.trim() || note.trim();
  return turned?.[1]
    ? [
        verb(turned[1].toLowerCase(), toneOf(turned[1])),
        ...(what === "" ? [] : [words(what)]),
      ]
    : text === ""
      ? []
      : [verb(text, toneOf(text))];
}

function saidOfStatus({ subject, value, note }: EntityState): Said[] {
  const parts = statusParts(value, note);
  if (parts.length === 0) return [];
  const own =
    typeof value === "string" && !TURNED.test(value.trim())
      ? [verb("became"), ...parts]
      : // Its note is under the sentence there.
        statusParts(value);
  return [{ parts: [ref(subject), ...own], sides: [{ subject, parts }] }];
}

function saidOfPlace({ subject, value }: EntityState): Said[] {
  const place = valueParts(value);
  if (place.length === 0) return [];
  const parts = [verb("relocated to"), ...place];
  return [
    {
      parts: [ref(subject), ...parts],
      sides: [
        { subject, parts },
        ...(typeof value === "string"
          ? []
          : [{ subject: value, parts: [verb("reached by"), ref(subject)] }]),
      ],
    },
  ];
}

/** The one who has it now, and the one who had it: a thing changes hands at
 * both ends. `before` is null when nobody had it, or nobody can say who. */
function saidOfHolder(
  { subject, value }: EntityState,
  before: EntityState["value"] | null,
): Said[] {
  const turns: Said[] = [];
  const had = before !== null && typeof before !== "string" ? before : null;
  const has = typeof value === "string" ? null : value;
  const hand = (turn: "obtained" | "lost", who: Ref): Said => {
    const tone = turn === "obtained" ? "good" : "danger";
    return {
      turn,
      parts: [ref(who), verb(turn, tone), ref(subject)],
      sides: [
        { subject: who, parts: [verb(turn, tone), ref(subject)] },
        { subject, parts: [verb(`${turn} by`, tone), ref(who)] },
      ],
    };
  };
  if (has && had && same(has, had))
    return [
      {
        parts: [ref(has), verb("kept"), ref(subject)],
        sides: [
          { subject: has, parts: [verb("kept"), ref(subject)] },
          { subject, parts: [verb("kept by"), ref(has)] },
        ],
      },
    ];
  if (has) turns.push(hand("obtained", has));
  else if (typeof value === "string" && !NOBODY.test(value.trim()))
    turns.push({
      parts: [ref(subject), verb("passed to"), words(value.trim())],
      sides: [{ subject, parts: [verb("passed to"), words(value.trim())] }],
    });
  if (had) turns.push(hand("lost", had));
  // Out of nobody's hands into nobody's is still what the record says.
  if (turns.length === 0)
    turns.push({
      parts: [ref(subject), verb("was left with nobody")],
      sides: [{ subject, parts: [verb("left with nobody")] }],
    });
  return turns;
}

const states: Source = (story, asked) => {
  const wanted = story.entityStates.filter(({ event }) => isAt(asked, event));
  if (wanted.length === 0) return [];
  /** Compiled for the first thing that changes hands. */
  let order: ReturnType<typeof compileChronology> | undefined;
  const holderBefore = (state: EntityState, event: EventId) => {
    const history = story.entityStates.filter(
      (s) =>
        same(s.subject, state.subject) &&
        normalizeStateAttribute(s.attribute) === "heldBy",
    );
    // Every change of hands may turn on whom the page is about: as the one
    // who has it, or the one who had it.
    if (
      "subject" in asked &&
      !same(state.subject, asked.subject) &&
      !history.some(
        ({ value }) => typeof value !== "string" && same(value, asked.subject),
      )
    )
      return null;
    order ??= compileChronology(story.timeline, []);
    const before = valueAt(
      order,
      event,
      history.find((s) => s.event === undefined)?.value ?? null,
      history.flatMap((s) =>
        s.event === undefined ? [] : [{ event: s.event, value: s.value }],
      ),
    );
    return before.status === "holds" ? before.value : null;
  };
  const said = (state: EntityState, event: EventId): Said[] => {
    const attribute = normalizeStateAttribute(state.attribute);
    if (attribute === "location") return saidOfPlace(state);
    if (attribute === "heldBy")
      return saidOfHolder(state, holderBefore(state, event));
    if (attribute === "status") return saidOfStatus(state);
    const parts = [
      verb("became"),
      ...valueParts(state.value),
      verb(`in ${attribute}`),
    ];
    return parts.length === 2
      ? []
      : [
          {
            parts: [ref(state.subject), ...parts],
            sides: [{ subject: state.subject, parts }],
          },
        ];
  };
  return wanted.flatMap((state) => {
    const { event: at } = state;
    if (at === undefined) return [];
    return said(state, at).map(
      ({ turn, ...rest }): EventChange => ({
        ...rest,
        // The three together are what makes a state one of its own.
        key: ["state", formatRef(state.subject), state.attribute, turn]
          .filter((part) => part !== undefined)
          .join("/"),
        source: "state",
        at,
        record: null,
        note: state.note?.trim() ?? "",
      }),
    );
  });
};

const KNOWING = {
  knows: { since: "learned", until: "no longer knew" },
  believes: { since: "began to believe", until: "stopped believing" },
} as const;

const knowledge: Source = (story, asked) =>
  story.knowledge.flatMap((k) => {
    const turn = (end: "since" | "until", at: EventId): EventChange => {
      const parts = [
        verb(KNOWING[k.how][end], end === "since" ? "time" : "neutral"),
        // On the event itself its name would only be said again.
        k.what.kind === "event" && k.what.id === at
          ? words("this")
          : ref(k.what),
      ];
      return {
        key: `knowledge/${k.id}/${end}`,
        source: "knowledge",
        at,
        record: { kind: "knowledge", id: k.id },
        parts: [ref(actor(k.actor)), ...parts],
        sides: [{ subject: actor(k.actor), parts }],
        note: "",
      };
    };
    return [
      ...(isAt(asked, k.since) ? [turn("since", k.since)] : []),
      ...(isAt(asked, k.until) ? [turn("until", k.until)] : []),
    ];
  });

/** Said of whoever has the motivation, and of one that is nobody's. */
const TURNS: Record<
  DriveTurnHow,
  { readonly own: string; readonly alone: string; readonly into: string }
> = {
  satisfied: { own: "fulfilled", alone: "was fulfilled", into: "" },
  renounced: { own: "gave up", alone: "was given up", into: "" },
  replaced: { own: "replaced", alone: "was replaced", into: "with" },
  flipped: { own: "turned", alone: "turned", into: "into" },
};

const drives: Source = (story, asked) =>
  story.drives.flatMap((d: Drive) => {
    const what = ref(driveRef(d.id));
    const owner =
      d.actorId !== null && refExists(story, actor(d.actorId))
        ? actor(d.actorId)
        : null;
    const change = (
      key: string,
      at: EventId,
      { own, alone, side }: { own: string; alone: string; side: string },
      into: readonly ChangePart[] = [],
      note = "",
    ): EventChange => ({
      key: `drive/${d.id}/${key}`,
      source: "drive",
      at,
      record: driveRef(d.id),
      parts: owner
        ? [ref(owner), verb(own), what, ...into]
        : [what, verb(alone), ...into],
      sides: owner
        ? [{ subject: owner, parts: [verb(side), what, ...into] }]
        : [],
      note,
    });
    return [
      ...d.origins
        .filter((event) => isAt(asked, event))
        .map((event) =>
          change("origin", event, {
            own: "began pursuing",
            alone: "began",
            side: "pursuing",
          }),
        ),
      ...d.turns.flatMap((turn, i): EventChange[] => {
        if (!isAt(asked, turn.at)) return [];
        const said = TURNS[turn.how];
        return [
          change(
            `turn/${i}`,
            turn.at,
            { ...said, side: said.own },
            turn.into !== undefined && refExists(story, driveRef(turn.into))
              ? [verb(said.into), ref(driveRef(turn.into))]
              : [],
            turn.note.trim(),
          ),
        ];
      }),
    ];
  });

const counts: Source = (story, asked) =>
  // A quantity has a page of its own, and is on no one's as a change.
  "subject" in asked
    ? []
    : story.counts.flatMap((c) => {
        const series = countSeries(story, c);
        const texts = seriesTexts(c, series);
        return series.flatMap((step, i): EventChange[] =>
          isAt(asked, step.at)
            ? [
                {
                  key: `count/${c.id}`,
                  source: "count",
                  at: step.at,
                  record: { kind: "count", id: c.id },
                  parts: [
                    ref({ kind: "count", id: c.id }),
                    verb("became"),
                    words(texts[i] ?? `${step.value}`),
                  ],
                  sides: [],
                  note: step.note.trim(),
                },
              ]
            : [],
        );
      });

/** What an Etude is called until someone names it. */
export const etudeTitle = ({ title }: Etude): string =>
  title.trim() || "Untitled Etude";

/**
 * The events a World Etude runs between. A Story one runs through its scenes
 * (`world-state.ts`), so events it still names from when it was a World one
 * say nothing about it.
 */
export const etudeEnds = ({
  scope,
  since,
  until,
}: Etude): { readonly since?: EventId; readonly until?: EventId } =>
  scope === "world"
    ? {
        ...(since === undefined ? {} : { since }),
        ...(until === undefined ? {} : { until }),
      }
    : {};

const etudes: Source = (story, asked) =>
  story.etudes.flatMap((etude) => {
    const { id, outcome } = etude;
    const { since, until } = etudeEnds(etude);
    const turn = (end: "since" | "until", at: EventId): EventChange => {
      const parts: ChangePart[] = [
        verb(
          end === "since"
            ? "entered"
            : outcome === "abandoned"
              ? "abandoned"
              : "resolved",
          "arc",
        ),
        { kind: "etude", id, title: etudeTitle(etude) },
      ];
      return {
        key: `etude/${id}/${end}`,
        source: "etude",
        at,
        record: null,
        parts,
        // It is an arc of whatever it is linked with.
        sides: story.etudeLinks
          .filter(({ etudeId }) => etudeId === id)
          .map(({ target }) => ({ subject: target, parts })),
        note: "",
      };
    };
    return [
      ...(isAt(asked, since) ? [turn("since", since)] : []),
      ...(isAt(asked, until) ? [turn("until", until)] : []),
    ];
  });

/** In the order an event's list has them. */
const SOURCES: Record<EventChangeSource, Source> = {
  membership: memberships,
  relationship: relationships,
  state: states,
  knowledge,
  drive: drives,
  count: counts,
  etude: etudes,
};

const standing =
  (story: StoryView) =>
  (parts: readonly ChangePart[]): boolean =>
    parts.every((part) => part.kind !== "ref" || refExists(story, part.ref));

/**
 * What turns at `event`, by source. One that names a record that is gone is
 * left out, as `whatThisTouches` leaves out such links.
 */
export function eventChanges(story: StoryView, event: EventId): EventChange[] {
  const stands = standing(story);
  return Object.values(SOURCES)
    .flatMap((source) => source(story, { event }))
    .filter(({ parts }) => stands(parts));
}

const everyChange = new WeakMap<
  StoryView,
  ReadonlyMap<EventId, readonly EventChange[]>
>();

/**
 * `eventChanges` of every event that has any, each source read once. It is
 * worked out once for each story.
 */
export function allEventChanges(
  source: StoryView,
): ReadonlyMap<EventId, readonly EventChange[]> {
  const known = everyChange.get(source);
  if (known !== undefined) return known;
  const story = activeStory(source);
  const stands = standing(story);
  const found = new Map<EventId, EventChange[]>();
  for (const each of Object.values(SOURCES))
    for (const change of each(story, { every: true })) {
      if (!stands(change.parts)) continue;
      const list = found.get(change.at);
      if (list === undefined) found.set(change.at, [change]);
      else list.push(change);
    }
  everyChange.set(source, found);
  return found;
}

/** What was so of `subject` before any event: a state that names none. */
export function startingStates(story: StoryView, subject: Ref): Predicate[] {
  const stands = standing(story);
  return story.entityStates
    .filter(({ event }) => event === undefined)
    .flatMap((state): Predicate[] => {
      const { value } = state;
      const attribute = normalizeStateAttribute(state.attribute);
      const say = (parts: readonly ChangePart[]): Predicate[] => [
        { key: `state/${formatRef(state.subject)}/${attribute}`, parts },
      ];
      if (!same(state.subject, subject))
        return attribute === "heldBy" &&
          typeof value !== "string" &&
          same(value, subject)
          ? say([verb("had"), ref(state.subject)])
          : [];
      if (attribute === "status") return say(statusParts(value, state.note));
      const what = valueParts(value);
      if (what.length === 0) return [];
      if (attribute === "location") return say([verb("at"), ...what]);
      if (attribute === "heldBy")
        return typeof value === "string" && NOBODY.test(value.trim())
          ? []
          : say([verb("held by"), ...what]);
      return say([...what, verb(`in ${attribute}`)]);
    })
    .filter(({ parts }) => parts.length > 0 && stands(parts));
}

/** One change of a thing, as its own page says it. */
export interface Predicate {
  readonly key: string;
  readonly parts: readonly ChangePart[];
}

/**
 * What events changed about `subject`, by event: the same changes the events
 * list, each read from its side.
 */
export function changesOf(
  story: StoryView,
  subject: Ref,
): ReadonlyMap<EventId, readonly Predicate[]> {
  const stands = standing(story);
  const found = new Map<EventId, Predicate[]>();
  for (const source of Object.values(SOURCES))
    for (const { at, key, sides } of source(story, { subject }))
      sides.forEach((side, i) => {
        if (!same(side.subject, subject) || !stands(side.parts)) return;
        const list = found.get(at) ?? [];
        // Both ends of one change can be the same thing.
        list.push({ key: `${key}/${i}`, parts: side.parts });
        found.set(at, list);
      });
  return found;
}
