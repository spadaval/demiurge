/**
 * What an edit would do, worked out without making it: what it would break,
 * what it would fix and what it would move. The edit is given in full, as
 * what `write` takes or as story commands. Nothing here proposes one, or says
 * what should follow from it.
 *
 * `evaluateStoryDiff` compares two stories and runs nothing.
 * `evaluateCounterfactual` applies the edit to a copy in memory, by the same
 * commands a save uses, compares the two, and runs the world's rules on both
 * where it is given a sandbox to run them in. Neither has a storage to write
 * to, and the story given is never changed.
 *
 * It claims no more than it knows. A rule is only said to be broken or fixed
 * where the same rule ran to its end on both sides. Something still wrong in
 * other words is neither.
 */
import { ok, type Result, ResultAsync } from "neverthrow";
import {
  type Chronology,
  compareEvents,
  compileChronology,
} from "../time/chronology";
import { clashesOf, compareClashes, unpaired } from "../time/clashes";
import { orderSaid, timelineProblemChanges } from "../time/commands";
import { type EventId, type Timeline, WORLD_FRAME } from "../time/timeline";
import { applyStoryCommands, type StoryCommand } from "./commands";
import {
  type Contradiction,
  storyContradictions,
  timelineProblemMessage,
} from "./contradictions";
import { allEventChanges } from "./event-changes";
import { type TellingHow, tellingOrder, tellingWords } from "./learning";
import {
  analyzePacing,
  type DeltaCounts,
  deltaText,
  type Pacing,
  type PacingSignal,
  pacingRefText,
  pacingSignals,
  signalLine,
} from "./pacing";
import { formatRef, refKey, shortDescribe } from "./refs";
import {
  enabledRules,
  type RuleRun,
  type RuleRunError,
  type RunnableRule,
  type RunRules,
  ruleRunLines,
  runWorldRules,
  type WorldRuleFinding,
} from "./rules";
import { orderedBeats, storyWithBeatLinks } from "./scene-links";
import {
  isAnswered,
  type OpenQuestion,
  type Ref,
  type SceneView,
  type Story,
  type StoryView,
  sameRef,
} from "./story";
import type { Issue } from "./tool-schema";
import { refLabel } from "./touches";
import { activeStory, canonicalStory } from "./trash";
import { planRemove, planWrite, type Removable } from "./write";
import type { WriteArgs } from "./write-schema";

// --------------------------------------------------------------- What it says

/** How an event that has to happen is affected. */
export type AnchorEffect =
  /** It would be gone, or no longer be fixed, or be fixed from now on. */
  | "removed"
  | "released"
  | "fixed"
  /** Its name, summary, tags, place or parent. */
  | "record"
  /** When it is, by its own date or order. */
  | "time"
  /** The events in `refs` would stand otherwise to it in story time. */
  | "order"
  | "causes"
  | "participants"
  /** What turns at it: states, knowledge, motivations, counts, ties. */
  | "changes"
  /** The scenes in `refs` would start or stop showing it. */
  | "shown";

export type AffectedAnchor = {
  readonly event: Ref;
  readonly effects: readonly {
    readonly how: AnchorEffect;
    readonly refs: readonly Ref[];
  }[];
};

/** Where the reader is first told something in one way. */
export type DisclosurePoint = {
  readonly scene: Ref;
  /** The beat of it, where a beat says so. */
  readonly beat?: Ref;
  /** The scene's place in telling order, from 0, in that story. */
  readonly index: number;
};

export type ShiftedDisclosure = {
  readonly ref: Ref;
  /** `opens` and `answers` are of a reader question. */
  readonly how: TellingHow | "opens" | "answers";
  /** Null where that story never tells it so. */
  readonly before: DisclosurePoint | null;
  readonly after: DisclosurePoint | null;
};

export type PacingDelta = {
  readonly added: readonly PacingSignal[];
  /** Signals that would no longer be there, which needn't be better. */
  readonly gone: readonly PacingSignal[];
  /** The scenes that would turn something else, or be new or gone. */
  readonly scenes: readonly {
    readonly scene: Ref;
    readonly before: DeltaCounts | null;
    readonly after: DeltaCounts | null;
  }[];
};

