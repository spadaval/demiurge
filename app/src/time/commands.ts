/**
 * Typed edits to a timeline. Each is checked against the timeline and the
 * current outline, and rejected if it would add a problem: a contradiction in
 * the order, a frame whose correspondences disagree, or a duration the
 * positions rule out. Problems already in
 * the timeline don't block edits, so they can be repaired one at a time.
 * `applyTimelineCommandKeepingProblems` keeps such an edit instead, and
 * returns the problems it added.
 *
 * Values written by the AI (inferred) never replace values the writer
 * asserted. Omitted, the authority is asserted.
 */

import { err, ok, type Result } from "neverthrow";
import type { SceneRef } from "../outline/outline";
import type { Authority } from "../world/facts";
import {
  type Chronology,
  compileChronology,
  type Origin,
  type TimelineProblem,
} from "./chronology";
import { clashesOf, compareClashes, unpaired } from "./clashes";
import { durationProblems, frameProblems } from "./frames";
import { eventWithin, inParent } from "./hierarchy";
import {
  type Constraint,
  type Duration,
  type EventId,
  type FactRef,
  type FrameId,
  findFrame,
  sceneOfEvent,
  type Timeline,
  type TimeRelation,
  WORLD_FRAME,
} from "./timeline";

type WithAuthority = { authority?: Authority };

export type TimelineCommand =
  | { type: "addEvent"; id: EventId; label: string }
  /**
   * Makes `event` part of a larger one, or (with `null`) of nothing. Neither
   * may be a scene's event, and an event can't go inside itself or anything
   * that is already inside it.
   */
  | { type: "setEventParent"; event: EventId; parentEventId: EventId | null }
  /** Sets or (with `null`) clears the event's position in one frame. */
  | ({
      type: "setPosition";
      event: EventId;
      frame: FrameId;
      position: { start: number; end: number; precision?: string } | null;
    } & WithAuthority)
  /** `a relation b`, such as `a before b`, optionally with the gap. */
  | ({
      type: "constrain";
      id: string;
      a: EventId;
      relation: TimeRelation;
      b: EventId;
      duration?: Duration;
    } & WithAuthority)
  | { type: "removeConstraint"; id: string }
  /**
   * Places a scene explicitly, replacing any earlier placement, or (with
   * `"default"`) returns it to following the main line. With `continues`,
   * the main line continues from this scene (see `ScenePlacement`).
   */
  | ({
      type: "placeScene";
      scene: string;
      placement:
        | "default"
        | { relation: TimeRelation; event: EventId; duration?: Duration }[];
      continues?: boolean;
    } & WithAuthority)
  /** Reference defaults to the world frame, rate to 1. */
  | {
      type: "addFrame";
      id: FrameId;
      label: string;
      unit: string;
      reference?: FrameId;
      rate?: number | null;
    }
  /** Between `from` and `to`, `frame` runs at `rate`; 0 is a pause. */
  | ({
      type: "addCorrespondence";
      id: string;
      frame: FrameId;
      from: EventId;
      to: EventId;
      rate: number;
    } & WithAuthority)
  /** The entity follows `frame`; `null` returns it to the world frame. */
  | { type: "followFrame"; entity: string; frame: FrameId | null }
  /** `scene` shows the fact's value from `since` (`null`: its base value). */
  | ({
      type: "recordReveal";
      id: string;
      scene: string;
      entry: string;
      fact: FactRef;
      since: EventId | null;
    } & WithAuthority)
  | { type: "removeReveal"; id: string };

export type TimelineCommandType = TimelineCommand["type"];

/** The command breaks a rule; `message` says which. */
export type InvalidTimelineCommand = {
  kind: "invalid_command";
  command: TimelineCommandType;
  message: string;
};

export type TimelineError =
  | InvalidTimelineCommand
  /** The command would add this problem. */
  | TimelineProblem;

/** Order problems, frame problems and duration problems together. */
export function timelineProblems(chronology: Chronology): TimelineProblem[] {
  return [
    ...chronology.problems,
    ...frameProblems(chronology),
    ...durationProblems(chronology),
  ];
}

