/**
 * Where the telling goes quiet: what turns in each scene, and the stretches,
 * set-ups, reader questions and threads that nothing has moved for a while.
 *
 * Each signal is a plain statement about what is recorded, with refs. None is
 * a fault, a score or a thing to do, and a story that records little gets
 * few or none (docs/philosophy.md, "Formalize gradually"). So a story is only
 * held to its own practice, never to a number of ours:
 *
 * - A stretch is flat only in a story most of whose linked scenes do turn
 *   something, and a scene that links nothing is a sketch, never flat.
 * - A set-up or a question waits long only beside those the story has paid
 *   off or answered. A story that has paid off none has no such measure.
 * - A thread goes quiet only once it has come up often enough to have a pace.
 *
 * It reads the model alone, stores nothing and runs no rule.
 */
import type { EventId } from "../time/timeline";
import {
  allEventChanges,
  type EventChange,
  type EventChangeSource,
  etudeTitle,
} from "./event-changes";
import { formatRef, refKey } from "./refs";
import { storyWithBeatLinks } from "./scene-links";
import {
  type Ref,
  SCENE_LINK_KINDS,
  type SceneView,
  type StoryView,
} from "./story";
import { unusedSetUps } from "./threads";
import { refLabel } from "./touches";
import type { WorldTarget } from "./world-refs";
import { disclosureOf, keyIn } from "./world-state";

/** Fewer scenes than this without a word of something are never remarked on. */
const QUIET = 5;

/** So many scenes in a row that turn nothing are a stretch. */
const STRETCH = 3;

/** Longer than this many times the usual wait is long. */
const LONG = 2;

const TELLING_DELTAS = [
  "reveals",
  "implies",
  "plants",
  "paysOff",
  "opens",
  "answers",
] as const;

const WORLD_DELTAS = [
  "state",
  "count",
  "drive",
  "knowledge",
  "relationship",
  "membership",
  "etude",
] as const satisfies readonly EventChangeSource[];

/**
 * What can turn in a scene: the world, at an event it shows, or what the
 * reader has been told or waits to learn.
 */
export const DELTA_KINDS = [...WORLD_DELTAS, ...TELLING_DELTAS] as const;
export type DeltaKind = (typeof DELTA_KINDS)[number];

/** A record, or an Etude, which no `Ref` can name. */
export type PacingRef = Ref | WorldTarget;

export type SceneChange = {
  readonly kind: DeltaKind;
  /** The event it happens at, for a change of the world. */
  readonly at?: EventId;
  /** The records it is about. */
  readonly refs: readonly PacingRef[];
};

/** How many of each kind; a kind there is none of is absent. */
export type DeltaCounts = { readonly [K in DeltaKind]?: number };

export type SceneDelta = {
  readonly scene: Ref;
  /**
   * Whether the scene links anything. One that doesn't is a sketch: that it
   * has no changes says nothing about it.
   */
  readonly linked: boolean;
  readonly changes: readonly SceneChange[];
  readonly counts: DeltaCounts;
};

export type PacingSignalKind =
  | "zero_delta"
  | "overdue_plant"
  | "stale_question"
  | "thread_gap";

export type PacingSignal = {
  readonly kind: PacingSignalKind;
  /** The set-up, question or thread; null for a stretch of scenes. */
  readonly about: PacingRef | null;
  /**
   * In telling order: each scene of a stretch, the scenes a set-up or
   * question began in and last came up in, or those around a thread's gap,
   * the one before it alone when the thread hasn't come back.
   */
  readonly scenes: readonly Ref[];
  /** How many scenes in a row are quiet. */
  readonly quiet: number;
  readonly message: string;
};

export type Pacing = {
  /** Every scene, in telling order. */
  readonly scenes: readonly SceneDelta[];
  readonly zeroDeltaStretches: readonly PacingSignal[];
  readonly overduePlants: readonly PacingSignal[];
  readonly staleQuestions: readonly PacingSignal[];
  readonly threadGaps: readonly PacingSignal[];
};

const sceneRef = (id: string): Ref => ({ kind: "scene", id });

const middle = (numbers: readonly number[]): number => {
  const sorted = [...numbers].sort((a, b) => a - b);
  const half = sorted.length / 2;
  return (
    ((sorted[Math.ceil(half) - 1] ?? 0) + (sorted[Math.floor(half)] ?? 0)) / 2
  );
};

/** Whether `wait` scenes is long beside how long `others` took, if any did. */
const isLong = (wait: number, others: readonly number[]) =>
  others.length > 0 && wait > LONG * middle(others);