/**
 * An open question that would be answered, answered otherwise, reopened or
 * left open on purpose. That records what the author decided and keeps the
 * old answer. It makes nothing true in the story, so it breaks and fixes
 * nothing, and what ought to follow from it isn't worked out.
 */
export type Decision = {
  readonly question: Ref;
  readonly before: Ref | null;
  readonly after: Ref | null;
  /** Whether it would be left open for the reader. */
  readonly leftOpen: boolean;
};

export type StoryDiff = {
  readonly addedContradictions: readonly Contradiction[];
  readonly resolvedContradictions: readonly Contradiction[];
  readonly affectedCanonAnchors: readonly AffectedAnchor[];
  readonly shiftedDisclosures: readonly ShiftedDisclosure[];
  readonly pacingDelta: PacingDelta;
  readonly decisions: readonly Decision[];
};

/** Why nothing is claimed about what a rule finds. */
export type SkippedRule = {
  readonly ruleId: string;
  readonly ruleName: string;
  readonly why:
    | "no_sandbox"
    /** It never started, on one side or both. */
    | "not_run"
    /** The edit takes the rule away or turns it off. */
    | "turned_off"
    /** The edit rewrites its code, so its findings can't be compared. */
    | "rewritten";
};

export type RuleDiff = {
  /** All the findings of a rule that the edit adds or turns on are here. */
  readonly addedRuleFindings: readonly WorldRuleFinding[];
  readonly resolvedRuleFindings: readonly WorldRuleFinding[];
  /**
   * What one rule says otherwise of the same records. It may be the same
   * problem in other words or another one, so it is neither added nor resolved.
   */
  readonly changedRuleFindings: readonly {
    readonly before: WorldRuleFinding;
    readonly after: WorldRuleFinding;
  }[];
  /** Rules that failed on one side. Nothing else is said of what they find. */
  readonly ruleErrors: readonly (RuleRunError & {
    readonly side: "before" | "after";
  })[];
  readonly skippedRules: readonly SkippedRule[];
};

export type Counterfactual = StoryDiff &
  RuleDiff & {
    /** The edit as it was applied to the copy. */
    readonly commands: readonly StoryCommand[];
  };

/** An edit given in full: what `write` takes, or story commands. */
export type Patch = WriteArgs | readonly StoryCommand[];

/** The edit can't be made as given, with every mistake there is in it. */
export type PatchRefused = {
  readonly kind: "refused";
  readonly issues: Issue[];
};

// ---------------------------------------------------------------- Two stories

/** What would be otherwise in `after`. It runs no rule and awaits nothing. */
export function evaluateStoryDiff(
  before: StoryView,
  after: StoryView,
): StoryDiff {
  const [was, now] = [storyWithBeatLinks(before), storyWithBeatLinks(after)];
  return {
    ...contradictionDiff(was, now),
    affectedCanonAnchors: affectedAnchors(was, now),
    shiftedDisclosures: shiftedDisclosures(was, now),
    pacingDelta: pacingDelta(analyzePacing(was), analyzePacing(now)),
    decisions: decisions(was, now),
  };
}

const key = (...parts: readonly unknown[]) => JSON.stringify(parts);

/**
 * What a contradiction is, whatever its message calls the records: its kind,
 * and the records it is about. Those of the timeline and the circles of causes
 * are told apart by what clashes instead (`../time/clashes.ts`).
 */
function contradictionKey(
  c: Exclude<Contradiction, { source: "timeline" } | Cycle>,
): string {
  switch (c.source) {
    case "cause":
      return key(c.source, c.kind, c.cause, c.effect);
    case "membership":
      return key(c.source, c.id);
    case "count":
      return key(c.source, c.kind, refKey(c.ref), c.at);
    case "beat":
      // A beat is out of order once, whichever of its events is named.
      return c.kind === "out_of_order"
        ? key(c.source, c.kind, refKey(c.beat))
        : key(c.source, c.kind, refKey(c.beat), refKey(c.ref));
    case "reliesOn":
      return key(c.source, refKey(c.at), refKey(c.ref));
    case "knowledge":
    case "openQuestion":
      return key(c.source, refKey(c.ref));
  }
}

type Cycle = Extract<Contradiction, { kind: "cycle" }>;
const isCycle = (c: Contradiction): c is Cycle =>
  c.source === "cause" && c.kind === "cycle";

