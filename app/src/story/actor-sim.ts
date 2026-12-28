/**
 * What one character has to go on at one moment, for a model that plays them
 * (`../agent/simulate.ts`). A leak here makes the character's move worthless,
 * so everything is left out unless a typed record says that they have it:
 *
 * - Of themselves: name, summary, what they want, their own state, what they
 *   carry and the groups they belong to, as far as each is sure to hold.
 * - Of anything else: what they took part in that was over by then, and what
 *   a `Knowledge` record of theirs is of.
 *
 * Where they hold a version of an event, or may hold one, that stands in for
 * the event's own summary and label, which are the truth. That someone has no
 * record of a fact reads as not knowing it. That is what a simulation starts
 * from and no rule for the rest of the app, which leaves it open
 * (`worldcrafter-lfyv`).
 *
 * The result holds words and never a ref: `version:the-lie` gives as much away
 * as the record does. For the same reason it never says that they only believe
 * something, which would tell the model that it is false.
 *
 * What the writer types is not looked through: `situation`, `Actor.summary`,
 * and the words of the records themselves.
 */

import { err, ok, type Result } from "neverthrow";
import { type Chronology, compareEvents } from "../time/chronology";
import type { EventId } from "../time/timeline";
import { openingEvents, storyWithBeatLinks } from "./scene-links";
import {
  type Actor,
  type ActorKind,
  type DriveTurnHow,
  type Ref,
  resolveRef,
  type StoryView,
  sameRef,
} from "./story";
import { activeStory } from "./trash";
import {
  keyIn,
  sceneMoment,
  type WorldStateSnapshot,
  worldStateAt,
} from "./world-state";

export type ActorSimError = {
  readonly kind: "unplaced" | "unknown_event" | "unknown_scene" | "no_actor";
  /** Which argument to put right. */
  readonly path: "atEvent" | "scene" | "actors";
  /** Says what to place or to name instead. */
  readonly message: string;
};

export type MomentInput = {
  /** What is about to happen. It wins over the scene's own opening. */
  readonly atEventId?: EventId | undefined;
  readonly sceneId?: string | undefined;
};

/** When it is, in a chronology that has it. */
export type Moment = {
  readonly eventId: EventId;
  readonly chronology: Chronology;
  /** Events that belong to the moment, so they are still to come. */
  readonly now: readonly EventId[];
};

const has = (items: readonly { id: string }[], id: string) =>
  items.some((item) => item.id === id);

/** The moment asked for. A scene's place in the telling never answers it. */
export function momentOf(
  source: StoryView,
  chronology: Chronology,
  { atEventId, sceneId }: MomentInput,
): Result<Moment, ActorSimError> {
  const story = storyWithBeatLinks(activeStory(source));
  const scene = story.scenes.find(({ id }) => id === sceneId);
  if (sceneId !== undefined && scene === undefined)
    return err({
      kind: "unknown_scene",
      path: "scene",
      message: `scene:${sceneId} does not exist.`,
    });
  if (atEventId !== undefined)
    return has(story.timeline.events, atEventId)
      ? ok({ eventId: atEventId, chronology, now: [atEventId] })
      : err({
          kind: "unknown_event",
          path: "atEvent",
          message: `event:${atEventId} does not exist.`,
        });
  if (scene === undefined)
    return err({
      kind: "unplaced",
      path: "atEvent",
      message:
        "Nothing says when this is. Give the event it happens at, or a scene that shows one.",
    });
  const found = sceneMoment(story, chronology, scene.id);
  const shows = openingEvents(story, scene);
  return found === undefined
    ? err({
        kind: "unplaced",
        path: "scene",
        message:
          shows.length === 0
            ? `scene:${scene.id} shows no event, so nothing says when it opens. Add the event it shows to its depicts, or give atEvent.`
            : `scene:${scene.id} shows ${shows.map((id) => `event:${id}`).join(", ")}, and nothing says which of them comes first. Date or order them, or give atEvent.`,
      })
    : ok({ ...found, now: shows });
}