export function analyzePacing(source: StoryView): Pacing {
  const story = storyWithBeatLinks(source);
  const scenes = sceneDeltas(story);
  const seen = story.scenes.map(namedIn(story));
  return {
    scenes,
    zeroDeltaStretches: zeroDeltaStretches(story, scenes),
    overduePlants: overduePlants(story, seen),
    staleQuestions: staleQuestions(story, seen),
    threadGaps: threadGaps(story, seen),
  };
}

export const pacingSignals = (pacing: Pacing): readonly PacingSignal[] => [
  ...pacing.zeroDeltaStretches,
  ...pacing.overduePlants,
  ...pacing.staleQuestions,
  ...pacing.threadGaps,
];

// ---------------------------------------------------------- What scenes turn

const refsOf = ({ parts }: EventChange): PacingRef[] =>
  parts.flatMap((part): PacingRef[] =>
    part.kind === "ref"
      ? [part.ref]
      : part.kind === "etude"
        ? [{ kind: "etude", id: part.id }]
        : [],
  );

/**
 * A scene turns what turns at the events it shows, as an event's own list has
 * it, so a thing that changes hands turns twice. An event that two scenes
 * show turns in both.
 */
function sceneDeltas(story: StoryView): SceneDelta[] {
  const byEvent = allEventChanges(story);
  const inEtudes = new Set(
    story.etudeLinks.flatMap(({ target }) =>
      target.kind === "scene" ? [target.id] : [],
    ),
  );
  const questions = new Map<string, SceneChange[]>();
  for (const { id, opensAt, answeredAt } of story.readerQuestions)
    for (const [kind, scene] of [
      ["opens", opensAt],
      ["answers", answeredAt],
    ] as const)
      if (scene !== undefined)
        questions.set(scene, [
          ...(questions.get(scene) ?? []),
          { kind, refs: [{ kind: "readerQuestion", id }] },
        ]);
  return story.scenes.map((scene): SceneDelta => {
    const changes: SceneChange[] = [
      ...scene.depicts.flatMap((at) =>
        (byEvent.get(at) ?? []).map(
          (change): SceneChange => ({
            kind: change.source,
            at,
            refs: refsOf(change),
          }),
        ),
      ),
      ...(["reveals", "implies", "plants", "paysOff"] as const).flatMap(
        (kind) =>
          scene[kind].map((ref): SceneChange => ({ kind, refs: [ref] })),
      ),
      ...(questions.get(scene.id) ?? []),
    ];
    const counts: { [K in DeltaKind]?: number } = {};
    for (const kind of DELTA_KINDS) {
      const number = changes.filter((change) => change.kind === kind).length;
      if (number > 0) counts[kind] = number;
    }
    return {
      scene: sceneRef(scene.id),
      linked:
        changes.length > 0 ||
        scene.depicts.length > 0 ||
        scene.pressures.length > 0 ||
        scene.withholds.length > 0 ||
        Boolean(scene.reliesOn?.length) ||
        inEtudes.has(scene.id),
      changes,
      counts,
    };
  });
}

function zeroDeltaStretches(
  story: StoryView,
  scenes: readonly SceneDelta[],
): PacingSignal[] {
  const linked = scenes.filter((scene) => scene.linked).length;
  const turning = scenes.filter(({ changes }) => changes.length > 0).length;
  if (turning * 2 <= linked) return [];
  const found: PacingSignal[] = [];
  let run: Ref[] = [];
  const end = () => {
    const [first, last] = [run[0], run.at(-1)];
    if (first && last && run.length >= STRETCH)
      found.push({
        kind: "zero_delta",
        about: null,
        scenes: run,
        quiet: run.length,
        message: `The ${run.length} scenes from ${quoted(story, first)} to ${quoted(story, last)} turn nothing that is recorded: no state, count, motivation, knowledge or tie, and nothing is revealed, implied, set up, paid off, asked or answered.`,
      });
    run = [];
  };
  for (const { scene, linked, changes } of scenes)
    if (linked && changes.length === 0) run.push(scene);
    else end();
  end();
  return found;
}

// --------------------------------------------------- What nothing comes back to

const quoted = (story: StoryView, ref: Ref) => `“${refLabel(story, ref)}”`;

const told = (scenes: number) =>
  `${scenes} ${scenes === 1 ? "scene has" : "scenes have"} been told since`;

/** The keys of all that a scene names, in any way, with who and what takes
 * part in the events it shows. */
function namedIn(story: StoryView) {
  const keyOf = keyIn(story);
  const takingPart = new Map<EventId, string[]>();
  for (const { event, who } of story.participants)
    takingPart.set(event, [...(takingPart.get(event) ?? []), keyOf(who)]);
  return (scene: SceneView): ReadonlySet<string> =>
    new Set([
      ...scene.depicts.flatMap((id) => [
        formatRef({ kind: "event", id }),
        ...(takingPart.get(id) ?? []),
      ]),
      ...scene.pressures.map((id) => formatRef({ kind: "drive", id })),
      ...scene.actors.map((id) => keyOf({ kind: "actor", id })),
      ...SCENE_LINK_KINDS.flatMap((how) => scene[how].map(keyOf)),
      ...(scene.reliesOn ?? []).map(keyOf),
    ]);
}