function contradictionDiff(
  was: StoryView,
  now: StoryView,
): Pick<StoryDiff, "addedContradictions" | "resolvedContradictions"> {
  const [old, next] = [storyContradictions(was), storyContradictions(now)];
  const plain = (list: readonly Contradiction[]) =>
    list.flatMap((each) =>
      each.source === "timeline" || isCycle(each) ? [] : [each],
    );
  const [gone, added] = unpaired(plain(old), plain(next), contradictionKey);
  const others = { gone, added };
  const timeline = timelineChanges(was, now, [...old, ...next]);
  const cycles = cycleChanges(was, now, old, next);
  /** A conflict still marked as one, that an answer alone took off the list
   * or put back. It is among the decisions. */
  const decided = (c: Contradiction) =>
    c.source === "openQuestion" &&
    [was, now].every((story) =>
      story.openQuestions.some((q) => q.id === c.ref.id && q.conflict),
    );
  const told = (
    side: "added" | "gone",
    list: readonly Contradiction[],
  ): Contradiction[] => {
    const found = new Set<Contradiction>([...others[side], ...cycles[side]]);
    return [
      ...timeline[side],
      ...list.filter((each) => found.has(each) && !decided(each)),
    ];
  };
  return {
    addedContradictions: told("added", next),
    resolvedContradictions: told("gone", old),
  };
}

type Changes = { added: Contradiction[]; gone: Contradiction[] };

function timelineChanges(
  was: StoryView,
  now: StoryView,
  listed: readonly Contradiction[],
): Changes {
  if (!listed.some(({ source }) => source === "timeline"))
    return { added: [], gone: [] };
  const [before, after] = [activeStory(was), activeStory(now)];
  const { added, gone } = timelineProblemChanges(
    compileChronology(before.timeline, []),
    compileChronology(after.timeline, []),
  );
  const told = (story: StoryView, problems: typeof added) =>
    problems.map(
      (problem): Contradiction => ({
        source: "timeline",
        problem,
        message: timelineProblemMessage(story, problem),
      }),
    );
  return { added: told(after, added), gone: told(before, gone) };
}

/** Circles of causes, by the causes that close them. */
function cycleChanges(
  was: StoryView,
  now: StoryView,
  old: readonly Contradiction[],
  next: readonly Contradiction[],
): Changes {
  if (![...old, ...next].some(isCycle)) return { added: [], gone: [] };
  const [before, after] = [activeStory(was), activeStory(now)];
  const claim = ({ cause, effect }: Story["causes"][number]) =>
    key(cause, effect);
  const clashes = (story: StoryView) => {
    const points = new Map(story.timeline.events.map(({ id }, i) => [id, i]));
    return clashesOf(
      points.size,
      story.causes.flatMap((each) => {
        const [from, to] = [points.get(each.cause), points.get(each.effect)];
        return from === undefined || to === undefined
          ? []
          : [{ from, to, strict: true, claim: claim(each) }];
      }),
    );
  };
  const [causes, changed] = [before, after].map(
    ({ causes }) => new Set(causes.map(claim)),
  );
  const comparison = compareClashes(
    clashes(before),
    clashes(after),
    (each) => causes?.has(each) === true && changed?.has(each) === true,
  );
  const within = (story: StoryView, { events }: Cycle) =>
    new Set(
      story.causes
        .filter(
          ({ cause, effect }) =>
            events.includes(cause) && events.includes(effect),
        )
        .map(claim),
    );
  return {
    added: next.filter((c) => isCycle(c) && comparison.added(within(after, c))),
    gone: old.filter(
      (c) => isCycle(c) && !comparison.remains(within(before, c)),
    ),
  };
}

function decisions(was: StoryView, now: StoryView): Decision[] {
  const answer = (q: OpenQuestion): Ref | null =>
    isAnswered(q) && q.answer !== undefined
      ? { kind: "candidate", questionId: q.id, id: q.answer }
      : null;
  const old = new Map(was.openQuestions.map((q) => [q.id, q]));
  return now.openQuestions.flatMap((q): Decision[] => {
    const before = old.get(q.id);
    const after = answer(q);
    const then = before === undefined ? null : answer(before);
    const leftOpen = q.leftOpen !== undefined;
    return then?.id === after?.id &&
      leftOpen === (before?.leftOpen !== undefined)
      ? []
      : [
          {
            question: { kind: "openQuestion", id: q.id },
            before: then,
            after,
            leftOpen,
          },
        ];
  });
}

