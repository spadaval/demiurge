import { eventCycleMessage, resolveEventHierarchy } from "../time/hierarchy";
import {
  describeEra,
  describeEraMoment,
  describeEraWhen,
  erasOf,
} from "./eras";
import { storyWithBeatLinks } from "./scene-links";
import { activeStory } from "./trash";
/**
 * A whole story as text a person can read, with no IDs: names, wants and
 * questions stand in for the records they belong to. It is the author's
 * bible, read while working on the story; it is not the story, and readers
 * never see it. The prose lives in each scene's own file.
 *
 * It says each thing once, in the order an author would want it, so it stays
 * easy to read: a want is printed in full only under its actor and named in a
 * few words elsewhere, a relation is printed once, and a constraint the
 * positions already satisfy is left out. Open questions are grouped by where
 * they stand (`questionState`), with the candidates ruled out and why. An
 * event's causes are named after it ("because of …"), and a scene's links
 * after the scene.
 */

import {
  type Chronology,
  compareEvents,
  compileChronology,
  type PointOrder,
} from "../time/chronology";
import type {
  Constraint,
  Duration,
  Position,
  Timeline,
} from "../time/timeline";
import { daysBetween, describeYears } from "./calendar";
import { storyContradictions } from "./contradictions";
import { countSeries, seriesTexts } from "./counts";
import { CRAFT_FIELDS, type CraftMetadata } from "./metadata";
import { eventsInStoryOrder, membershipsInStoryOrder } from "./order";
import {
  type Beat,
  beatNamed,
  beatsOfScene,
  type DriveTurn,
  type OpenQuestion,
  questionState,
  type ReaderQuestion,
  type Ref,
  SCENE_LINK_KINDS,
  type StoryView,
} from "./story";

type Section = {
  /** What `render --section` takes. */
  name: string;
  title: string;
  lines: (story: StoryView) => string[];
};

/**
 * The bible's sections, in order. Open questions get one section per state
 * (`questionState`), titled after it.
 */
const SECTIONS: readonly Section[] = [
  {
    name: "premise",
    title: "Premise",
    lines: (story) => (story.premise.trim() === "" ? [] : [story.premise]),
  },
  {
    name: "craft",
    title: "Summary and craft defaults",
    lines: (story) => {
      const fields = (metadata: CraftMetadata) =>
        Object.keys(CRAFT_FIELDS).flatMap((key) => {
          const value = Reflect.get(metadata, key);
          return typeof value === "string" ? [`${key}: ${value}`] : [];
        });
      return [
        ...fields(story),
        ...story.books.flatMap((book) => {
          const lines = fields(book);
          return lines.length
            ? [
                `Book ${JSON.stringify(book.id)} (${book.title}):`,
                ...lines.map((line) => `  ${line}`),
              ]
            : [];
        }),
      ];
    },
  },
  {
    name: "eras",
    title: "Eras",
    lines: (story) => erasOf(story).map((era) => `- ${describeEra(era)}`),
  },
  { name: "people", title: "People and groups", lines: actorLines },
  {
    name: "unheld-wants",
    title: "Wants nobody holds yet",
    lines: unheldDriveLines,
  },
  { name: "events", title: "Events, in story order", lines: eventLines },
  {
    name: "relationships",
    title: "Relationships",
    lines: (story) =>
      story.relationships.map(
        (r) =>
          `- ${refName(story, r.from)} ${r.kind} ${refName(story, r.to)}${spanText(story, r.since, r.until)}${r.note ? `. ${r.note}` : ""}`,
      ),
  },
  {
    name: "states",
    title: "Starting states and changes",
    lines: (story) =>
      story.entityStates.map(
        (s) =>
          `- ${refName(story, s.subject)}, ${s.attribute} (${s.event === undefined ? "initially" : eventLabel(story, s.event)}): ${typeof s.value === "string" ? s.value : refName(story, s.value)}${s.note ? `. ${s.note}` : ""}`,
      ),
  },
  {
    name: "etudes",
    title: "Etudes",
    lines: (story) =>
      story.etudes.map((e) => {
        const targets = story.etudeLinks
          .filter((l) => l.etudeId === e.id)
          .map((l) => refName(story, l.target));
        return joined([
          `- **${named(e.title)}** (${e.scope})${spanText(story, e.since, e.until)}`,
          e.outcome,
          e.summary,
          e.trajectory === undefined
            ? undefined
            : sentence(`If nobody steps in: ${e.trajectory}`),
          targets.length ? `Linked to ${targets.join(", ")}.` : undefined,
        ]);
      }),
  },
  { name: "counts", title: "Counts, as they change", lines: countLines },
  {
    name: "world",
    title: "The world",
    lines: (story) => story.facts.map((fact) => `- ${sentence(fact.text)}`),
  },
  { name: "things", title: "Things", lines: objectLines },
  {
    name: "knowledge",
    title: "Who knows or believes what",
    lines: knowledgeLines,
  },
  { name: "scenes", title: "Scenes, in telling order", lines: sceneLines },
  {
    name: "reader-questions",
    title: "Reader questions, in the order they are raised",
    lines: readerLines,
  },
  {
    name: "undecided",
    title: "Open questions: undecided",
    lines: openQuestionLines,
  },
  {
    name: "decided",
    title: "Open questions: decided, not revealed yet",
    lines: (story) => answeredLines(story, "decided"),
  },
  {
    name: "revealed",
    title: "Open questions: revealed",
    lines: (story) => answeredLines(story, "revealed"),
  },
  {
    name: "left-open",
    title: "Open questions: left open for the reader",
    lines: leftOpenLines,
  },
  {
    name: "contradictions",
    title: "Where the story pulls against itself",
    lines: contradictionLines,
  },
];