/**
 * Applies one edit. `scenes` is the outline's reading order: scene events
 * exist only for scenes in it.
 */
export function applyTimelineCommand(
  timeline: Timeline,
  command: TimelineCommand,
  scenes: readonly SceneRef[],
): Result<Timeline, TimelineError> {
  return edit(timeline, command, scenes).andThen((next) => {
    const [added] = addedProblems(timeline, next, scenes);
    return added === undefined ? ok(next) : err(added);
  });
}

/**
 * Like `applyTimelineCommand`, but keeps an edit that adds problems and
 * returns them with the new timeline, so a contradiction can be recorded and
 * worked on. It refuses only a malformed command.
 */
export function applyTimelineCommandKeepingProblems(
  timeline: Timeline,
  command: TimelineCommand,
  scenes: readonly SceneRef[],
): Result<
  { timeline: Timeline; problems: TimelineProblem[] },
  InvalidTimelineCommand
> {
  return edit(timeline, command, scenes).map((next) => ({
    timeline: next,
    problems: addedProblems(timeline, next, scenes),
  }));
}

/** The problems `next` has that `timeline` doesn't. */
function addedProblems(
  timeline: Timeline,
  next: Timeline,
  scenes: readonly SceneRef[],
): TimelineProblem[] {
  return timelineProblemChanges(
    compileChronology(timeline, scenes),
    compileChronology(next, scenes),
  ).added;
}

/**
 * The problems that come and go from one version of a timeline to another.
 *
 * A contradiction is told by the claims that can't all hold (`./clashes.ts`).
 * One listed in `after` is added if any clash in it is new, so growing counts
 * as adding. One listed in `before` is gone only if every clash in it is, so
 * shrinking doesn't count. The other kinds are told by what they are about,
 * never by numbers in the message that another edit can change.
 */
export function timelineProblemChanges(
  before: Chronology,
  after: Chronology,
): { added: TimelineProblem[]; gone: TimelineProblem[] } {
  const [old, next] = [timelineProblems(before), timelineProblems(after)];
  const [a, b] = unpaired(old.filter(isPlain), next.filter(isPlain), exactly);
  const [gone, added] = unpaired(a, b, loosely);
  if (old.every(isPlain) && next.every(isPlain)) return { added, gone };

  const [was, now] = [claimsOf(before), claimsOf(after)];
  const comparison = compareClashes(
    was.clashes,
    now.clashes,
    (claim) =>
      was.settled === now.settled &&
      was.said.has(claim) &&
      was.said.get(claim) === now.said.get(claim),
  );
  /** Those of a list whose claims pass, in the order they are listed in. */
  const changed = (
    list: readonly TimelineProblem[],
    { clashes, said }: typeof was,
    kept: readonly TimelineProblem[],
    passes: (claims: ReadonlySet<string>) => boolean,
  ) => {
    // One set of claims for each contradiction, in the same order: both go
    // through the points of the same graph.
    const each = clashes(new Set(said.keys()));
    const found = new Set<TimelineProblem>(
      list
        .filter((p) => !isPlain(p))
        .filter((_, i) => passes(each[i] ?? new Set())),
    );
    return list.filter((p) => found.has(p) || kept.includes(p));
  };
  return {
    added: changed(next, now, added, comparison.added),
    gone: changed(old, was, gone, (claims) => !comparison.remains(claims)),
  };
}

type PlainProblem = Exclude<TimelineProblem, { kind: "contradiction" }>;
const isPlain = (problem: TimelineProblem): problem is PlainProblem =>
  problem.kind !== "contradiction";

function exactly(problem: PlainProblem): string {
  switch (problem.kind) {
    case "event_cycle":
      return JSON.stringify([problem.kind, problem.events]);
    case "unknown_event":
      return JSON.stringify([
        problem.kind,
        problem.event,
        problem.referencedBy,
      ]);
    case "unknown_frame":
      return JSON.stringify([
        problem.kind,
        problem.frame,
        problem.referencedBy,
      ]);
    case "inconsistent_frame":
      return JSON.stringify([problem.kind, problem.message]);
    case "inconsistent_duration":
      return JSON.stringify([problem.kind, problem.referencedBy]);
  }
}