// -------------------------------------------------- Events that have to happen

function affectedAnchors(was: StoryView, now: StoryView): AffectedAnchor[] {
  const [old, next] = [was, now].map(
    (story) => new Map(story.timeline.events.map((e) => [e.id, e])),
  ) as [Map<EventId, Event>, Map<EventId, Event>];
  const anchors = [...new Set([...old.keys(), ...next.keys()])].filter(
    (id) => old.get(id)?.canon || next.get(id)?.canon,
  );
  if (anchors.length === 0) return [];
  const both = [...old.keys()].filter((id) => next.has(id));
  // Compiled only where the timeline may order events otherwise.
  const order = (): [Chronology, Chronology] | null =>
    key(was.timeline) === key(now.timeline)
      ? null
      : [
          compileChronology(was.timeline, []),
          compileChronology(now.timeline, []),
        ];
  const chronologies = order();
  const [oldFacts, nextFacts] = [anchorFacts(was), anchorFacts(now)];
  return anchors.flatMap((id): AffectedAnchor[] => {
    const [a, b] = [old.get(id), next.get(id)];
    const event: Ref = { kind: "event", id };
    const only = (how: AnchorEffect) => [
      { event, effects: [{ how, refs: [] }] },
    ];
    if (b === undefined) return only("removed");
    if (a === undefined) return only("fixed");
    const effects: AffectedAnchor["effects"][number][] = [];
    const add = (how: AnchorEffect, refs: readonly Ref[] = []) =>
      effects.push({ how, refs });
    if (!a.canon) add("fixed");
    if (!b.canon) add("released");
    if (key({ ...a, canon: 0 }) !== key({ ...b, canon: 0 })) add("record");
    const [then, after] = [oldFacts(id), nextFacts(id)];
    if (then.time !== after.time) add("time");
    if (chronologies) {
      const [c, d] = chronologies;
      const moved = both.filter(
        (other) =>
          other !== id &&
          compareEvents(c, id, other) !== compareEvents(d, id, other),
      );
      if (moved.length > 0)
        add(
          "order",
          moved.map((other) => ({ kind: "event", id: other })),
        );
    }
    /** Those on one side only. */
    const differ = (x: readonly Ref[], y: readonly Ref[]) => [
      ...x.filter((ref) => !y.some((other) => sameRef(ref, other))),
      ...y.filter((ref) => !x.some((other) => sameRef(ref, other))),
    ];
    const causes = differ(then.causes, after.causes);
    if (causes.length > 0) add("causes", causes);
    if (then.participants !== after.participants) add("participants");
    if (then.changes !== after.changes) add("changes");
    const shown = differ(then.shown, after.shown);
    if (shown.length > 0) add("shown", shown);
    return effects.length === 0 ? [] : [{ event, effects }];
  });
}

type Event = Timeline["events"][number];

/** What a story says of one event besides its own record. */
function anchorFacts(story: StoryView) {
  const changes = allEventChanges(story);
  const { positions, constraints } = story.timeline;
  return (id: EventId) => ({
    time: key(
      positions
        .filter(({ event, frame }) => event === id && frame === WORLD_FRAME)
        .map(({ start, end }) => [start, end]),
      constraints
        .filter(({ a, b }) => a === id || b === id)
        .map((c) => key(orderSaid(c), c.duration))
        .sort(),
    ),
    causes: story.causes.flatMap(({ cause, effect }): Ref[] =>
      effect === id
        ? [{ kind: "event", id: cause }]
        : cause === id
          ? [{ kind: "event", id: effect }]
          : [],
    ),
    participants: key(
      story.participants
        .filter(({ event }) => event === id)
        .map(({ who, role }) => key(refKey(who), role))
        .sort(),
    ),
    changes: key(
      (changes.get(id) ?? []).map((each) => key(each.key, each.parts)).sort(),
    ),
    shown: story.scenes.flatMap((scene): Ref[] =>
      scene.depicts.includes(id) ? [{ kind: "scene", id: scene.id }] : [],
    ),
  });
}