const lastWith = (seen: readonly ReadonlySet<string>[], key: string) =>
  seen.map((names) => names.has(key)).lastIndexOf(true);

/**
 * What was planted, never paid off, and not so much as named for longer than
 * the story's set-ups wait. One that a later scene reveals or shows has been
 * used, however it is linked, and a question left open on purpose isn't owed.
 */
function overduePlants(
  story: StoryView,
  seen: readonly ReadonlySet<string>[],
): PacingSignal[] {
  const end = story.scenes.length - 1;
  const unused = unusedSetUps(story, end);
  if (unused.length === 0) return [];
  const planted = new Map<string, number>();
  const waits: number[] = [];
  for (const [i, scene] of story.scenes.entries()) {
    for (const ref of scene.plants) planted.set(refKey(ref), i);
    for (const ref of scene.paysOff) {
      const from = planted.get(refKey(ref));
      if (from !== undefined) waits.push(i - from);
    }
  }
  const disclosure = disclosureOf(story);
  const disclosed = story.scenes.map((scene) =>
    disclosure([
      ...scene.reveals,
      ...scene.depicts.map((id): Ref => ({ kind: "event", id })),
    ]),
  );
  const open = new Set(
    story.openQuestions.flatMap(({ id, leftOpen }) =>
      leftOpen === undefined ? [] : [id],
    ),
  );
  const keyOf = keyIn(story);
  return unused.flatMap(({ ref, scene }): PacingSignal[] => {
    const at = story.scenes.findIndex(({ id }) => id === scene);
    const key = keyOf(ref);
    const last = Math.max(at, lastWith(seen, key));
    const quiet = end - last;
    if (
      quiet < QUIET ||
      !isLong(quiet, waits) ||
      (ref.kind === "openQuestion" && open.has(ref.id)) ||
      disclosed.some((keys, i) => i > at && keys.has(key))
    )
      return [];
    const from = sceneRef(scene);
    const latest = sceneRef(story.scenes[last]?.id ?? scene);
    return [
      {
        kind: "overdue_plant",
        about: ref,
        scenes: last === at ? [from] : [from, latest],
        quiet,
        message: `${quoted(story, ref)} is set up in ${quoted(story, from)} and not paid off so far. ${last === at ? "" : `It last came up in ${quoted(story, latest)}. `}${told(quiet)}.`,
      },
    ];
  });
}

/** Questions the reader was given, never answered, and not named for longer
 * than the story takes over its answers. */
function staleQuestions(
  story: StoryView,
  seen: readonly ReadonlySet<string>[],
): PacingSignal[] {
  const places = new Map(story.scenes.map(({ id }, i) => [id, i]));
  const asked = story.readerQuestions.flatMap((q) => {
    const from = places.get(q.opensAt ?? "");
    return from === undefined
      ? []
      : [{ id: q.id, from, to: places.get(q.answeredAt ?? "") }];
  });
  const waits = asked.flatMap(({ from, to }) =>
    to === undefined || to < from ? [] : [to - from],
  );
  return asked.flatMap(({ id, from, to }): PacingSignal[] => {
    if (to !== undefined) return [];
    const about: Ref = { kind: "readerQuestion", id };
    const last = Math.max(from, lastWith(seen, formatRef(about)));
    const quiet = story.scenes.length - 1 - last;
    if (quiet < QUIET || !isLong(quiet, waits)) return [];
    const opens = sceneRef(story.scenes[from]?.id ?? "");
    const latest = sceneRef(story.scenes[last]?.id ?? "");
    return [
      {
        kind: "stale_question",
        about,
        scenes: last === from ? [opens] : [opens, latest],
        quiet,
        message: `The reader has been waiting since ${quoted(story, opens)} to learn: ${refLabel(story, about)} ${last === from ? "" : `It last came up in ${quoted(story, latest)}. `}${told(quiet)}.`,
      },
    ];
  });
}

/**
 * Threads out of sight for much longer than they usually are. A thread is a
 * motivation, in the scenes that name it or show an event it starts or turns
 * at, or an Etude of the telling, in the scenes linked to it. It takes three
 * scenes for a thread to have a pace. A motivation that has met its end, and
 * an Etude past its last scene, are over and not quiet.
 */
