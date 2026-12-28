/**
 * What the Narrative Director is given beside the characters' moves
 * (`../agent/simulate.ts`): the author's whole board at one moment, with every
 * secret in it. None of this may reach a Player, whose side is
 * `./actor-sim.ts`.
 *
 * Every line names its record by ref, so that what the Director proposes can
 * name it too. A long list is cut and says so.
 */

import { compareEvents } from "../time/chronology";
import type { EventId } from "../time/timeline";
import type { Moment } from "./actor-sim";
import { countSeries, stepText } from "./counts";
import { analyzePacing, pacingSignals, signalLine } from "./pacing";
import { readLines, toldLines } from "./reading";
import { describe, formatRef, shortDescribe } from "./refs";
import { enabledRules } from "./rules";
import { storyWithBeatLinks } from "./scene-links";
import {
  BEAT_LINK_KINDS,
  type Beat,
  beatsOfScene,
  type Etude,
  type Ref,
  type StoryView,
} from "./story";
import { unusedSetUps } from "./threads";
import { activeStory, canonicalStory } from "./trash";
import {
  sceneWorldContext,
  type ValueState,
  type WorldStateSnapshot,
  worldStateAt,
} from "./world-state";

/** Each part as the lines it is sent as. A new part needs a head below. */
export type DirectorBoard = {
  readonly premise: readonly string[];
  readonly moment: readonly string[];
  readonly situation: readonly string[];
  /** The writer's, for the Director alone. */
  readonly directorNotes: readonly string[];
  readonly scene: readonly string[];
  readonly beats: readonly string[];
  readonly told: readonly string[];
  readonly cast: readonly string[];
  readonly beliefs: readonly string[];
  readonly state: readonly string[];
  readonly ties: readonly string[];
  readonly questions: readonly string[];
  readonly setUps: readonly string[];
  readonly clocks: readonly string[];
  readonly fronts: readonly string[];
  readonly canon: readonly string[];
  readonly pacing: readonly string[];
  readonly rules: readonly string[];
  readonly events: readonly string[];
  readonly accounts: readonly string[];
  readonly facts: readonly string[];
  readonly drives: readonly string[];
  readonly undecided: readonly string[];
  readonly things: readonly string[];
};

const HEADS = {
  premise: "The premise",
  moment: "When this is",
  situation: "The situation, as the characters were told it",
  directorNotes: "The author's notes for you alone. No character knows these",
  scene: "The scene, as the author has it",
  beats: "The beats the scene already has, in order",
  told: "What the reader has been told before it, and what is held back",
  cast: "The characters who were played",
  beliefs: "What they know or believe now",
  state: "How things stand",
  ties: "Their ties",
  questions: "What the reader is waiting to learn",
  setUps: "Set up and not paid off yet",
  clocks: "Counts near a value that matters",
  fronts: "Arcs under way, and where each goes if nobody steps in",
  canon: "Fixed events still to come. The story has to be able to reach them",
  pacing: "Pacing. A quiet stretch can be right",
  rules: "Laws of this world",
  events: "Events, as they really happen",
  accounts: "Accounts of events, which may be false",
  facts: "Facts",
  drives: "Wants",
  undecided: "What the author hasn't settled",
  things: "Things and places",
} as const satisfies Record<keyof DirectorBoard, string>;

const PARTS = Object.keys(HEADS) as (keyof DirectorBoard)[];

/** At most so many lines of one part. */
const MOST = 80;

const capped = (lines: readonly string[]) =>
  lines.length <= MOST
    ? lines
    : [...lines.slice(0, MOST), `…and ${lines.length - MOST} more`];

/** A count this share of its threshold away from it is near it. */
const NEAR = 0.25;

const holdsText = <T>(state: ValueState<T>, text: (value: T) => string) =>
  state.status === "holds"
    ? text(state.value)
    : state.status === "uncertain"
      ? `not certain: ${state.candidates
          .map(({ value }) => (value === null ? "nothing" : text(value)))
          .join(" or ")}`
      : null;

