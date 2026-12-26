/**
 * What an event changes in the world: every turn of the story's state that is
 * anchored to it, as someone, a verb and what it is about. Memberships,
 * knowledge, motivations and quantities say when they turn by naming an event;
 * this reads them from the event's side.
 *
 * A new kind of state that turns at events adds a source here and a function
 * in `SOURCES`. What shows the list reads only `parts`.
 */
import { countSeries, seriesTexts } from "./counts";
import type { Drive, DriveTurnHow, Ref, Story } from "./story";
import { refExists } from "./story";

export type EventChangeSource = "membership" | "knowledge" | "drive" | "count";

/** A change reads as its parts in a row: "Ivo", "joined", "Kestrel Guild". */
export type ChangePart =
  | { readonly kind: "ref"; readonly ref: Ref }
  | { readonly kind: "verb"; readonly text: string }
  | { readonly kind: "text"; readonly text: string };

export interface EventChange {
  /** Its own in the event's list, and the same after an edit elsewhere. */
  readonly key: string;
  readonly source: EventChangeSource;
  /** The record that says so, where it can be referred to. */
  readonly record: Ref | null;
  readonly parts: readonly ChangePart[];
  readonly note: string;
}

const ref = (to: Ref): ChangePart => ({ kind: "ref", ref: to });
const verb = (text: string): ChangePart => ({ kind: "verb", text });
const words = (text: string): ChangePart => ({ kind: "text", text });
const actor = (id: string): Ref => ({ kind: "actor", id });
const driveRef = (id: string): Ref => ({ kind: "drive", id });

type Source = (story: Story, event: string) => EventChange[];

const memberships: Source = (story, event) =>
  story.memberships.flatMap((m) => {
    const turn = (end: "since" | "until", said: string): EventChange => ({
      key: `membership/${m.id}/${end}`,
      source: "membership",
      record: null,
      parts: [ref(actor(m.member)), verb(said), ref(actor(m.group))],
      note: "",
    });
    return [
      ...(m.since === event ? [turn("since", "joined")] : []),
      ...(m.until === event ? [turn("until", "left")] : []),
    ];
  });

const KNOWING = {
  knows: { since: "learned", until: "no longer knew" },
  believes: { since: "began to believe", until: "stopped believing" },
} as const;

const knowledge: Source = (story, event) =>
  story.knowledge.flatMap((k) => {
    const turn = (end: "since" | "until"): EventChange => ({
      key: `knowledge/${k.id}/${end}`,
      source: "knowledge",
      record: { kind: "knowledge", id: k.id },
      parts: [
        ref(actor(k.actor)),
        verb(KNOWING[k.how][end]),
        // On the event itself its name would only be said again.
        k.what.kind === "event" && k.what.id === event
          ? words("this")
          : ref(k.what),
      ],
      note: "",
    });
    return [
      ...(k.since === event ? [turn("since")] : []),
      ...(k.until === event ? [turn("until")] : []),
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

const drives: Source = (story, event) =>
  story.drives.flatMap((d: Drive) => {
    const what = ref(driveRef(d.id));
    const owner =
      d.actorId !== null && refExists(story, actor(d.actorId))
        ? ref(actor(d.actorId))
        : null;
    const say = (own: string, alone: string): ChangePart[] =>
      owner ? [owner, verb(own), what] : [what, verb(alone)];
    return [
      ...(d.origins.includes(event)
        ? [
            {
              key: `drive/${d.id}/origin`,
              source: "drive" as const,
              record: driveRef(d.id),
              parts: say("began pursuing", "began"),
              note: "",
            },
          ]
        : []),
      ...d.turns.flatMap((turn, i): EventChange[] => {
        if (turn.at !== event) return [];
        const said = TURNS[turn.how];
        const into =
          turn.into !== undefined && refExists(story, driveRef(turn.into))
            ? [verb(said.into), ref(driveRef(turn.into))]
            : [];
        return [
          {
            key: `drive/${d.id}/turn/${i}`,
            source: "drive",
            record: driveRef(d.id),
            parts: [...say(said.own, said.alone), ...into],
            note: turn.note.trim(),
          },
        ];
      }),
    ];
  });

const counts: Source = (story, event) =>
  story.counts.flatMap((c) => {
    const series = countSeries(story, c);
    const texts = seriesTexts(c, series);
    return series.flatMap((step, i): EventChange[] =>
      step.at === event
        ? [
            {
              key: `count/${c.id}`,
              source: "count",
              record: { kind: "count", id: c.id },
              parts: [
                ref({ kind: "count", id: c.id }),
                verb("became"),
                words(texts[i] ?? `${step.value}`),
              ],
              note: step.note.trim(),
            },
          ]
        : [],
    );
  });

const SOURCES: Record<EventChangeSource, Source> = {
  membership: memberships,
  knowledge,
  drive: drives,
  count: counts,
};

/**
 * What turns at `event`, by source. One that names a record that is gone is
 * left out, as `whatThisTouches` leaves out such links.
 */
export function eventChanges(story: Story, event: string): EventChange[] {
  return Object.values(SOURCES)
    .flatMap((source) => source(story, event))
    .filter(({ parts }) =>
      parts.every((part) => part.kind !== "ref" || refExists(story, part.ref)),
    );
}