function threadGaps(
  story: StoryView,
  seen: readonly ReadonlySet<string>[],
): PacingSignal[] {
  const places = new Map(story.scenes.map(({ id }, i) => [id, i]));
  const end = story.scenes.length - 1;
  const threads = [
    ...story.drives.map(({ id, origins, turns }) => {
      const about: Ref = { kind: "drive", id };
      const keys = [
        formatRef(about),
        ...[...origins, ...turns.flatMap(({ at }) => at ?? [])].map((event) =>
          formatRef({ kind: "event", id: event }),
        ),
      ];
      return {
        about: about as PacingRef,
        name: quoted(story, about),
        at: seen.flatMap((names, i) =>
          keys.some((key) => names.has(key)) ? [i] : [],
        ),
        over: turns.length > 0,
      };
    }),
    ...story.etudes
      .filter(({ scope }) => scope === "story")
      .map((etude) => ({
        about: { kind: "etude", id: etude.id } as PacingRef,
        name: `“${etudeTitle(etude)}”`,
        at: [
          ...new Set(
            story.etudeLinks.flatMap(({ etudeId, target }) =>
              etudeId === etude.id && target.kind === "scene"
                ? (places.get(target.id) ?? [])
                : [],
            ),
          ),
        ].sort((a, b) => a - b),
        over: true,
      })),
  ];
  return threads.flatMap(({ about, name, at, over }): PacingSignal[] => {
    if (at.length < 3) return [];
    const steps = at.slice(1).map((to, i) => to - (at[i] ?? to));
    const found: PacingSignal[] = [];
    const quietAfter = (i: number, to: number, others: readonly number[]) => {
      const from = at[i] ?? 0;
      const quiet = to - from - 1;
      if (quiet < QUIET || !isLong(to - from, others)) return;
      const before = sceneRef(story.scenes[from]?.id ?? "");
      const next = story.scenes[to];
      found.push({
        kind: "thread_gap",
        about,
        scenes: next ? [before, sceneRef(next.id)] : [before],
        quiet,
        message: next
          ? `${name} is out of sight for ${quiet} scenes between ${quoted(story, before)} and ${quoted(story, sceneRef(next.id))}.`
          : `${name} was last seen in ${quoted(story, before)}. ${told(quiet)}.`,
      });
    };
    steps.forEach((step, i) => {
      quietAfter(
        i,
        (at[i] ?? 0) + step,
        steps.filter((_, other) => other !== i),
      );
    });
    if (!over) quietAfter(at.length - 1, end + 1, steps);
    return found;
  });
}

// ----------------------------------------------------------------- As lines

const DELTA_WORDS: Record<DeltaKind, string> = {
  state: "state",
  count: "count",
  drive: "motivation",
  knowledge: "knowledge",
  relationship: "relationship",
  membership: "membership",
  etude: "Etude",
  reveals: "revealed",
  implies: "implied",
  plants: "set up",
  paysOff: "paid off",
  opens: "question opened",
  answers: "question answered",
};

export const pacingRefText = (ref: PacingRef): string =>
  ref.kind === "etude"
    ? `etude:${ref.id}`
    : // Only an Etude is ever named that isn't a record.
      formatRef(ref as Ref);

/** `2 state, 1 revealed`, or null for none. */
export const deltaText = (counts: DeltaCounts): string | null =>
  DELTA_KINDS.flatMap((kind) =>
    counts[kind] === undefined ? [] : [`${counts[kind]} ${DELTA_WORDS[kind]}`],
  ).join(", ") || null;

/** A signal on a line, with the refs of what it is about. */
export const signalLine = ({ about, scenes, message }: PacingSignal) =>
  `- ${message} [${[
    ...(about === null ? [] : [about]),
    // A long stretch by its ends.
    ...(scenes.length > 2 ? [scenes[0], scenes.at(-1)] : scenes),
  ]
    .flatMap((ref) => (ref ? [pacingRefText(ref)] : []))
    .join(", ")}]`;

/** The signals, then what turns in each scene, for the co-author. */
export function pacingLines(source: StoryView, pacing: Pacing): string[] {
  const signals = pacingSignals(pacing);
  return [
    "Pacing, from what is recorded. A quiet stretch can be right, so nothing here has to be fixed:",
    ...(signals.length === 0
      ? ["Nothing stands out beside the story's own pace."]
      : signals.map(signalLine)),
    "",
    "What turns in each scene, in telling order:",
    ...(pacing.scenes.length === 0 ? ["There are no scenes yet."] : []),
    ...pacing.scenes.map(
      ({ scene, linked, counts }) =>
        `- ${formatRef(scene)} (${quoted(source, scene)}): ${deltaText(counts) ?? (linked ? "nothing recorded" : "links nothing yet")}`,
    ),
  ];
}