/** The names `renderStory` takes, in the order it prints them. */
export const RENDER_SECTION_NAMES = SECTIONS.map(({ name }) => name);

/**
 * The story as Markdown-like text: every section with something in it, or
 * only the named ones. A named section with nothing in it says so, so asking
 * for it never prints nothing.
 */
export function renderStory(
  story: StoryView,
  only?: readonly string[],
): string {
  story = activeStory(story);
  const sections = SECTIONS.filter(
    ({ name }) => only === undefined || only.includes(name),
  )
    .map(({ title, lines }) => {
      const text = section(title, lines(story));
      return text === "" && only !== undefined
        ? `## ${title}\n\n(nothing yet)`
        : text;
    })
    .filter((text) => text !== "");
  return `${sections.join("\n\n")}\n`;
}

/** Words in `text`, counted as runs of non-space characters. */
export function wordCount(text: string): number {
  return text.split(/\s+/).filter((word) => word !== "").length;
}

function section(title: string, lines: string[]): string {
  return lines.length === 0 ? "" : [`## ${title}`, "", ...lines].join("\n");
}

const UNNAMED = "(unnamed)";
const named = (text: string | undefined) =>
  text === undefined || text.trim() === "" ? UNNAMED : text;

/** A sentence-like run of parts, skipping blank ones. */
const joined = (parts: readonly (string | undefined)[]) =>
  parts.filter((part) => part !== undefined && part.trim() !== "").join(" ");