// ------------------------------------------------------ What the reader learns

/**
 * The fewest of `now` that were taken out of the order `was` and put back
 * elsewhere, of those on both. What is only on one side moves nothing.
 */
function moved(was: readonly string[], now: readonly string[]): Set<string> {
  const places = new Map(was.map((id, i) => [id, i]));
  const kept = now.filter((id) => places.has(id));
  const at = kept.map((id) => places.get(id) ?? 0);
  if (at.every((place, i) => i === 0 || (at[i - 1] ?? 0) < place))
    return new Set();
  // The longest run that is still in order, by where each run ends.
  const length: number[] = [];
  const from: number[] = [];
  let best = 0;
  at.forEach((place, i) => {
    length[i] = 1;
    from[i] = -1;
    for (let j = 0; j < i; j++)
      if ((at[j] ?? 0) < place && (length[j] ?? 0) + 1 > (length[i] ?? 0)) {
        length[i] = (length[j] ?? 0) + 1;
        from[i] = j;
      }
    if ((length[i] ?? 0) > (length[best] ?? 0)) best = i;
  });
  const out = new Set(kept);
  for (let i = best; i >= 0; i = from[i] ?? -1) out.delete(kept[i] ?? "");
  return out;
}

type FirstTelling = Pick<ShiftedDisclosure, "ref" | "how"> & {
  readonly at: DisclosurePoint;
};

/** The first scene, and beat of it, that tells each record in each way. */
function firstTellings(story: StoryView): Map<string, FirstTelling> {
  const first = new Map<string, FirstTelling>();
  const add = (
    ref: Ref,
    how: ShiftedDisclosure["how"],
    scene: SceneView,
    index: number,
    beat?: string,
  ) => {
    const id = key(how, refKey(ref));
    if (!first.has(id))
      first.set(id, {
        ref,
        how,
        at: {
          scene: { kind: "scene", id: scene.id },
          ...(beat === undefined
            ? {}
            : { beat: { kind: "beat", sceneId: scene.id, id: beat } }),
          index,
        },
      });
  };
  for (const { scene, index, told } of tellingOrder(story)) {
    const beats = orderedBeats(story, scene);
    for (const { how, ref } of told)
      add(
        ref,
        how,
        scene,
        index,
        beats.find((beat) =>
          how === "shows"
            ? beat.depicts?.includes(ref.id)
            : beat[how]?.some((each) => sameRef(each, ref)),
        )?.id,
      );
  }
  const places = new Map(story.scenes.map((scene, i) => [scene.id, i]));
  for (const { id, opensAt, answeredAt } of story.readerQuestions)
    for (const [how, at] of [
      ["opens", opensAt],
      ["answers", answeredAt],
    ] as const) {
      const index = places.get(at ?? "");
      const scene = index === undefined ? undefined : story.scenes[index];
      if (scene && index !== undefined)
        add({ kind: "readerQuestion", id }, how, scene, index);
    }
  return first;
}

/**
 * What the reader would be told in another scene or beat, for the first time
 * or no longer, and what is told in a scene or beat that itself moves. One
 * that only has another number, because a scene came in before it, hasn't
 * moved.
 */
function shiftedDisclosures(
  was: StoryView,
  now: StoryView,
): ShiftedDisclosure[] {
  const ids = (list: readonly { id: string }[]) => list.map(({ id }) => id);
  const scenes = moved(ids(was.scenes), ids(now.scenes));
  const old = new Map(was.scenes.map((scene) => [scene.id, scene]));
  const beats = new Set(
    now.scenes.flatMap((scene) => {
      const before = old.get(scene.id);
      return before === undefined
        ? []
        : [
            ...moved(
              ids(orderedBeats(was, before)),
              ids(orderedBeats(now, scene)),
            ),
          ].map((id) => refKey({ kind: "beat", sceneId: scene.id, id }));
    }),
  );
  const [before, after] = [firstTellings(was), firstTellings(now)];
  return [...new Set([...before.keys(), ...after.keys()])].flatMap(
    (id): ShiftedDisclosure[] => {
      const [a, b] = [before.get(id), after.get(id)];
      const { ref, how } = (a ?? b) as FirstTelling;
      const beat = b?.at.beat && refKey(b.at.beat);
      if (
        a &&
        b &&
        sameRef(a.at.scene, b.at.scene) &&
        (a.at.beat && refKey(a.at.beat)) === beat &&
        !scenes.has(b.at.scene.id) &&
        !(beat !== undefined && beats.has(beat))
      )
        return [];
      return [{ ref, how, before: a?.at ?? null, after: b?.at ?? null }];
    },
  );
}