export function directorBoard(
  source: StoryView,
  moment: Moment,
  input: {
    readonly sceneId?: string | undefined;
    readonly actorIds: readonly string[];
    readonly situation?: string | undefined;
    readonly directorNotes?: string | undefined;
  },
): DirectorBoard {
  const own = activeStory(canonicalStory(source));
  const story = storyWithBeatLinks(own);
  const { chronology, eventId } = moment;
  const index = story.scenes.findIndex(({ id }) => id === input.sceneId);
  const scene = story.scenes[index];
  const world: WorldStateSnapshot = worldStateAt(story, chronology, eventId);
  const around = scene && sceneWorldContext(story, chronology, scene.id);
  const cast = new Set(input.actorIds);
  const name = (ref: Ref) => shortDescribe(story, ref);
  const event = (id: EventId) => describe(story, { kind: "event", id });
  const text = (words: string | undefined) => (words?.trim() ? [words] : []);
  const when = (id: EventId) => {
    if (moment.now.includes(id)) return "now";
    const order = compareEvents(chronology, id, eventId);
    return order === "before"
      ? "before"
      : order === "after"
        ? "later"
        : order === "concurrent"
          ? "around now"
          : "at a time not known";
  };
  const placeOf = (id: string | undefined) =>
    story.scenes.findIndex((s) => s.id === id);

  return {
    premise: text(story.premise),
    moment: moment.now.flatMap((id) =>
      story.timeline.events
        .filter((e) => e.id === id)
        .map(({ summary }) => [event(id), ...text(summary)].join(": ")),
    ),
    situation: text(input.situation),
    directorNotes: text(input.directorNotes),
    scene: scene ? readLines(own, { kind: "scene", id: scene.id }) : [],
    beats: scene
      ? beatsOfScene(own, scene.id).map((b) => beatLine(own, b))
      : [],
    told: scene ? toldLines(own, scene.id) : [],
    cast: input.actorIds.flatMap((id) => [
      ...readLines(own, { kind: "actor", id }),
      "",
    ]),
    beliefs: world.knowledge.flatMap(({ record, state }) =>
      cast.has(record.actor) && state.status !== "absent"
        ? [
            `${describe(story, { kind: "knowledge", id: record.id })}${state.status === "uncertain" ? ", though since when isn't certain" : ""}`,
          ]
        : [],
    ),
    state: [...world.entityStates.values()].flatMap((attributes) =>
      [...attributes].flatMap(([attribute, state]) => {
        const said = holdsText(state, ({ value }) =>
          typeof value === "string" ? value : name(value),
        );
        const of =
          state.status === "holds"
            ? state.value.subject
            : state.status === "uncertain"
              ? state.candidates.find(({ value }) => value)?.value?.subject
              : undefined;
        return said === null || of === undefined
          ? []
          : [`${name(of)} ${attribute}: ${said}`];
      }),
    ),
    ties: world.relationships.flatMap(({ relationship: tie, state }) =>
      state.status !== "absent" &&
      [tie.from, tie.to].some(
        ({ kind, id }) => kind === "actor" && cast.has(id),
      )
        ? [
            `${name(tie.from)} ${tie.kind} ${name(tie.to)}${tie.note.trim() ? `: ${tie.note}` : ""}`,
          ]
        : [],
    ),
    questions: story.readerQuestions
      .filter(({ opensAt, answeredAt }) => {
        const [opens, answered] = [placeOf(opensAt), placeOf(answeredAt)];
        return index === -1
          ? answered === -1
          : opens <= index && (answered === -1 || answered >= index);
      })
      .map(({ id }) => describe(story, { kind: "readerQuestion", id })),
    setUps: unusedSetUps(
      story,
      index === -1 ? story.scenes.length - 1 : index - 1,
    ).map(
      ({ ref, scene: from }) => `${describe(story, ref)}, in scene:${from}`,
    ),
    clocks: world.counts.flatMap(({ count, state }) => {
      if (state.status !== "holds") return [];
      // Changes that no order tells apart can agree on a value. Then no step
      // is the one that holds, and only a fixed threshold can be said.
      const step = countSeries(story, count).find(
        ({ at }) => at === state.since,
      ) ?? {
        at: "",
        value: state.value,
        note: "",
        ...(typeof count.threshold === "number"
          ? { threshold: count.threshold }
          : {}),
        ...(count.total === undefined ? {} : { total: count.total }),
      };
      return step.threshold !== undefined &&
        Math.abs(step.threshold - step.value) <=
          Math.max(1, Math.abs(step.threshold) * NEAR)
        ? [
            `${describe(story, { kind: "count", id: count.id })}: ${stepText(count, step)}`,
          ]
        : [];
    }),
    fronts: [...world.worldEtudes, ...(around?.storyEtudes ?? [])].flatMap(
      ({ etude, status }) =>
        status === "active" || status === "uncertain" ? [frontLine(etude)] : [],
    ),
    canon: story.timeline.events
      .filter(({ id, canon }) => canon && when(id) !== "before")
      .map(({ id, summary }) =>
        [`${event(id)} (${when(id)})`, ...text(summary)].join(": "),
      ),
    pacing: pacingSignals(analyzePacing(story)).map((signal) =>
      signalLine(signal).replace(/^- /, ""),
    ),
    // What each says, and not its code: the check of an edit runs that.
    rules: enabledRules(story).map(({ id, name: title, description }) =>
      [`rule:${id} ("${title}")`, ...text(description)].join(": "),
    ),
    events: story.timeline.events.map(({ id, summary, tags = [] }) =>
      [
        `${event(id)} (${when(id)}${tags.length ? `; tags: ${tags.join(", ")}` : ""})`,
        ...text(summary),
      ].join(": "),
    ),
    accounts: story.versions.map(
      ({ id, event: of }) =>
        `${describe(story, { kind: "version", id })} of event:${of}`,
    ),
    facts: story.facts.map(({ id }) => describe(story, { kind: "fact", id })),
    drives: story.drives.map(
      ({ id, actorId }) =>
        `${describe(story, { kind: "drive", id })}${actorId === null ? "" : `, of actor:${actorId}`}`,
    ),
    undecided: story.openQuestions
      .filter(({ answer }) => answer === undefined)
      .map(({ id, candidates }) =>
        [
          describe(story, { kind: "openQuestion", id }),
          ...candidates.map((c) =>
            describe(story, { kind: "candidate", questionId: id, id: c.id }),
          ),
        ].join(" / "),
      ),
    things: [
      ...story.objects.map(({ id }): Ref => ({ kind: "object", id })),
      ...story.entities.map(({ id }): Ref => ({ kind: "entity", id })),
    ].map((ref) => describe(story, ref)),
  };
}

const frontLine = ({ id, title, summary, trajectory }: Etude) =>
  [
    `etude:${id} ("${title}")`,
    ...(summary.trim() ? [summary] : []),
    ...(trajectory?.trim() ? [`If nobody steps in: ${trajectory}`] : []),
  ].join(". ");

const beatLine = (story: StoryView, beat: Beat) =>
  [
    `${formatRef({ kind: "beat", sceneId: beat.sceneId, id: beat.id })} ("${beat.name}")`,
    ...(beat.summary.trim() ? [beat.summary] : []),
    ...(beat.depicts?.length
      ? [`depicts ${beat.depicts.map((id) => `event:${id}`).join(", ")}`]
      : []),
    ...BEAT_LINK_KINDS.flatMap((how) =>
      beat[how]?.length
        ? [
            `${how} ${beat[how].map((ref) => shortDescribe(story, ref)).join(", ")}`,
          ]
        : [],
    ),
  ].join(" / ");

/** The board as the Director reads it, with every part that says something. */
export const directorBoardLines = (board: DirectorBoard): string[] =>
  PARTS.flatMap((part) =>
    board[part].length === 0
      ? []
      : ["", `## ${HEADS[part]}`, ...capped(board[part])],
  ).slice(1);
