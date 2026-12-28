/**
 * What one character has to go on at one moment, for a model that plays them
 * (`../agent/simulate.ts`). A leak here makes the character's move worthless,
 * so everything is left out unless a typed record says that they have it:
 *
 * - Of themselves: name, summary, what they want, their own state, what they
 *   carry and the groups they belong to, as far as each is sure to hold.
 * - Of anything else: what a `Knowledge` record of theirs is of, and the
 *   events they took part in or were shown that were over by then.
 *
 * Whether they know an event is decided in the order the rest of the app
 * decides it (`standing` in `./learning.ts`): their own records of the event,
 * then a version they hold, which stands in for the event's summary and label,
 * then what the story shows them doing. Only when something holds is stricter
 * here: what isn't sure is left out, where the rest of the app puts events in
 * one line. That someone has no record of a fact reads as not knowing it. That is what a simulation starts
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
import { sceneLearning, standing } from "./learning";
import { openingEvents, storyWithBeatLinks } from "./scene-links";
import {
  type Actor,
  type ActorKind,
  type DriveTurnHow,
  type Ref,
  refExists,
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
  const { happened, facts, known } = learned(
    story,
    moment,
    world,
    actor.id,
    isMe,
  );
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
  actorId: string,
  isMe: (id: string) => boolean,
): Pick<ActorContext, "happened" | "facts" | "known"> {
  const order = (event: EventId) =>
    now.includes(event) ? "after" : compareEvents(chronology, event, eventId);
  const isOver = (event: EventId) => order(event) === "before";
  const own = world.knowledge.filter(({ record }) => isMe(record.actor));
  const held = own.flatMap(({ record, state }) =>
    state.status === "holds" ? [record] : [],
  );
  const holding = (ref: Ref) => held.filter(({ what }) => sameRef(what, ref));
  /**
   * Whether these records of an event or an account of it give it to them. A
   * record that says since when is taken at its word, so someone can know what
   * is still to come. Without that it says nothing of a time before the event.
   */
  const heard = (event: EventId, records: typeof held) =>
    records.some(({ since }) => isOver(event) || since !== undefined);

  /** Whether they, or a group they surely belonged to then, are `id`. */
  const isThem = (id: string, events: readonly EventId[] = []) =>
    isMe(id) ||
    story.memberships.some(
      ({ member, group, since, until }) =>
        isMe(member) &&
        group === id &&
        (since === undefined || events.length > 0) &&
        (until === undefined || events.length > 0) &&
        events.every(
          (at) =>
            (since === undefined ||
              since === at ||
              compareEvents(chronology, since, at) === "before") &&
            (until === undefined ||
              until === at ||
              compareEvents(chronology, at, until) === "before"),
        ),
    );
  const learning = sceneLearning(story, story.timeline.events);
  /** Whether they took part in an event or were shown it, and it is over. */
  const wasShown = (id: EventId) =>
    isOver(id) &&
    learning
      .evidence(actorId, { kind: "event", id }, -1, isThem)
      .some((found) => {
        if ("event" in found) return true;
        const shows = openingEvents(story, found.scene);
        return shows.length > 0 && shows.every(isOver);
      });

  /** The accounts of an event that they hold. */
  const accounts = (id: EventId) =>
    story.versions.filter(
      (v) =>
        v.event === id && heard(id, holding({ kind: "version", id: v.id })),
    );
  /** Whether they know what really happened. */
  const knows = (id: EventId): boolean => {
    const ref: Ref = { kind: "event", id };
    const stands = standing(
      own.flatMap(({ record, state }) =>
        sameRef(record.what, ref) ? [state.status === "holds"] : [],
      ),
      // One that may hold is enough to keep the truth from them.
      own.some(
        ({ record: { what }, state }) =>
          what.kind === "version" &&
          state.status !== "absent" &&
          story.versions.some((v) => v.id === what.id && v.event === id),
      ),
      () => wasShown(id),
    );
    return (
      stands === "shown" || (stands === "holds" && heard(id, holding(ref)))
    );
  };
  const truth = (id: EventId): string[] =>
    story.timeline.events
      .filter((event) => event.id === id)
      .map(({ label, summary }) =>
        [label.trim(), summary.trim()].filter(Boolean).join(": "),
      );

  /**
   * All that they are allowed of a record, and nothing where they aren't.
   * Every word of a record that reaches a Player comes through here, whether
   * they hold it or only know that somebody else does.
   */
  const allowed = (ref: Ref, within: readonly string[] = []): string[] => {
    if (ref.kind === "event") return knows(ref.id) ? truth(ref.id) : [];
    if (holding(ref).length === 0) return [];
    switch (ref.kind) {
      case "version":
        return story.versions
          .filter(({ id }) => id === ref.id)
          .filter(({ event }) => accounts(event).some((v) => v.id === ref.id))
          .map(({ text }) => text);
      case "fact":
        return story.facts
          .filter(({ id }) => id === ref.id)
          .map(({ text }) => text);
      case "actor":
      case "object":
      case "entity":
        return nameOf(story, ref);
      case "drive": {
        const found = world.drives.find(({ drive }) => drive.id === ref.id);
        if (found?.state.status !== "holds") return [];
        const { actorId: whose, want } = found.drive;
        const [who = "Someone"] =
          whose === null ? [] : nameOf(story, { kind: "actor", id: whose });
        return [`${who} wants: ${want}`];
      }
      case "count":
        return world.counts.flatMap(({ count, state }) =>
          count.id === ref.id && state.status === "holds"
            ? [`${count.label}: ${state.value}`]
            : [],
        );
      case "openQuestion":
        return story.openQuestions
          .filter(({ id }) => id === ref.id)
          .map(({ question }) => question);
      case "readerQuestion":
        return story.readerQuestions
          .filter(({ id }) => id === ref.id)
          .map(({ question }) => question);
      case "candidate":
        return story.openQuestions
          .filter(({ id }) => id === ref.questionId)
          .flatMap(({ question, candidates }) =>
            candidates
              .filter(({ id }) => id === ref.id)
              .map(({ answer }) => `${question} ${answer}`),
          );
      case "knowledge": {
        const found = world.knowledge.find((k) => k.record.id === ref.id);
        if (found?.state.status !== "holds" || within.includes(ref.id))
          return [];
        const { actor, what } = found.record;
        // What they know themselves is said where it belongs.
        if (isMe(actor) || !refExists(story, what)) return [];
        const [who = "Someone"] = nameOf(story, { kind: "actor", id: actor });
        // That someone knows a thing doesn't tell them the thing.
        const content = allowed(what, [...within, ref.id])
          .join(" ")
          .trim();
        return [
          content === ""
            ? `${who} knows something that you don't`
            : `${who} believes: ${content}`,
        ];
      }
      // These are the author's, and nobody in the story's.
      case "scene":
      case "beat":
      case "rule":
        return [];
    }
  };

  const texts = (found: readonly string[]) => [
    ...new Set(found.map((text) => text.trim()).filter(Boolean)),
  ];
  const events = story.timeline.events.map(({ id }) => {
    const told = accounts(id).map(({ text }) => text.trim());
    return knows(id)
      ? // Beside the truth, an account is what others say.
        { id, has: truth(id), said: told.map((t) => `It is also said: ${t}`) }
      : { id, has: told, said: [] };
  });
  return {
    // In the order the world has its events: a list of versions first would
    // say which of them are only somebody's account.
    happened: texts(
      events.flatMap(({ id, has: words }) => (isOver(id) ? words : [])),
    ),
    facts: texts(
      held.flatMap(({ what }) => (what.kind === "fact" ? allowed(what) : [])),
    ),
    known: texts([
      ...events.flatMap(({ id, has: words, said }) => [
        ...(isOver(id)
          ? []
          : order(id) === "after"
            ? words.map((text) => `Still to come: ${text}`)
            : words),
        ...said,
      ]),
      ...held.flatMap(({ what }) =>
        what.kind === "event" || what.kind === "version" || what.kind === "fact"
          ? []
          : allowed(what),
      ),
    ]),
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