/** The text, ending with a full stop unless it already ends a sentence. */
function sentence(text: string): string {
  const trimmed = text.trim();
  return /[.!?…:]["'”’)\]]*$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function actorName(story: StoryView, id: string | null): string | undefined {
  return story.actors.find((actor) => actor.id === id)?.name;
}

function eventLabel(story: StoryView, id: string): string {
  return named(story.timeline.events.find((event) => event.id === id)?.label);
}

/** The fewest words a reference to a want or a record's text starts with. */
const SHORT_WORDS = 5;
/** The most words such a reference uses. */
const MAX_SHORT_WORDS = 8;

/** The first `count` words of `text`, with "…" if any were left out. */
function firstWords(text: string, count: number): string {
  const words = text.trim().split(/\s+/);
  if (words.length <= count) return text.trim().replace(/[.!?…:;,]+$/, "");
  return `${words
    .slice(0, count)
    .join(" ")
    .replace(/[.!?…:;,]+$/, "")}…`;
}

/** A drive's want in the fewest words, from five up to eight, that tell it apart. */
function wantWords(story: StoryView, id: string): string {
  const drive = story.drives.find((d) => d.id === id);
  if (drive === undefined) return UNNAMED;
  const want = named(drive.want);
  const rivals = story.drives
    .filter((d) => d.id !== id && d.actorId === drive.actorId)
    .map((d) => named(d.want));
  for (let count = SHORT_WORDS; count < MAX_SHORT_WORDS; count++) {
    const short = firstWords(want, count);
    if (rivals.every((other) => firstWords(other, count) !== short)) {
      return short;
    }
  }
  return firstWords(want, MAX_SHORT_WORDS);
}

/**
 * A drive named by its actor and the first words of its want, `Joel: "Find
 * where he belongs"`: the want is printed in full only under its actor.
 */
function driveName(story: StoryView, id: string): string {
  const drive = story.drives.find((d) => d.id === id);
  if (drive === undefined) return UNNAMED;
  const owner = actorName(story, drive.actorId);
  const want = `"${wantWords(story, id)}"`;
  return owner === undefined ? want : `${owner}: ${want}`;
}

function sceneTitle(story: StoryView, id: string): string {
  return named(story.scenes.find((scene) => scene.id === id)?.title);
}

/** Text printed in full elsewhere, in its first few words. */
const shortText = (text: string | undefined) =>
  firstWords(named(text), MAX_SHORT_WORDS);

/** What a reference names, in words. */
function refName(story: StoryView, ref: Ref): string {
  switch (ref.kind) {
    case "actor":
      return named(actorName(story, ref.id));
    case "drive":
      return driveName(story, ref.id);
    case "fact":
      return shortText(story.facts.find((f) => f.id === ref.id)?.text);
    case "readerQuestion":
      return shortText(
        story.readerQuestions.find((q) => q.id === ref.id)?.question,
      );
    case "event":
      return eventLabel(story, ref.id);
    case "scene":
      return `the scene "${sceneTitle(story, ref.id)}"`;
    case "openQuestion":
      return shortText(
        story.openQuestions.find((q) => q.id === ref.id)?.question,
      );
    case "candidate":
      return shortText(
        story.openQuestions
          .find((q) => q.id === ref.questionId)
          ?.candidates.find((c) => c.id === ref.id)?.answer,
      );
    case "version": {
      const version = story.versions.find((v) => v.id === ref.id);
      if (version === undefined) return UNNAMED;
      const event = eventLabel(story, version.event);
      return version.by.length === 0
        ? `an account of ${event}`
        : `${tellers(story, version.by)}'s account of ${event}`;
    }
    case "knowledge": {
      const k = story.knowledge.find((x) => x.id === ref.id);
      if (k === undefined) return UNNAMED;
      // Knowledge of knowledge is named one level deep.
      const what =
        k.what.kind === "knowledge"
          ? `what ${named(actorName(story, story.knowledge.find((x) => x.id === k.what.id)?.actor ?? null))} holds`
          : refName(story, k.what);
      return `${named(actorName(story, k.actor))} ${k.how}: ${what}`;
    }
    case "object":
      return named(story.objects.find((o) => o.id === ref.id)?.name);
    case "entity":
      return named(story.entities.find((e) => e.id === ref.id)?.name);
    case "count":
      return named(story.counts.find((c) => c.id === ref.id)?.label);
    case "rule":
      return named(story.rules.find((r) => r.id === ref.id)?.name);
    case "beat":
      return `${shortText(beatNamed(story, ref)?.name)} in the scene "${sceneTitle(story, ref.sceneId)}"`;
  }
}

const RELATION_WORDS = {
  opposes: "Opposes",
  allies: "Allied with",
  competes: "Competes with",
} as const;

/** The drive's want, then its details, each prefixed. */
function driveLines(
  story: StoryView,
  id: string,
  head: string,
  indent: string,
): string[] {
  const drive = story.drives.find((d) => d.id === id);
  if (drive === undefined) return [];
  const lines = [
    `${head}${sentence(`Wants: ${named(drive.want)}`)} ${joined([
      drive.stakes.trim() === ""
        ? undefined
        : sentence(`At stake: ${drive.stakes}`),
      drive.method.trim() === "" ? undefined : sentence(`How: ${drive.method}`),
    ])}`.trimEnd(),
  ];
  const sub = indent;
  if (drive.origins.length > 0) {
    lines.push(
      `${sub}Comes from: ${drive.origins.map((e) => eventLabel(story, e)).join("; ")}.`,
    );
  }
  // Printed once, under the drive that holds it.
  for (const relation of drive.relations) {
    lines.push(
      `${sub}${RELATION_WORDS[relation.type]} ${driveName(story, relation.to)}.`,
    );
  }
  // Its life, in the order it happens.
  for (const turn of drive.turns) {
    lines.push(`${sub}${turnText(story, turn)}`);
  }
  for (const other of story.drives) {
    for (const turn of other.turns) {
      if (turn.into === id) {
        lines.push(
          `${sub}${turn.how === "replaced" ? "Replaces" : "Flipped from"} ${driveName(story, other.id)}.`,
        );
      }
    }
  }
  return lines;
}

const TURN_WORDS = {
  satisfied: "Satisfied",
  renounced: "Renounced",
  replaced: "Replaced",
  flipped: "Flipped",
} as const;

/** `Replaced by Danny: "Let it go" at The funeral: he lets her be.` */
function turnText(story: StoryView, turn: DriveTurn): string {
  const into =
    turn.into === undefined
      ? ""
      : ` ${turn.how === "replaced" ? "by" : "into"} ${driveName(story, turn.into)}`;
  const at = turn.at === undefined ? "" : ` at ${eventLabel(story, turn.at)}`;
  const note = turn.note.trim() === "" ? "" : `: ${turn.note.trim()}`;
  return sentence(`${TURN_WORDS[turn.how]}${into}${at}${note}`);
}

/** `- **The knife**. Doran's. Planted in "The gift"; paid off in "The duel".` */
function objectLines(story: StoryView): string[] {
  return story.objects.map((object) => {
    const ref: Ref = { kind: "object", id: object.id };
    const scenesWith = (how: "plants" | "paysOff") =>
      storyWithBeatLinks(story)
        .scenes.filter((scene) =>
          scene[how].some((r) => r.kind === "object" && r.id === object.id),
        )
        .map((scene) => `"${named(scene.title)}"`)
        .join(", ");
    const planted = scenesWith("plants");
    const paid = scenesWith("paysOff");
    const events = story.participants
      .filter((p) => p.who.kind === ref.kind && p.who.id === ref.id)
      .map(
        (p) =>
          `${eventLabel(story, p.event)}${p.role.trim() === "" ? "" : ` (${p.role.trim()})`}`,
      );
    return `- ${joined([
      `**${named(object.name)}**.`,
      object.notes.trim() === "" ? undefined : sentence(object.notes),
      planted === "" ? undefined : `Planted in ${planted}.`,
      paid === "" ? undefined : `Paid off in ${paid}.`,
      events.length === 0 ? undefined : `In ${events.join("; ")}.`,
    ])}`;
  });
}

/** ` With Ama (the seller), the core.` after an event, or nothing. */
function participantText(story: StoryView, event: string): string {
  const who = story.participants
    .filter((p) => p.event === event)
    .map(
      (p) =>
        `${refName(story, p.who)}${p.role.trim() === "" ? "" : ` (${p.role.trim()})`}`,
    );
  return who.length === 0 ? "" : ` With ${who.join(", ")}.`;
}

/** ` (from Signs on until The wreck)`, or nothing for always. */
function spanText(story: StoryView, since?: string, until?: string): string {
  const parts = [
    since === undefined ? undefined : `from ${eventLabel(story, since)}`,
    until === undefined ? undefined : `until ${eventLabel(story, until)}`,
  ].filter((part) => part !== undefined);
  return parts.length === 0 ? "" : ` (${parts.join(" ")})`;
}

/** `Member of The crew (from Signs on).` and `Members: Ivo; Mara.`, or nothing. */
function membershipText(story: StoryView, actor: string): string[] {
  const of = membershipsInStoryOrder(story)
    .filter((m) => m.member === actor)
    .map(
      (m) =>
        `${named(actorName(story, m.group))}${spanText(story, m.since, m.until)}`,
    );
  const members = membershipsInStoryOrder(story)
    .filter((m) => m.group === actor)
    .map(
      (m) =>
        `${named(actorName(story, m.member))}${spanText(story, m.since, m.until)}`,
    );
  return [
    ...(of.length === 0 ? [] : [`Member of ${of.join("; ")}.`]),
    ...(members.length === 0 ? [] : [`Members: ${members.join("; ")}.`]),
  ];
}

function actorLines(story: StoryView): string[] {
  return story.actors.flatMap((actor) => [
    `- ${joined([
      `**${named(actor.name)}**${actor.kind === "organization" ? " (a group)" : ""}.`,
      actor.notes.trim() === "" ? undefined : sentence(actor.notes),
      ...membershipText(story, actor.id),
    ])}`,
    ...story.drives
      .filter((drive) => drive.actorId === actor.id)
      .flatMap((drive) => driveLines(story, drive.id, "  ", "    ")),
  ]);
}

function unheldDriveLines(story: StoryView): string[] {
  return story.drives
    .filter((drive) => actorName(story, drive.actorId) === undefined)
    .flatMap((drive) => driveLines(story, drive.id, "- ", "    "));
}

function positionText(
  story: StoryView,
  position: Position | undefined,
): string {
  return position === undefined
    ? ""
    : ` (${describePosition(story, position)})`;
}

/**
 * Where a position is on the world clock, in the timeline's unit: dates for
 * a year clock (`year 1203`, `3 to 5 June 1131`), in the world's eras where
 * it has them (`312 BT`, `3 June 12 AT`), plain numbers for any
 * other (`day 3 to 6`), with the writer's note on how exact it is quoted
 * after it so it doesn't read as part of the position.
 */
export function describePosition(story: StoryView, position: Position): string {
  story = activeStory(story);
  const { worldUnit } = story.timeline;
  const precision =
    position.precision === null ? "" : `, noted "${position.precision}"`;
  if (worldUnit === "year")
    return `${describeEraWhen(position, erasOf(story))}${precision}`;
  const range =
    position.start === position.end
      ? `${position.start}`
      : `${position.start} to ${position.end}`;
  return `${worldUnit} ${range}${precision}`;
}

/** The time set between two events: `3 years (give or take 1 year)`. */
export function gapText(
  story: StoryView,
  { amount, tolerance }: Pick<Duration, "amount" | "tolerance">,
): string {
  const { worldUnit } = story.timeline;
  const inYears = worldUnit === "year";
  const span = inYears
    ? describeYears(amount)
    : `${amount} ${worldUnit}${amount === 1 ? "" : "s"}`;
  return tolerance === undefined
    ? span
    : `${span} (give or take ${inYears ? describeYears(tolerance) : tolerance})`;
}

function constraintText(story: StoryView, c: Constraint): string {
  const other = eventLabel(story, c.b);
  const gap = c.duration === null ? "" : `${gapText(story, c.duration)} `;
  switch (c.relation) {
    case "before":
      return `${gap}before ${other}`;
    case "after":
      return `${gap}after ${other}`;
    case "during":
      return `during ${other}`;
    case "simultaneous":
      return `at the same time as ${other}`;
  }
}

const worldPositionOf = (story: StoryView, id: string) =>
  story.timeline.positions.find((p) => p.event === id && p.frame === "world");

/** `year 30`, `year 1200 to 1210, spring`, or undefined if it has no place. */
export function eventTime(story: StoryView, id: string): string | undefined {
  story = activeStory(story);
  const text = positionText(story, worldPositionOf(story, id));
  return text === "" ? undefined : text.slice(2, -1);
}

/**
 * When an event is, for a count value at it: `eventTime`, with when the
 * value takes effect (its start) for an event longer than a day, since a
 * value holds from its event's start: `8 to 18 June 1131, from 8 June 1131`.
 */
export function countTime(story: StoryView, id: string): string | undefined {
  story = activeStory(story);
  const when = eventTime(story, id);
  const position = worldPositionOf(story, id);
  if (
    when === undefined ||
    position === undefined ||
    story.timeline.worldUnit !== "year" ||
    daysBetween(position.start, position.end) <= 1 + 1e-6
  ) {
    return when;
  }
  return `${when}, from ${describeEraMoment(position.start, erasOf(story))}`;
}

/** Each count, then its values in story order, a line apiece. */
function countLines(story: StoryView): string[] {
  return story.counts.flatMap((count) => {
    const of = story.counts.find((c) => c.id === count.of);
    const head = joined([
      `- **${named(count.label)}**${of === undefined ? "" : `, out of ${named(of.label)}`}${count.direction === undefined ? "" : `, only ${count.direction === "rises" ? "rising" : "falling"}`}.`,
      count.about?.length
        ? `About ${count.about.map((r) => refName(story, r)).join(", ")}.`
        : undefined,
      count.notes.trim() === "" ? undefined : sentence(count.notes),
    ]);
    const series = countSeries(story, count);
    const texts = seriesTexts(count, series);
    return [
      head,
      ...series.map((step, i) => {
        const when = countTime(story, step.at);
        return `  - ${eventLabel(story, step.at)}${when === undefined ? "" : ` (${when})`}: ${sentence(joined([texts[i], step.note.trim() === "" ? undefined : `(${step.note.trim()})`]))}`;
      }),
    ];
  });
}

function eventLines(story: StoryView): string[] {
  const { constraints } = story.timeline;
  const ordered = eventsInStoryOrder(story);
  const worldPosition = (id: string) => worldPositionOf(story, id);
  const placed = positionsOnly(story.timeline);
  const { parents } = resolveEventHierarchy(story.timeline.events);
  return ordered.flatMap((event) => {
    const stated = constraints
      .filter(
        (c) => c.a === event.id && c.b !== event.id && !satisfiedBy(placed, c),
      )
      .map((c) => constraintText(story, c));
    const parent = parents.get(event.id);
    if (parent !== undefined)
      stated.unshift(`part of ${eventLabel(story, parent)}`);
    if (event.canon) stated.push("fixed in canon");
    if (event.tags?.length) stated.push(`tagged ${event.tags.join(", ")}`);
    const when = stated.length === 0 ? "" : ` [${stated.join("; ")}]`;
    const summary =
      event.summary.trim() === "" ? "" : `: ${sentence(event.summary)}`;
    return [
      `- **${named(event.label)}**${positionText(story, worldPosition(event.id))}${when}${summary}${becauseText(story, event.id, summary !== "")}${participantText(story, event.id)}${event.location === undefined ? "" : ` At ${refName(story, event.location)}.`}`,
      ...story.versions
        .filter((v) => v.event === event.id)
        .map(
          (v) =>
            `  - ${v.by.length === 0 ? "One account" : `As ${tellers(story, v.by)} tell${v.by.length === 1 ? "s" : ""} it`}: ${sentence(named(v.text))}`,
        ),
    ];
  });
}

/** `Lew`, `Lew and Ada`, `Lew, Ada and Tom`. */
function tellers(story: StoryView, ids: readonly string[]): string {
  const names = ids.map((id) => named(actorName(story, id)));
  return names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** `Mara knows: The lamp was out, from The wreck until The trial.` */
function knowledgeLines(story: StoryView): string[] {
  return [...story.knowledge]
    .sort((a, b) =>
      named(actorName(story, a.actor)).localeCompare(
        named(actorName(story, b.actor)),
      ),
    )
    .map((k) => {
      const when = joined([
        k.since === undefined
          ? undefined
          : `from ${eventLabel(story, k.since)}`,
        k.until === undefined
          ? undefined
          : `until ${eventLabel(story, k.until)}`,
      ]);
      return `- ${sentence(`${refName(story, { kind: "knowledge", id: k.id })}${when === "" ? "" : `, ${when}`}`)}`;
    });
}

/** "Because of" takes two of a link's eight words. */
const CAUSE_WORDS = MAX_SHORT_WORDS - 2;

/**
 * ` Because of The wreck; The storm.` after a summary, `, because of …`
 * without one, or nothing for an event with no cause.
 */
function becauseText(
  story: StoryView,
  id: string,
  afterSummary: boolean,
): string {
  const causes = story.causes
    .filter(({ effect, cause }) => effect === id && cause !== id)
    .map(({ cause }) => cause)
    .filter((cause) => story.timeline.events.some((e) => e.id === cause));
  if (causes.length === 0) return "";
  const names = causes.map((cause) =>
    firstWords(eventLabel(story, cause), CAUSE_WORDS),
  );
  const because = `ecause of ${names.join("; ")}`;
  return afterSummary
    ? ` ${sentence(`B${because}`)}`
    : `, ${sentence(`b${because}`)}`;
}

/**
 * The order the timeline's positions, and what is part of what, give without
 * its constraints: a line says those already.
 */
function positionsOnly(timeline: Timeline): Chronology {
  return compileChronology(
    { ...timeline, constraints: [], placements: [] },
    [],
  );
}

/** A duration without a tolerance is as precise as its unit: half a unit. */
const DEFAULT_TOLERANCE = 0.5;

/**
 * Whether that alone already gives what the constraint says, so printing
 * it would say the same thing twice. One they don't settle, or that they
 * contradict, isn't satisfied.
 *
 * A gap is settled when the positions put it within the stated amount, give
 * or take its tolerance. Two events placed no more precisely than a unit
 * (points, or whole years) are that far apart when their starts are: 1203
 * and 1213 are ten years apart. For longer spans the gap runs from the end of
 * the earlier to the start of the later, so every gap their positions allow
 * must fit: 1200 to 1210 and 1220 to 1230 could be 10 to 30 years apart.
 */
function satisfiedBy(placed: Chronology, c: Constraint): boolean {
  const point = (event: string, end: "start" | "end") =>
    placed.point(event, end);
  const aStart = point(c.a, "start");
  const aEnd = point(c.a, "end");
  const bStart = point(c.b, "start");
  const bEnd = point(c.b, "end");
  if (
    aStart === undefined ||
    aEnd === undefined ||
    bStart === undefined ||
    bEnd === undefined
  ) {
    return false;
  }
  const notAfter = (order: PointOrder) =>
    order === "before" || order === "same_or_before" || order === "same";
  switch (c.relation) {
    case "during":
      return (
        notAfter(placed.comparePoints(bStart, aStart)) &&
        notAfter(placed.comparePoints(aEnd, bEnd))
      );
    case "simultaneous":
      return (
        placed.comparePoints(aStart, bStart) === "same" &&
        placed.comparePoints(aEnd, bEnd) === "same"
      );
    case "before":
    case "after": {
      if (compareEvents(placed, c.a, c.b) !== c.relation) return false;
      const { duration } = c;
      if (duration === null) return true;
      const [earlier, later] =
        c.relation === "before" ? [c.a, c.b] : [c.b, c.a];
      const from = placed.interval(earlier, duration.frame);
      const to = placed.interval(later, duration.frame);
      if (from === undefined || to === undefined) return false;
      const tolerance = duration.tolerance ?? DEFAULT_TOLERANCE;
      const fits = (gap: number) =>
        Math.abs(gap - duration.amount) <= tolerance + 1e-9;
      const withinAUnit = (span: { start: number; end: number }) =>
        span.end - span.start <= 1;
      return withinAUnit(from) && withinAUnit(to)
        ? fits(to.start - from.start)
        : fits(to.start - from.end) && fits(to.end - from.start);
    }
  }
}

const SCENE_LINK_HEADS = {
  reveals: "Reveals",
  implies: "Implies",
  withholds: "Withholds",
  plants: "Plants",
  paysOff: "Pays off",
} as const;

/** A beat on one line: its name, then all it says of itself. */
function beatText(story: StoryView, beat: Beat): string {
  const refs = (head: string, names: readonly string[] | undefined) =>
    names?.length ? sentence(`${head}: ${names.join("; ")}`) : undefined;
  const words = (head: string, text: string | undefined) =>
    text?.trim() ? sentence(`${head}${text}`) : undefined;
  const more = joined([
    beat.flashback ? "A flashback." : undefined,
    words("", beat.summary),
    words("For: ", beat.purpose),
    words("The reader learns: ", beat.learns),
    words("Held back: ", beat.holdsBack),
    refs(
      "Shows",
      beat.depicts?.map((id) => eventLabel(story, id)),
    ),
    refs(
      "Pressure on",
      beat.pressures?.map((id) => driveName(story, id)),
    ),
    ...SCENE_LINK_KINDS.map((how) =>
      refs(
        SCENE_LINK_HEADS[how],
        beat[how]?.map((ref) => refName(story, ref)),
      ),
    ),
    refs(
      "Relies on",
      beat.reliesOn?.map((ref) => refName(story, ref)),
    ),
  ]);
  return `**${named(beat.name)}**. ${more}`;
}

function sceneLines(story: StoryView): string[] {
  return story.scenes.flatMap((scene, i) => {
    const details = [
      scene.viewpoint === undefined
        ? undefined
        : `Through the eyes of ${named(actorName(story, scene.viewpoint))}.`,
      scene.actors.length === 0
        ? undefined
        : `With ${scene.actors.map((a) => named(actorName(story, a))).join(", ")}.`,
      scene.depicts.length === 0
        ? undefined
        : `Shows: ${scene.depicts.map((e) => eventLabel(story, e)).join("; ")}.`,
      scene.pressures.length === 0
        ? undefined
        : `Pressure on ${scene.pressures.map((d) => driveName(story, d)).join("; ")}.`,
      ...SCENE_LINK_KINDS.map((how) =>
        scene[how].length === 0
          ? undefined
          : sentence(
              `${SCENE_LINK_HEADS[how]}: ${scene[how].map((ref) => refName(story, ref)).join("; ")}`,
            ),
      ),
      scene.reliesOn === undefined || scene.reliesOn.length === 0
        ? undefined
        : sentence(
            `Relies on: ${scene.reliesOn.map((ref) => refName(story, ref)).join("; ")}`,
          ),
    ];
    const summary =
      scene.summary.trim() === "" ? "" : ` ${sentence(scene.summary)}`;
    const more = joined(details);
    return [
      `${i + 1}. **${named(scene.title)}**.${summary}`,
      ...(more === "" ? [] : [`   ${more}`]),
      ...beatsOfScene(story, scene.id).map((beat) =>
        `   - ${beatText(story, beat)}`.trimEnd(),
      ),
    ];
  });
}

/**
 * Reader questions in the order scenes raise them (those no scene raises
 * last), the ones still open first and then those a scene answers.
 */
function readerLines(story: StoryView): string[] {
  const sceneIndex = (id: string | undefined) => {
    const i = story.scenes.findIndex((scene) => scene.id === id);
    return i === -1 ? Number.POSITIVE_INFINITY : i;
  };
  const ordered = [...story.readerQuestions].sort(
    (a, b) => sceneIndex(a.opensAt) - sceneIndex(b.opensAt),
  );
  const line = (q: ReaderQuestion) => {
    const where = [
      q.opensAt === undefined
        ? undefined
        : `raised in "${sceneTitle(story, q.opensAt)}"`,
      q.answeredAt === undefined
        ? undefined
        : `answered in "${sceneTitle(story, q.answeredAt)}"`,
    ].filter((part) => part !== undefined);
    return `- ${q.question}${where.length === 0 ? "" : ` (${where.join("; ")})`}`;
  };
  const open = ordered.filter((q) => q.answeredAt === undefined);
  const answered = ordered.filter((q) => q.answeredAt !== undefined);
  return [
    ...(open.length === 0 ? [] : ["Still open:", ...open.map(line)]),
    ...(open.length > 0 && answered.length > 0 ? [""] : []),
    ...(answered.length === 0 ? [] : ["Answered:", ...answered.map(line)]),
  ];
}

/** A question's ruled-out candidates, each with why, a line apiece. */
function ruledOutLines(q: OpenQuestion): string[] {
  return q.candidates.flatMap((c) =>
    c.rejected === undefined || c.id === q.answer
      ? []
      : [
          `  - ${joined([
            sentence(`Ruled out: ${named(c.answer)}`),
            c.rejected.trim() === "" ? undefined : sentence(c.rejected),
          ])}`,
        ],
  );
}

/**
 * Undecided questions, each with its candidates still in the running and
 * those ruled out, a line apiece; what a candidate touches stays in the file.
 */
function openQuestionLines(story: StoryView): string[] {
  return story.openQuestions
    .filter((q) => questionState(story, q).state === "undecided")
    .flatMap((q) => {
      const marker = q.conflict ? " (a contradiction to resolve)" : "";
      return [
        `- ${q.question}${marker}${concerns(story, q.about)}`,
        ...q.candidates
          .filter((c) => c.rejected === undefined)
          .map((c) => `  - ${sentence(named(c.answer))}`),
        ...ruledOutLines(q),
      ];
    });
}

/**
 * Answered questions in `state` with the chosen answer, where a revealed one
 * is revealed, and the candidates ruled out. What the question concerns
 * stays in the file.
 */
function answeredLines(
  story: StoryView,
  state: "decided" | "revealed",
): string[] {
  return story.openQuestions.flatMap((q) => {
    const found = questionState(story, q);
    const chosen = q.candidates.find((c) => c.id === q.answer);
    if (chosen === undefined || found.state !== state) return [];
    const where =
      found.state === "revealed"
        ? ` Revealed in "${sceneTitle(story, found.scene)}".`
        : "";
    return [
      `- ${q.question} ${sentence(named(chosen.answer))}${where}`,
      ...ruledOutLines(q),
    ];
  });
}

/** Questions the story leaves open for the reader, with why, and any answer. */
function leftOpenLines(story: StoryView): string[] {
  return story.openQuestions.flatMap((q) => {
    const state = questionState(story, q);
    if (state.state !== "left_open") return [];
    const chosen = q.candidates.find((c) => c.id === q.answer);
    return [
      `- ${joined([
        q.question,
        chosen === undefined
          ? undefined
          : sentence(`The author's answer: ${named(chosen.answer)}`),
        state.reason.trim() === "" ? undefined : sentence(state.reason),
      ])}`,
      ...ruledOutLines(q),
    ];
  });
}

function concerns(story: StoryView, about: readonly Ref[]): string {
  return about.length === 0
    ? ""
    : ` Concerns ${about.map((ref) => refName(story, ref)).join("; ")}.`;
}

/**
 * Timeline, cause and knowledge problems in words; open conflicts are
 * already marked above.
 */
function contradictionLines(story: StoryView): string[] {
  return storyContradictions(story).flatMap((c) => {
    if (c.source === "openQuestion") return [];
    if (c.source === "count" || c.source === "beat" || c.source === "reliesOn")
      return [`- ${c.message}`];
    if (c.source === "knowledge") {
      const k = story.knowledge.find((x) => x.id === c.ref.id);
      return k?.since === undefined || k.until === undefined
        ? []
        : [
            `- ${refName(story, c.ref)} ends with ${eventLabel(story, k.until)}, which happens before ${eventLabel(story, k.since)}, when it starts.`,
          ];
    }
    if (c.source === "membership") {
      const m = story.memberships.find((x) => x.id === c.id);
      return m?.since === undefined || m.until === undefined
        ? []
        : [
            `- ${named(actorName(story, m.member))}'s membership of ${named(actorName(story, m.group))} ends with ${eventLabel(story, m.until)}, which happens before ${eventLabel(story, m.since)}, when it starts.`,
          ];
    }
    if (c.source === "cause") {
      return c.kind === "effect_first"
        ? [
            `- ${eventLabel(story, c.effect)} happens before ${eventLabel(story, c.cause)}, though it happens because of it.`,
          ]
        : [
            `- These events cause each other in a circle: ${c.events.map((e) => eventLabel(story, e)).join("; ")}.`,
          ];
    }
    const { problem } = c;
    switch (problem.kind) {
      case "contradiction":
        return [
          `- These events can't all happen in the order given: ${problem.events.map((e) => eventLabel(story, e)).join("; ")}.`,
        ];
      case "inconsistent_duration":
        return [
          `- The time stated between ${problem.events.map((e) => eventLabel(story, e)).join(" and ")} doesn't match when they happen.`,
        ];
      case "event_cycle":
        return [
          `- ${eventCycleMessage(problem.events.map((e) => eventLabel(story, e)))}.`,
        ];
      case "inconsistent_frame":
        return [
          `- The clocks disagree about ${problem.events.map((e) => eventLabel(story, e)).join("; ")}.`,
        ];
      default:
        return [`- ${problem.message}`];
    }
  });
}