/** Everything a Player is given. A new field has to be classified in the test. */
export type ActorContext = {
  readonly name: string;
  readonly kind: ActorKind;
  readonly summary: string;
  readonly wants: readonly {
    readonly want: string;
    readonly stakes: string;
    readonly method: string;
  }[];
  /** Wants that ended before this. How is told, and not the author's note. */
  readonly pastWants: readonly {
    readonly want: string;
    readonly how: DriveTurnHow;
  }[];
  readonly state: readonly {
    readonly attribute: string;
    readonly value: string;
  }[];
  readonly carries: readonly string[];
  readonly groups: readonly string[];
  /** What happened, as they have it. */
  readonly happened: readonly string[];
  readonly facts: readonly string[];
  /** Whatever else their knowledge records are of. */
  readonly known: readonly string[];
  /** The writer's words, for them to see. */
  readonly situation: string;
};

export type ActorContextInput = MomentInput & {
  readonly actorId: string;
  readonly situation?: string | undefined;
};

export function buildActorContext(
  source: StoryView,
  chronology: Chronology,
  input: ActorContextInput,
): Result<ActorContext, ActorSimError> {
  return momentOf(source, chronology, input).andThen((moment) =>
    actorContextAt(source, moment, input.actorId, input.situation),
  );
}

/** `buildActorContext` where the moment is known, as it is for several actors. */
export function actorContextAt(
  source: StoryView,
  moment: Moment,
  actorId: string,
  situation = "",
): Result<ActorContext, ActorSimError> {
  const story = activeStory(source);
  const target = resolveRef(story, { kind: "actor", id: actorId });
  const actor = story.actors.find(({ id }) => id === target.id);
  if (actor === undefined)
    return err({
      kind: "no_actor",
      path: "actors",
      message: `actor:${actorId} does not exist.`,
    });
  return ok(contextOf(story, moment, actor, situation));
}

function contextOf(
  story: StoryView,
  moment: Moment,
  actor: Actor,
  situation: string,
): ActorContext {
  const world = worldStateAt(story, moment.chronology, moment.eventId);
  const keyOf = keyIn(story);
  const me = keyOf({ kind: "actor", id: actor.id });
  const isMe = (id: string) => keyOf({ kind: "actor", id }) === me;
  const isOver = (event: EventId) =>
    !moment.now.includes(event) &&
    compareEvents(moment.chronology, event, moment.eventId) === "before";
  const mine = story.drives.filter(
    ({ actorId }) => actorId !== null && isMe(actorId),
  );
  const wanted = new Set(
    world.drives.flatMap(({ drive, state }) =>
      state.status === "holds" ? [drive.id] : [],
    ),
  );
  const { happened, facts, known } = learned(story, moment, world, isMe);
  return {
    name: actor.name,
    kind: actor.kind,
    summary: actor.summary ?? "",
    wants: mine
      .filter(({ id }) => wanted.has(id))
      .map(({ want, stakes, method }) => ({ want, stakes, method })),
    pastWants: mine.flatMap(({ want, turns }) =>
      turns
        .filter(({ at }) => at !== undefined && isOver(at))
        .map(({ how }) => ({ want, how })),
    ),
    ...belongings(story, world, me),
    groups: world.memberships.flatMap(({ membership, state }) =>
      state.status === "holds" && isMe(membership.member)
        ? nameOf(story, { kind: "actor", id: membership.group })
        : [],
    ),
    happened,
    facts,
    known,
    situation,
  };
}

/** What a thing is called; nothing for one that is gone or has no name. */
function nameOf(story: StoryView, ref: Ref): string[] {
  const { kind, id } = resolveRef(story, ref);
  const found = (
    kind === "actor"
      ? story.actors
      : kind === "object"
        ? story.objects
        : kind === "entity"
          ? story.entities
          : []
  ).find((each) => each.id === id);
  return found?.name.trim() ? [found.name.trim()] : [];
}