/** The same problem where the message has other numbers in it, or where the
 * duration was written again under another ID. */
function loosely(problem: PlainProblem): string {
  switch (problem.kind) {
    case "inconsistent_frame":
      return JSON.stringify([problem.kind, problem.frame, problem.events]);
    case "inconsistent_duration":
      return JSON.stringify([problem.kind, problem.events]);
    default:
      return exactly(problem);
  }
}

/** An order by what it says: written again, the same one can have another ID. */
export const orderSaid = ({ a, relation, b }: Constraint): string =>
  JSON.stringify(
    relation === "after"
      ? ["before", b, a]
      : relation === "simultaneous"
        ? [relation, ...[a, b].sort()]
        : [relation, a, b],
  );

/** Every claim a timeline makes about order, what each says, and which clash. */
function claimsOf({ timeline, orderings }: Chronology) {
  const constraints = new Map(timeline.constraints.map((c) => [c.id, c]));
  const claimOf = (origin: Origin): string | null => {
    if (origin.kind === "clock" || origin.kind === "span") return null;
    const constraint =
      origin.kind === "constraint" ? constraints.get(origin.id) : undefined;
    if (constraint === undefined) return JSON.stringify(origin);
    return orderSaid(constraint);
  };
  // Most claims say in their key all that they say.
  const said = new Map<string, string>();
  const list = orderings.flatMap((edges, from) =>
    edges.map(({ to, strict, origin }) => {
      const claim = claimOf(origin);
      if (claim !== null && !said.has(claim)) said.set(claim, "");
      return { from, to, strict, claim };
    }),
  );
  for (const { event, frame, start, end } of timeline.positions)
    said.set(
      JSON.stringify({ kind: "position", event, frame }),
      JSON.stringify([start, end]),
    );
  for (const { scene, constraints: placed } of timeline.placements)
    said.set(
      JSON.stringify({ kind: "placement", scene }),
      JSON.stringify(placed),
    );
  return {
    said,
    clashes: clashesOf(orderings.length, list),
    /** What a derived position and a clock that stops depend on. */
    settled: JSON.stringify(
      timeline.frames.length === 0
        ? []
        : [timeline.frames, timeline.correspondences, timeline.positions],
    ),
  };
}

const ASSERTED: Authority = { level: "asserted" };