function pacingDelta(was: Pacing, now: Pacing): PacingDelta {
  // A stretch or a gap that is only longer or shorter is the same one.
  const same = (a: PacingSignal, b: PacingSignal) =>
    a.kind === b.kind &&
    (a.about && pacingRefText(a.about)) ===
      (b.about && pacingRefText(b.about)) &&
    (a.kind === "overdue_plant" ||
      a.kind === "stale_question" ||
      a.scenes.some((ref) => b.scenes.some((other) => sameRef(ref, other))));
  const [old, next] = [pacingSignals(was), pacingSignals(now)];
  const counts = ({ scenes }: Pacing) =>
    new Map(scenes.map((each) => [each.scene.id, each.counts]));
  const [before, after] = [counts(was), counts(now)];
  return {
    added: next.filter((b) => !old.some((a) => same(a, b))),
    gone: old.filter((a) => !next.some((b) => same(a, b))),
    scenes: [...new Set([...before.keys(), ...after.keys()])].flatMap((id) => {
      const [a, b] = [before.get(id) ?? null, after.get(id) ?? null];
      // The kinds are always counted in one order.
      return key(a) === key(b)
        ? []
        : [{ scene: { kind: "scene" as const, id }, before: a, after: b }];
    }),
  };
}

// -------------------------------------------------------------------- An edit

/**
 * The commands of a write and a removal supposed together, the write first.
 * Both are planned on copies, as `write` and `remove` plan them.
 */
export function supposedEdit(
  source: StoryView,
  write: WriteArgs,
  remove: readonly Removable[] = [],
): Result<StoryCommand[], Issue[]> {
  const story = canonicalStory(source);
  return planWrite(story, write).andThen(({ commands }) =>
    remove.length === 0
      ? ok(commands)
      : applied(story, commands)
          .andThen((next) => planRemove(next, { refs: remove, restore: [] }))
          .map((plan) => [...commands, ...plan.commands])
          // `planRemove` names its own argument, which is `remove` here.
          .mapErr((issues) =>
            issues.map(({ path, message }) => ({
              path: path.replace(/^refs/, "remove"),
              message,
            })),
          ),
  );
}

const applied = (
  story: Story,
  commands: readonly StoryCommand[],
): Result<Story, Issue[]> =>
  applyStoryCommands(story, commands)
    .map((change) => change.story)
    .mapErr((error) => [{ path: "", message: error.message }]);

const isCommands = (patch: Patch): patch is readonly StoryCommand[] =>
  Array.isArray(patch);

/**
 * What `patch` would do to the story. The rules that are on run on both sides
 * where there is a `sandbox`, the story as it is first. Without one they are
 * named as skipped, and the rest is answered all the same.
 */
export function evaluateCounterfactual(
  source: StoryView,
  patch: Patch,
  options: Partial<Pick<RunRules, "sandbox" | "signal" | "limits">> = {},
): ResultAsync<Counterfactual, PatchRefused> {
  const story = canonicalStory(source);
  const planned = (
    isCommands(patch)
      ? ok<StoryCommand[], Issue[]>([...patch])
      : supposedEdit(story, patch)
  )
    .andThen((commands) =>
      applied(story, commands).map((after) => ({ commands, after })),
    )
    .mapErr((issues): PatchRefused => ({ kind: "refused", issues }));
  return planned.asyncAndThen(({ commands, after }) =>
    ResultAsync.fromSafePromise(
      (async (): Promise<Counterfactual> => ({
        commands,
        ...evaluateStoryDiff(story, after),
        ...(await ruleDiff(story, after, options)),
      }))(),
    ),
  );
}