/** Their own state, and what is in their hands. No one else's state. */
function belongings(
  story: StoryView,
  { entityStates }: WorldStateSnapshot,
  me: string,
): Pick<ActorContext, "state" | "carries"> {
  const keyOf = keyIn(story);
  const state: { attribute: string; value: string }[] = [];
  const carries: string[] = [];
  for (const attributes of entityStates.values())
    for (const [attribute, at] of attributes) {
      if (at.status !== "holds") continue;
      const { subject, value } = at.value;
      if (keyOf(subject) === me)
        for (const text of typeof value === "string"
          ? [value]
          : nameOf(story, value))
          state.push({ attribute, value: text });
      else if (
        attribute === "heldBy" &&
        typeof value !== "string" &&
        keyOf(value) === me
      )
        carries.push(...nameOf(story, subject));
    }
  return { state, carries };
}

/** What their knowledge records and the events they took part in give them. */
function learned(
  story: StoryView,
  { chronology, eventId, now }: Moment,
  world: WorldStateSnapshot,
  isMe: (id: string) => boolean,
): Pick<ActorContext, "happened" | "facts" | "known"> {
  const order = (event: EventId) =>
    now.includes(event) ? "now" : compareEvents(chronology, event, eventId);
  const own = world.knowledge.filter(({ record }) => isMe(record.actor));
  const held = own.flatMap(({ record, state }) =>
    state.status === "holds" ? [record] : [],
  );
  /** One that may hold is enough to keep the truth from them. */
  const versioned = new Set(
    own.flatMap(({ record: { what }, state }) =>
      what.kind === "version" && state.status !== "absent"
        ? story.versions.filter(({ id }) => id === what.id).map((v) => v.event)
        : [],
    ),
  );
  /**
   * Whether they can have heard of an event. One still to come has no account
   * yet, whatever a record without a date says. Where its place isn't known, a
   * record that says when they learned of it is taken at its word.
   */
  const heardOf = (event: EventId, since: EventId | undefined) => {
    const at = order(event);
    return (
      at === "before" ||
      (since !== undefined && (at === undefined || at === "unordered"))
    );
  };
  const truth = (id: EventId): string[] => {
    const event = story.timeline.events.find((e) => e.id === id);
    if (event === undefined || versioned.has(id)) return [];
    const [label, summary] = [event.label.trim(), event.summary.trim()];
    return [[label, summary].filter(Boolean).join(": ")].filter(Boolean);
  };
  const tookPart = new Set(
    story.participants.flatMap(({ event, who }) =>
      who.kind === "actor" && isMe(who.id) && order(event) === "before"
        ? [event]
        : [],
    ),
  );
  const knowsOf = (ref: Ref) => held.some(({ what }) => sameRef(what, ref));

  /** An account, unless the event it is of hasn't happened. */
  const version = (id: string, since: EventId | undefined): string[] =>
    story.versions
      .filter((v) => v.id === id && heardOf(v.event, since))
      .map(({ text }) => text.trim());

  /** What a record they hold gives them, if it isn't an event or a fact. */
  const other = (what: Ref, seen: readonly string[] = []): string[] => {
    switch (what.kind) {
      case "actor":
      case "object":
      case "entity":
        return nameOf(story, what);
      case "drive": {
        const found = world.drives.find(({ drive }) => drive.id === what.id);
        if (found?.state.status !== "holds") return [];
        const { actorId, want } = found.drive;
        const [who = "Someone"] =
          actorId === null ? [] : nameOf(story, { kind: "actor", id: actorId });
        return [`${who} wants: ${want}`];
      }
      case "count":
        return world.counts.flatMap(({ count, state }) =>
          count.id === what.id && state.status === "holds"
            ? [`${count.label}: ${state.value}`]
            : [],
        );
      case "openQuestion":
        return story.openQuestions
          .filter(({ id }) => id === what.id)
          .map(({ question }) => question);
      case "readerQuestion":
        return story.readerQuestions
          .filter(({ id }) => id === what.id)
          .map(({ question }) => question);
      case "candidate":
        return story.openQuestions
          .filter(({ id }) => id === what.questionId)
          .flatMap(({ question, candidates }) =>
            candidates
              .filter(({ id }) => id === what.id)
              .map(({ answer }) => `${question} ${answer}`),
          );
      case "knowledge": {
        const found = world.knowledge.find((k) => k.record.id === what.id);
        if (found?.state.status !== "holds" || seen.includes(what.id))
          return [];
        const { actor, what: of, since } = found.record;
        const [who = "Someone"] = nameOf(story, { kind: "actor", id: actor });
        // That someone knows a thing doesn't tell them the thing.
        const content =
          of.kind === "event"
            ? tookPart.has(of.id) || knowsOf(of)
              ? truth(of.id)
              : []
            : of.kind === "fact"
              ? knowsOf(of)
                ? factText(of.id)
                : []
              : of.kind === "version"
                ? version(of.id, since)
                : other(of, [...seen, what.id]);
        return [
          content.length === 0
            ? `${who} knows something that you don't`
            : `${who} believes: ${content.join(" ")}`,
        ];
      }
      // Scenes, beats and rules are the author's, and nobody in the story's.
      default:
        return [];
    }
  };
  const factText = (id: string) =>
    story.facts.filter((f) => f.id === id).map(({ text }) => text);

  const learnedOf = held.flatMap(({ what, since }) =>
    what.kind === "event" && heardOf(what.id, since) ? [what.id] : [],
  );
  const texts = (found: readonly string[]) => [
    ...new Set(found.map((text) => text.trim()).filter(Boolean)),
  ];
  return {
    // In the order the world has its events: a list of versions first would
    // say which of them are only somebody's account.
    happened: texts(
      story.timeline.events.flatMap(({ id }) => [
        ...held.flatMap(({ what, since }) =>
          what.kind === "version" &&
          story.versions.some((v) => v.id === what.id && v.event === id)
            ? version(what.id, since)
            : [],
        ),
        ...(tookPart.has(id) || learnedOf.includes(id) ? truth(id) : []),
      ]),
    ),
    facts: texts(
      held.flatMap(({ what }) =>
        what.kind === "fact" ? factText(what.id) : [],
      ),
    ),
    known: texts(held.flatMap(({ what }) => other(what))),
  };
}