function edit(
  timeline: Timeline,
  command: TimelineCommand,
  scenes: readonly SceneRef[],
): Result<Timeline, InvalidTimelineCommand> {
  const invalid = (message: string) =>
    err<Timeline, InvalidTimelineCommand>({
      kind: "invalid_command",
      command: command.type,
      message,
    });
  const isScene = (documentId: string) =>
    scenes.some((scene) => scene.documentId === documentId);
  const eventExists = (event: EventId) => {
    const scene = sceneOfEvent(event);
    return scene === undefined
      ? timeline.events.some(({ id }) => id === event)
      : isScene(scene);
  };
  const missingEvent = (events: EventId[]) => {
    const missing = events.find((event) => !eventExists(event));
    return missing === undefined
      ? undefined
      : `event ${missing} does not exist${sceneOfEvent(missing) === undefined ? "" : " (its scene is not in the outline)"}`;
  };
  const checkDuration = (duration: Duration | undefined) =>
    duration === undefined
      ? undefined
      : !Number.isFinite(duration.amount) || duration.amount < 0
        ? "duration must be a non-negative number"
        : duration.tolerance !== undefined &&
            (!Number.isFinite(duration.tolerance) || duration.tolerance < 0)
          ? "a duration's tolerance must be a non-negative number"
          : findFrame(timeline, duration.frame) === undefined
            ? `frame ${duration.frame} does not exist`
            : undefined;
  /** Whether `existing` is asserted, so an inferred value can't replace it. */
  const pinned = (existing: Authority | undefined, authority: Authority) =>
    existing?.level === "asserted" && authority.level === "inferred";
  const blank = (value: string) => value.trim() === "";

  switch (command.type) {
    case "addEvent": {
      if (blank(command.id)) return invalid("event ID is empty");
      if (sceneOfEvent(command.id) !== undefined) {
        return invalid(
          `event ID ${command.id} is reserved for a scene's event; place the scene instead`,
        );
      }
      if (eventExists(command.id)) {
        return invalid(`event ${command.id} already exists`);
      }
      return ok({
        ...timeline,
        events: [
          ...timeline.events,
          { id: command.id, label: command.label, summary: "" },
        ],
      });
    }

    case "setEventParent": {
      const { event, parentEventId } = command;
      const { events } = timeline;
      const missing = [event, parentEventId].find(
        (id) => id !== null && !events.some((e) => e.id === id),
      );
      if (missing !== undefined)
        return invalid(`event ${missing} does not exist`);
      if (parentEventId !== null && eventWithin(events, parentEventId, event))
        return invalid(
          `event ${event} can't be part of ${parentEventId === event ? "itself" : `event ${parentEventId}, which is part of it`}`,
        );
      return ok({
        ...timeline,
        events: events.map((e) =>
          e.id === event ? inParent(e, parentEventId ?? undefined) : e,
        ),
      });
    }

    case "setPosition": {
      const authority = command.authority ?? ASSERTED;
      const missing = missingEvent([command.event]);
      if (missing !== undefined) return invalid(missing);
      if (findFrame(timeline, command.frame) === undefined) {
        return invalid(`frame ${command.frame} does not exist`);
      }
      const at = (p: { event: EventId; frame: FrameId }) =>
        p.event === command.event && p.frame === command.frame;
      const existing = timeline.positions.find(at);
      if (pinned(existing?.authority, authority)) {
        return invalid(
          `the asserted position of ${command.event} in ${command.frame} cannot be replaced by an inferred one`,
        );
      }
      const others = timeline.positions.filter((p) => !at(p));
      const { position } = command;
      if (position === null) return ok({ ...timeline, positions: others });
      const { start, end } = position;
      if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
        return invalid(
          "a position needs finite start and end, with end >= start",
        );
      }
      return ok({
        ...timeline,
        positions: [
          ...others,
          {
            event: command.event,
            frame: command.frame,
            start,
            end,
            precision: position.precision ?? null,
            authority,
          },
        ],
      });
    }

    case "constrain": {
      if (blank(command.id)) return invalid("constraint ID is empty");
      if (timeline.constraints.some(({ id }) => id === command.id)) {
        return invalid(`constraint ${command.id} already exists`);
      }
      const problem =
        missingEvent([command.a, command.b]) ??
        durationProblem(command.relation, command.duration) ??
        checkDuration(command.duration);
      if (problem !== undefined) return invalid(problem);
      return ok({
        ...timeline,
        constraints: [
          ...timeline.constraints,
          {
            id: command.id,
            a: command.a,
            relation: command.relation,
            b: command.b,
            duration: command.duration ?? null,
            authority: command.authority ?? ASSERTED,
          },
        ],
      });
    }

    case "removeConstraint": {
      const constraints = timeline.constraints.filter(
        ({ id }) => id !== command.id,
      );
      return constraints.length === timeline.constraints.length
        ? invalid(`constraint ${command.id} does not exist`)
        : ok({ ...timeline, constraints });
    }

    case "placeScene": {
      const authority = command.authority ?? ASSERTED;
      if (!isScene(command.scene)) {
        return invalid(
          `document ${command.scene} is not a scene in the outline`,
        );
      }
      const existing = timeline.placements.find(
        (p) => p.scene === command.scene,
      );
      if (pinned(existing?.authority, authority)) {
        return invalid(
          `the asserted placement of scene ${command.scene} cannot be replaced by an inferred one`,
        );
      }
      const others = timeline.placements.filter(
        (p) => p.scene !== command.scene,
      );
      if (command.placement === "default") {
        if (command.continues !== undefined) {
          return invalid(
            "only an explicitly placed scene can continue the main line",
          );
        }
        return ok({ ...timeline, placements: others });
      }
      for (const constraint of command.placement) {
        const problem =
          missingEvent([constraint.event]) ??
          durationProblem(constraint.relation, constraint.duration) ??
          checkDuration(constraint.duration);
        if (problem !== undefined) return invalid(problem);
      }
      return ok({
        ...timeline,
        placements: [
          ...others,
          {
            scene: command.scene,
            constraints: command.placement.map((c) => ({
              relation: c.relation,
              event: c.event,
              duration: c.duration ?? null,
            })),
            continues: command.continues ?? false,
            authority,
          },
        ],
      });
    }

    case "addFrame": {
      const reference = command.reference ?? WORLD_FRAME;
      const rate = command.rate === undefined ? 1 : command.rate;
      if (blank(command.id)) return invalid("frame ID is empty");
      if (findFrame(timeline, command.id) !== undefined) {
        return invalid(`frame ${command.id} already exists`);
      }
      if (findFrame(timeline, reference) === undefined) {
        return invalid(`reference frame ${reference} does not exist`);
      }
      if (rate !== null && (!Number.isFinite(rate) || rate < 0)) {
        return invalid("rate must be a non-negative number or null");
      }
      return ok({
        ...timeline,
        frames: [
          ...timeline.frames,
          {
            id: command.id,
            label: command.label,
            unit: command.unit,
            reference,
            rate,
          },
        ],
      });
    }

    case "addCorrespondence": {
      if (blank(command.id)) return invalid("correspondence ID is empty");
      if (timeline.correspondences.some(({ id }) => id === command.id)) {
        return invalid(`correspondence ${command.id} already exists`);
      }
      if (command.frame === WORLD_FRAME) {
        return invalid("the world frame runs at its own rate");
      }
      if (findFrame(timeline, command.frame) === undefined) {
        return invalid(`frame ${command.frame} does not exist`);
      }
      const missing = missingEvent([command.from, command.to]);
      if (missing !== undefined) return invalid(missing);
      if (!Number.isFinite(command.rate) || command.rate < 0) {
        return invalid("rate must be a non-negative number");
      }
      return ok({
        ...timeline,
        correspondences: [
          ...timeline.correspondences,
          {
            id: command.id,
            frame: command.frame,
            from: command.from,
            to: command.to,
            rate: command.rate,
            authority: command.authority ?? ASSERTED,
          },
        ],
      });
    }

    case "followFrame": {
      const others = timeline.follows.filter(
        (f) => f.entity !== command.entity,
      );
      if (command.frame === null || command.frame === WORLD_FRAME) {
        return ok({ ...timeline, follows: others });
      }
      if (findFrame(timeline, command.frame) === undefined) {
        return invalid(`frame ${command.frame} does not exist`);
      }
      return ok({
        ...timeline,
        follows: [...others, { entity: command.entity, frame: command.frame }],
      });
    }

    case "recordReveal": {
      if (blank(command.id)) return invalid("reveal ID is empty");
      if (timeline.reveals.some(({ id }) => id === command.id)) {
        return invalid(`reveal ${command.id} already exists`);
      }
      if (!isScene(command.scene)) {
        return invalid(
          `document ${command.scene} is not a scene in the outline`,
        );
      }
      return ok({
        ...timeline,
        reveals: [
          ...timeline.reveals,
          {
            id: command.id,
            scene: command.scene,
            entry: command.entry,
            fact: command.fact,
            since: command.since,
            authority: command.authority ?? ASSERTED,
          },
        ],
      });
    }

    case "removeReveal": {
      const reveals = timeline.reveals.filter(({ id }) => id !== command.id);
      return reveals.length === timeline.reveals.length
        ? invalid(`reveal ${command.id} does not exist`)
        : ok({ ...timeline, reveals });
    }
  }
}

function durationProblem(
  relation: TimeRelation,
  duration: Duration | undefined,
): string | undefined {
  return duration !== undefined && relation !== "before" && relation !== "after"
    ? `only before and after take a duration, not ${relation}`
    : undefined;
}