async function ruleDiff(
  before: Story,
  after: Story,
  {
    sandbox,
    signal,
    limits,
  }: Partial<Pick<RunRules, "sandbox" | "signal" | "limits">>,
): Promise<RuleDiff> {
  const old = new Map(enabledRules(before).map((rule) => [rule.id, rule]));
  const next = new Map(enabledRules(after).map((rule) => [rule.id, rule]));
  const skippedRules: SkippedRule[] = [];
  const skip = ({ id, name }: RunnableRule, why: SkippedRule["why"]) =>
    skippedRules.push({ ruleId: id, ruleName: name, why });
  const shared: RunnableRule[] = [];
  for (const rule of old.values()) {
    const now = next.get(rule.id);
    if (now === undefined) skip(rule, "turned_off");
    else if (now.code !== rule.code) skip(now, "rewritten");
    else shared.push(now);
  }
  const fresh = [...next.values()].filter(({ id }) => !old.has(id));
  const none = {
    addedRuleFindings: [],
    resolvedRuleFindings: [],
    changedRuleFindings: [],
    ruleErrors: [],
  };
  if (sandbox === undefined) {
    for (const rule of [...shared, ...fresh]) skip(rule, "no_sandbox");
    return { ...none, skippedRules };
  }
  const run = (story: Story, rules: readonly RunnableRule[]) =>
    rules.length === 0
      ? NOTHING_RUN
      : runWorldRules(story, {
          sandbox,
          rules,
          signal,
          ...(limits ? { limits } : {}),
        });
  // One after the other, so that they don't take each other's time.
  const was = await run(before, shared);
  const now = await run(after, [...shared, ...fresh]);
  const errors = [
    ...was.errors.map((error) => ({ ...error, side: "before" as const })),
    ...now.errors.map((error) => ({ ...error, side: "after" as const })),
  ];
  const added: WorldRuleFinding[] = [];
  const resolved: WorldRuleFinding[] = [];
  const changed: RuleDiff["changedRuleFindings"][number][] = [];
  for (const rule of [...shared, ...fresh]) {
    const failed = errors.filter(({ ruleId }) => ruleId === rule.id);
    if (failed.some(({ kind }) => kind === "not_run")) skip(rule, "not_run");
    if (failed.length > 0) continue;
    const of = ({ findings }: RuleRun) =>
      findings.filter(({ ruleId }) => ruleId === rule.id);
    const said = ({ message, refs }: WorldRuleFinding) =>
      key(message, refs.map(refKey));
    const [a, b] = unpaired(of(was), of(now), said);
    // What names no record can only be told apart by its words.
    const about = ({ refs, message }: WorldRuleFinding) =>
      refs.length === 0 ? key(message) : key(...refs.map(refKey).sort());
    const [gone, come, pairs] = unpaired(a, b, about);
    resolved.push(...gone);
    added.push(...come);
    changed.push(...pairs);
  }
  return {
    addedRuleFindings: added,
    resolvedRuleFindings: resolved,
    changedRuleFindings: changed,
    ruleErrors: errors.filter(({ kind }) => kind !== "not_run"),
    skippedRules,
  };
}

const NOTHING_RUN: RuleRun = { findings: [], errors: [] };

// ----------------------------------------------------------------- As lines

const EFFECT_WORDS: Record<AnchorEffect, string> = {
  removed: "it would be gone",
  released: "it would no longer be fixed",
  fixed: "it would be fixed from now on",
  record: "its own record changes",
  time: "its date or order is written otherwise",
  order: "it stands otherwise in story time to",
  causes: "its causes or effects change:",
  participants: "who takes part changes",
  changes: "what turns at it changes",
  shown: "the scenes that show it change:",
};

const SKIPPED_WORDS: Record<SkippedRule["why"], string> = {
  no_sandbox: "not executed outside browser sandbox",
  not_run: "it was not run",
  turned_off: "this edit takes it away or turns it off",
  rewritten: "this edit rewrites it. Save it and check its ref to try it",
};

/** Of each kind of move, at most this many lines. */
const SHOWN = 30;