const TURNED: Record<DriveTurnHow, string> = {
  satisfied: "you got it",
  renounced: "you gave it up",
  replaced: "something else matters more now",
  flipped: "you turned against it",
};

/** The context as the Player reads it. Every field of it is here. */
export function actorContextLines({
  name,
  kind,
  summary,
  wants,
  pastWants,
  state,
  carries,
  groups,
  happened,
  facts,
  known,
  situation,
}: ActorContext): string[] {
  const part = (head: string, lines: readonly string[]) =>
    lines.length === 0 ? [] : ["", head, ...lines.map((line) => `- ${line}`)];
  const said = (text: string) => (text.trim() ? [text.trim()] : []);
  return [
    `You are ${name.trim() || "someone without a name"}${kind === "organization" ? ", a group that acts as one" : ""}.`,
    ...said(summary),
    ...part(
      "What you want:",
      wants.map(({ want, stakes, method }) =>
        [
          want.trim(),
          ...said(stakes).map((text) => `At stake: ${text}`),
          ...said(method).map((text) => `How you go about it: ${text}`),
        ].join(" / "),
      ),
    ),
    ...part(
      "What you used to want:",
      pastWants.map(({ want, how }) => `${want.trim()} (${TURNED[how]})`),
    ),
    ...part(
      "How you are:",
      state.map(({ attribute, value }) => `${attribute}: ${value}`),
    ),
    ...part("What you carry:", carries),
    ...part("You belong to:", groups),
    ...part("What has happened, as you know it:", happened),
    ...part("What you know to be so:", facts),
    ...part("What else you know of:", known),
    ...(situation.trim()
      ? ["", "Where you are now, and what is going on:", situation.trim()]
      : []),
  ];
}