/** What the edit would do, for the co-author. `source` is the story before. */
export function counterfactualLines(
  source: StoryView,
  found: Counterfactual,
): string[] {
  const before = activeStory(canonicalStory(source));
  const after = applied(canonicalStory(source), found.commands).match(
    (story) => activeStory(story),
    () => before,
  );
  /** A record is named as it is after the edit, or as it was if it is gone. */
  const name = (ref: Ref) => {
    const now = shortDescribe(after, ref);
    return now.endsWith("(missing)") || now === formatRef(ref)
      ? shortDescribe(before, ref)
      : now;
  };
  const names = (refs: readonly Ref[]) => refs.map(name).join(", ");
  const list = (head: string, lines: readonly string[]) =>
    lines.length === 0
      ? []
      : [
          "",
          head,
          ...lines.slice(0, SHOWN),
          ...(lines.length > SHOWN
            ? [`…and ${lines.length - SHOWN} more.`]
            : []),
        ];
  const point = (at: DisclosurePoint | null) =>
    at === null ? "nowhere" : name(at.beat ?? at.scene);
  const rule = (findings: readonly WorldRuleFinding[]) =>
    ruleRunLines({ findings, errors: [] });
  const message = (c: Contradiction) => `- ${c.message}`;
  const { pacingDelta: pacing } = found;
  const parts = [
    ...list("It would break:", [
      ...found.addedContradictions.map(message),
      ...rule(found.addedRuleFindings),
    ]),
    ...list("It would fix, or take away with what it was about:", [
      ...found.resolvedContradictions.map(message),
      ...rule(found.resolvedRuleFindings),
    ]),
    ...list(
      "A rule would still object, in other words:",
      found.changedRuleFindings.flatMap(({ after: now }) => rule([now])),
    ),
    ...list(
      "Fixed events (canon) it touches:",
      found.affectedCanonAnchors.map(
        ({ event, effects }) =>
          `- ${name(event)}: ${effects
            .map(({ how, refs }) =>
              [
                EFFECT_WORDS[how],
                ...(refs.length === 0 ? [] : [names(refs.slice(0, 5))]),
                ...(refs.length > 5 ? [`and ${refs.length - 5} more`] : []),
              ].join(" "),
            )
            .join("; ")}`,
      ),
    ),
    ...list(
      "What the reader is told would move:",
      found.shiftedDisclosures.map(
        ({ ref, how, before: a, after: b }) =>
          `- ${name(ref)} (${how === "opens" || how === "answers" ? how : tellingWords(how)}): ${
            a && b && point(a) === point(b)
              ? `still in ${point(b)}, which moves`
              : `from ${point(a)} to ${point(b)}`
          }`,
      ),
    ),
    ...list("Pacing would change:", [
      ...pacing.added.map((signal) => `${signalLine(signal)} (new)`),
      ...pacing.gone.map((signal) => `${signalLine(signal)} (no longer so)`),
      ...pacing.scenes.map(
        ({ scene, before: a, after: b }) =>
          `- ${name(scene)} turns: ${a === null ? "a new scene" : (deltaText(a) ?? "nothing")} → ${b === null ? "gone" : (deltaText(b) ?? "nothing")}`,
      ),
    ]),
    ...list(
      "Decisions it records. They make nothing true in the story, and what should follow isn't worked out:",
      found.decisions.map(
        ({ question, after: chosen, leftOpen }) =>
          `- ${name(question)}: ${chosen === null ? "no answer" : `answered by “${refLabel(after, chosen)}”`}${leftOpen ? ", left open for the reader" : ""}`,
      ),
    ),
  ];
  const unknown = list("Nothing is known of what these rules would find:", [
    ...found.skippedRules.map(
      ({ ruleId, ruleName, why }) =>
        `- rule:${ruleId} (${JSON.stringify(ruleName)}): ${SKIPPED_WORDS[why]}`,
    ),
    ...found.ruleErrors.flatMap(({ side, ...error }) =>
      ruleRunLines({ findings: [], errors: [error] }).map(
        (line) =>
          `${line} (${side === "before" ? "on the story as it is" : "with the edit"})`,
      ),
    ),
  ]);
  return [
    found.commands.length === 0
      ? "The story already says that, so nothing would change."
      : "Supposed only: nothing was saved.",
    ...(parts.length === 0 && found.commands.length > 0
      ? ["It breaks, fixes and moves nothing that was checked."]
      : parts),
    ...unknown,
  ];
}
