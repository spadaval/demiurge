import { activeStory } from "./trash";
/**
 * What may depend on a record, by meaning as well as by name: a first pass at
 * change tracing (docs/strategies/world-demo.md, Round 0). After a change, the
 * records and scene prose that still state the old version are what need
 * rereading, and many of them don't name it: a paraphrase, a span such as
 * "ten years ago", a consequence through a cause.
 *
 * It suspects and never decides. Each suspect comes with the reasons it was
 * suspected, ranked by how many and how strong, so whoever reads the list (a
 * writer, often an agent) judges what is really stale. Reasons are:
 *
 * - links (`whatThisTouches`): declared links, one step on, and through
 *   causes to what an effect reaches; versions and knowledge of a record and
 *   of its versions; the scenes that touch it (`scenesTouching`);
 * - mentions (`whatMentions`): its name, holder, year, and spans or seasons
 *   near an event;
 * - shared words: free text or prose that shares two or more of the
 *   record's distinctive words, weighted by how rare each is;
 * - prose: for a scene that touches the record, its prose file, and any span
 *   or season in it when the record is an event;
 * - beats: one that links the record, and the paragraphs written for it, which
 *   come before all else, since the writer said that they depend on it;
 * - a replaced answer: a scene that reveals an answer the question no longer
 *   has.
 *
 * Nothing here calls a model: the list is cheap, offline and deterministic.
 */

import { err, ok, type Result } from "neverthrow";
import {
  storyTexts,
  type Text,
  TIME_PHRASE,
  terms,
  whatMentions,
} from "./mentions";
import { formatRef } from "./refs";
import { orderedBeats, storyWithBeatLinks } from "./scene-links";
import { scenesTouching } from "./scenes";
import {
  type Beat,
  describeRef,
  isAnswered,
  type Ref,
  refExists,
  refOwner,
  SCENE_LINK_KINDS,
  SCENE_LINK_WORDS,
  type StoryView,
} from "./story";
import { TOUCH_KINDS, type UnknownRef, whatThisTouches } from "./touches";

/** A scene's prose, as read from its file. */
export type Prose = {
  scene: string;
  text: string;
  /** The beat a paragraph was written for, by the line it starts on. */
  beats?: ReadonlyMap<number, string>;
};

/** What is suspected: a record (and the field, when the reason is text) or a paragraph of prose. */
export type SuspectTarget =
  | { kind: "record"; ref: Ref }
  | {
      kind: "prose";
      scene: string;
      /** The paragraph's first line, counting from 1; 0 for the whole file. */
      line: number;
      text: string;
    };

export type Suspect = {
  target: SuspectTarget;
  /** Higher is likelier. Only the order means anything. */
  score: number;
  reasons: string[];
  /** Whether a reason is in its text, not only in its links. */
  inText: boolean;
  /** The part of `score` from reasons in its text. */
  textScore: number;
  /**
   * Set for a beat that links the record, or an account or knowledge of it,
   * and for the paragraphs written for that beat. These come first.
   */
  affected?: true;
};

const WEIGHT = {
  direct: 3,
  further: 1.5,
  mention: { direct: 3, holder: 2, near: 1 },
  scene: 2,
  replaced: 4,
} as const;

/**
 * Shared words count only from this many; after a change, from one more
 * (or every word the change took away, if it took fewer), since two words a
 * story uses often enough meet by chance.
 */
const MIN_SHARED = 2;
const MIN_SHARED_AFTER_CHANGE = 3;

/**
 * Shared words alone are weak evidence after a change, so to count as
 * evidence in a text (what an edit's inline trace shows) they need to be
 * this many, or every word the change took away if it took fewer, and at
 * least `MIN_SHARED_PART` of those words: a long summary shares four words
 * with much of a story by chance; or three rare ones (`MIN_SHARED_RARE`). For an event that only moved, shared words
 * are never that evidence: they say a text is about the same thing, not
 * that it states the old time, which its year, a span or a season would
 * (and those are looked for). Weaker shared words still count toward the
 * score, and `trace` lists them.
 */
const MIN_SHARED_IN_TEXT = 4;
const MIN_SHARED_PART = 0.25;

/**
 * Three shared words are enough, whatever part of the change they are, when
 * each is rare in the story (in at most this many texts, this one
 * included): after a heavy rewrite, a paraphrase keeps few of the many
 * words taken away, but rare ones (finding worldcrafter-6yvn).
 */
const MIN_SHARED_RARE = 3;
const RARE_TEXTS = 3;

/**
 * A word in more than this share of the story's texts (and more than
 * `COMMON_FLOOR` of them) is too common in this story to suggest a
 * dependency: a name or a word the story is about, such as its setting.
 */
const COMMON_SHARE = 0.05;
const COMMON_FLOOR = 3;

/** Words too common in prose to suggest a dependency. */
const STOPWORDS = new Set(
  (
    "about above across after again against almost alone along already also " +
    "although always among another anyone anything around away back because " +
    "become been before behind being below best better between beyond both " +
    "bring call came cannot come comes could didn does doesn doing done door " +
    "down during each early either else enough even ever every face fact " +
    "find first from front gave give goes going gone good great half hand " +
    "hands hard have having head hear heard here herself high himself into " +
    "itself just keep kept know known last later least left less like " +
    "little long look looked looks made make many might more most much must " +
    "myself near need never next night nothing once only open other others " +
    "ours over part perhaps place quite rather really right said same seem " +
    "seemed seen should side since small some something soon still stop " +
    "such sure take taken tell than that their them themselves then there " +
    "these they thing things think this those though thought through time " +
    "told took toward turn turned under until upon very want wants wanted " +
    "well went were what whatever when where whether which while whole " +
    "will with within without word words would year years your yours"
  ).split(" "),
);

/** A word's stem, crudely: `burned`, `burning` and `burns` are all `burn`. */
function stem(word: string): string {
  for (const suffix of ["ings", "ing", "edly", "ed", "ies", "es", "ly", "s"]) {
    if (word.length - suffix.length >= 4 && word.endsWith(suffix)) {
      return word.slice(0, -suffix.length);
    }
  }
  return word;
}

/**
 * Number words: a number is looked for as a number (`mentions`), and as a
 * shared word it matches any count.
 */
const NUMBER_STEMS = new Set(
  (
    "zero four five nine eleven twelve thirteen fourteen fifteen sixteen " +
    "seventeen eighteen nineteen twenty thirty forty fifty sixty seventy " +
    "eighty ninety hundr hundred thousand"
  ).split(" "),
);

/** The distinctive word stems of a text: four letters or more, not common words or numbers. */
export function contentStems(text: string): Set<string> {
  const words = text.toLowerCase().match(/\p{L}[\p{L}'’]*/gu) ?? [];
  return new Set(
    words
      .map((w) => w.replace(/['’]s?$/, ""))
      .filter((w) => w.length >= 4 && !STOPWORDS.has(w))
      .map(stem)
      .filter((w) => !STOPWORDS.has(w) && !NUMBER_STEMS.has(w)),
  );
}

const refKey = (ref: Ref) => JSON.stringify([ref.kind, refOwner(ref), ref.id]);

const sameRef = (a: Ref, b: Ref) => refKey(a) === refKey(b);

/** The text a record states, from `story`: what dependents would echo. */
function sourceText(story: StoryView, ref: Ref): string {
  const own = storyTexts(story)
    .filter((t) => sameRef(t.ref, ref))
    .map((t) => t.value);
  switch (ref.kind) {
    case "knowledge": {
      const k = story.knowledge.find((x) => x.id === ref.id);
      return k === undefined ? "" : sourceText(story, k.what);
    }
    case "openQuestion": {
      const q = story.openQuestions.find((x) => x.id === ref.id);
      const chosen = q?.candidates.find((c) => c.id === q.answer);
      return [...own, chosen?.answer ?? ""].join(" ");
    }
    default:
      return own.join(" ");
  }
}

/** A prose file's paragraphs, with the line each starts on. */
export function paragraphs(prose: Prose): { line: number; text: string }[] {
  const found: { line: number; text: string }[] = [];
  let start = 0;
  let lines: string[] = [];
  const flush = () => {
    const text = lines.join(" ").trim();
    if (text !== "") found.push({ line: start, text });
    lines = [];
  };
  for (const [i, line] of prose.text.split("\n").entries()) {
    if (line.trim() === "") {
      flush();
      continue;
    }
    if (lines.length === 0) start = i + 1;
    lines.push(line.trim());
  }
  flush();
  return found;
}

const NUMBER_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  hundred: 100,
};

/**
 * When a span such as "ten years since" states the time, in years, between
 * the event and another placed event in `story`, and a change to `after`
 * has made it untrue, the other event and the gap: `10 years between The
 * wreck and The letter arrives`. A span the change left true isn't stale.
 */
function gapStated(
  story: StoryView,
  after: StoryView,
  event: string,
  phrase: string,
): string | undefined {
  const match = /(\d+(?:\.\d+)?|[a-z]+)[\s-]+years?\b/i.exec(phrase);
  if (match === null) return undefined;
  const word = (match[1] ?? "").toLowerCase();
  const count = Number.isFinite(Number(word))
    ? Number(word)
    : NUMBER_WORDS[word];
  if (count === undefined) return undefined;
  const holds = (s: StoryView, other: string) => {
    const at = (id: string) =>
      s.timeline.positions.find((p) => p.event === id && p.frame === "world")
        ?.start;
    const here = at(event);
    const there = at(other);
    return (
      here !== undefined &&
      there !== undefined &&
      Math.abs(Math.abs(there - here) - count) <= 0.5
    );
  };
  const label = (id: string) =>
    story.timeline.events.find((e) => e.id === id)?.label ?? id;
  const other = story.timeline.events.find(
    (e) =>
      e.id !== event &&
      holds(story, e.id) &&
      (after === story || !holds(after, e.id)),
  );
  return other === undefined
    ? undefined
    : `${count} years between ${label(event)} and ${label(other.id)}`;
}

/**
 * The beats that link `ref`, in telling order, with how (`depicts it`): itself,
 * or for an event an account of it, or knowledge of either. A beat asked about
 * is there too, with nothing said, for the paragraphs written for it.
 */
function beatsLinking(
  story: StoryView,
  ref: Ref,
): [Beat, string | undefined][] {
  const versions = story.versions.filter(
    (v) => ref.kind === "event" && v.event === ref.id,
  );
  const names = new Map([
    [refKey(ref), "it"],
    ...versions.map(({ id }): [string, string] => [
      refKey({ kind: "version", id }),
      `its version ${id}`,
    ]),
  ]);
  for (const { id, what } of story.knowledge)
    if (names.has(refKey(what)))
      names.set(refKey({ kind: "knowledge", id }), `knowledge of it (${id})`);
  const link = (word: string, refs: readonly Ref[] | undefined) =>
    (refs ?? []).flatMap((r) => {
      const name = names.get(refKey(r));
      return name === undefined ? [] : [`${word} ${name}`];
    });
  return story.scenes.flatMap((scene) =>
    orderedBeats(story, scene).flatMap((beat): [Beat, string | undefined][] => {
      const how = [
        ...link(
          "depicts",
          beat.depicts?.map((id): Ref => ({ kind: "event", id })),
        ),
        ...link(
          "puts under pressure",
          beat.pressures?.map((id): Ref => ({ kind: "drive", id })),
        ),
        ...SCENE_LINK_KINDS.flatMap((kind) =>
          link(SCENE_LINK_WORDS[kind], beat[kind]),
        ),
        ...link("relies on", beat.reliesOn),
      ];
      if (how.length > 0) return [[beat, how.join("; ")]];
      return ref.kind === "beat" &&
        beat.id === ref.id &&
        beat.sceneId === ref.sceneId
        ? [[beat, undefined]]
        : [];
    }),
  );
}

const targetKey = (target: SuspectTarget) =>
  target.kind === "record"
    ? `r${refKey(target.ref)}`
    : `p${JSON.stringify([target.scene, target.line])}`;

/**
 * What may depend on `ref`, likeliest first. `prose` is the scene files there
 * are. `was` is the story before a change: then only what the change took
 * away is looked for, the old name or year if those changed and the words the
 * old text had that the new one lacks, since text stating the new version
 * isn't stale. Without it, everything the record states is looked for.
 */
export function traceDependents(
  story: StoryView,
  ref: Ref,
  { was, prose = [] }: { was?: StoryView; prose?: readonly Prose[] } = {},
): Result<Suspect[], UnknownRef> {
  story = activeStory(story);
  const before = was ?? story;
  // Text is matched whatever its capitals, so a change of those is none.
  const termKey = (s: StoryView) =>
    JSON.stringify(
      terms(s, ref).map((t) => [t.pattern.source, t.how]),
    ).toLowerCase();
  const nameChanged = was === undefined || termKey(was) !== termKey(story);
  const position = (s: StoryView) =>
    JSON.stringify(
      s.timeline.positions.find(
        (p) => p.event === ref.id && p.frame === "world",
      ),
    );
  const moved =
    ref.kind === "event" &&
    was !== undefined &&
    position(was) !== position(story);
  if (!refExists(story, ref)) {
    return err({
      kind: "unknown_ref",
      message: `${describeRef(ref)} does not exist`,
    });
  }
  const knownTargets =
    ref.kind === "knowledge"
      ? [before, story].flatMap((s) =>
          s.knowledge.filter((k) => k.id === ref.id).map((k) => k.what),
        )
      : [];
  const suspects = new Map<string, Suspect>();
  const suspect = (
    target: SuspectTarget,
    score: number,
    reason: string,
    inText: boolean,
  ) => {
    if (target.kind === "record" && sameRef(target.ref, ref)) return;
    // Knowledge states its target's text, so the target, before or after a
    // change, would match itself.
    if (
      target.kind === "record" &&
      knownTargets.some((t) => sameRef(t, target.ref))
    ) {
      return;
    }
    const key = targetKey(target);
    const found = suspects.get(key);
    const text = inText ? score : 0;
    if (found === undefined) {
      suspects.set(key, {
        target,
        score,
        reasons: [reason],
        inText,
        textScore: text,
      });
    } else if (!found.reasons.includes(reason)) {
      found.score += score;
      found.textScore += text;
      found.reasons.push(reason);
      found.inText ||= inText;
    }
  };
  const record = (r: Ref): SuspectTarget => ({ kind: "record", ref: r });

  // Links, and one step on.
  const touched = whatThisTouches(story, ref);
  if (touched.isOk()) {
    for (const kind of TOUCH_KINDS) {
      for (const t of touched.value.direct[kind]) {
        suspect(
          record(t.ref),
          WEIGHT.direct,
          `linked: ${t.how.join("; ")}`,
          false,
        );
      }
      for (const t of touched.value.further[kind]) {
        suspect(
          record(t.ref),
          WEIGHT.further,
          `one step on: ${t.how.join("; ")}`,
          false,
        );
      }
    }
  }
  // Knowledge of an event's versions depends on the event too.
  if (ref.kind === "event") {
    for (const v of story.versions.filter((x) => x.event === ref.id)) {
      for (const k of story.knowledge) {
        if (k.what.kind === "version" && k.what.id === v.id) {
          suspect(
            record({ kind: "knowledge", id: k.id }),
            WEIGHT.direct,
            `knowledge of its version ${v.id}`,
            false,
          );
        }
      }
    }
  }

  // The beats that link it, and what was written for them.
  const affect = (target: SuspectTarget, reason: string) => {
    // Its links already say how for a beat's own record.
    if (!suspects.has(targetKey(target)))
      suspect(target, WEIGHT.direct, reason, false);
    const found = suspects.get(targetKey(target));
    if (found) found.affected = true;
  };
  for (const [beat, how] of beatsLinking(story, ref)) {
    const its: Ref = { kind: "beat", sceneId: beat.sceneId, id: beat.id };
    if (how !== undefined) affect(record(its), `the beat ${how}`);
    for (const p of prose) {
      if (p.scene !== beat.sceneId || !p.beats) continue;
      for (const { line, text } of paragraphs(p))
        if (p.beats.get(line) === beat.id)
          affect(
            { kind: "prose", scene: p.scene, line, text },
            `written for ${formatRef(its)}${how === undefined ? "" : `, which ${how}`}`,
          );
    }
  }

  // Names, holders, years and spans in free text.
  // After a change, a count's old value may be stated roughly too.
  const approximate = was !== undefined;
  const mentioned = nameChanged
    ? whatMentions(story, ref, before, approximate).unwrapOr([])
    : [];
  for (const m of mentioned) {
    if (m.match === "near" && was !== undefined && ref.kind === "event") {
      // After a change, a span counts only as one the move made untrue.
      const gap = moved ? gapStated(before, story, ref.id, m.text) : undefined;
      if (gap !== undefined) {
        suspect(
          record(m.ref),
          WEIGHT.mention.direct,
          `${m.field} "${m.text}" matches the ${gap}`,
          true,
        );
      }
      continue;
    }
    suspect(
      record(m.ref),
      WEIGHT.mention[m.match],
      `${m.field} "${m.text}" ${m.how}`,
      true,
    );
  }

  // Shared distinctive words, in free text and prose.
  const texts: { target: SuspectTarget; field: string; value: string }[] = [
    ...storyTexts(story)
      .filter((t: Text) => !sameRef(t.ref, ref))
      .map((t) => ({ target: record(t.ref), field: t.field, value: t.value })),
    ...prose.flatMap((p) =>
      paragraphs(p).map((para) => ({
        target: {
          kind: "prose" as const,
          scene: p.scene,
          line: para.line,
          text: para.text,
        },
        field: "prose",
        value: para.text,
      })),
    ),
  ];
  const now = contentStems(sourceText(story, ref));
  const source = new Set(
    [...contentStems(sourceText(before, ref))].filter(
      // Text about a moved event may imply its time in any of its words.
      (s) => was === undefined || moved || !now.has(s),
    ),
  );
  const stemsOf = texts.map((t) => contentStems(t.value));
  const documents = new Map<string, number>();
  for (const stems of stemsOf) {
    for (const s of stems) documents.set(s, (documents.get(s) ?? 0) + 1);
  }
  const rarity = (s: string) =>
    Math.log((texts.length + 1) / ((documents.get(s) ?? 0) + 1)) + 1;
  const common = (s: string) => {
    const count = documents.get(s) ?? 0;
    return count > COMMON_FLOOR && count > texts.length * COMMON_SHARE;
  };
  const needed =
    was === undefined
      ? MIN_SHARED
      : Math.max(
          MIN_SHARED,
          Math.min(
            MIN_SHARED_AFTER_CHANGE,
            [...source].filter((s) => !common(s)).length,
          ),
        );
  const uncommon = [...source].filter((s) => !common(s)).length;
  const onlyMoved = moved && sourceText(before, ref) === sourceText(story, ref);
  const strong =
    was === undefined
      ? needed
      : Math.max(MIN_SHARED, Math.min(MIN_SHARED_IN_TEXT, uncommon));
  for (const [i, t] of texts.entries()) {
    const shared = [...(stemsOf[i] ?? [])].filter(
      (s) => source.has(s) && !common(s),
    );
    if (shared.length < needed) continue;
    const score = shared.reduce((sum, s) => sum + rarity(s), 0) / 2;
    suspect(
      t.target,
      score,
      `${t.field} shares words: ${shared.sort().join(", ")}`,
      was === undefined ||
        (!onlyMoved &&
          ((shared.length >= strong &&
            shared.length >= MIN_SHARED_PART * uncommon) ||
            (shared.length >= MIN_SHARED_RARE &&
              shared.every((s) => (documents.get(s) ?? 0) <= RARE_TEXTS)))),
    );
  }

  // Prose: names and years as `mentions` looks for them, and the scenes that
  // touch the record, with any span in them for an event.
  const lookFor = nameChanged ? terms(before, ref, approximate) : [];
  const touching = new Map(
    scenesTouching(story, ref)
      .unwrapOr([])
      .map(({ scene, how }) => [scene.id, how]),
  );
  for (const p of prose) {
    const how = touching.get(p.scene);
    // The whole file is a suspect for what the scene does, but that is no
    // evidence in its text: a paragraph that matched is.
    if (how !== undefined) {
      suspect(
        { kind: "prose", scene: p.scene, line: 0, text: "" },
        WEIGHT.scene,
        `the scene ${how.join("; ")}`,
        false,
      );
    }
    for (const para of paragraphs(p)) {
      const target: SuspectTarget = {
        kind: "prose",
        scene: p.scene,
        line: para.line,
        text: para.text,
      };
      for (const term of lookFor) {
        for (const found of para.text.match(term.pattern) ?? []) {
          suspect(
            target,
            WEIGHT.mention[term.match],
            `"${found}" ${term.how}`,
            true,
          );
        }
      }
      // A span is stale only if the event moved.
      if (
        ref.kind === "event" &&
        how !== undefined &&
        (was === undefined || moved)
      ) {
        for (const found of para.text.match(TIME_PHRASE) ?? []) {
          const gap = gapStated(before, story, ref.id, found);
          // After a change, only a span the move made untrue.
          if (was !== undefined && gap === undefined) continue;
          suspect(
            target,
            gap === undefined ? WEIGHT.mention.near : WEIGHT.mention.direct,
            gap === undefined
              ? `"${found}" may state when this happened`
              : `"${found}" matches the ${gap}`,
            true,
          );
        }
      }
    }
  }

  // A paragraph with evidence in a scene that touches the record weighs as
  // much as a linked record with the same evidence.
  for (const found of suspects.values()) {
    const { target } = found;
    if (target.kind !== "prose" || target.line === 0) continue;
    const how = touching.get(target.scene);
    if (how === undefined) continue;
    found.score += WEIGHT.direct;
    found.reasons.push(`in a scene that ${how.join("; ")}`);
  }

  // A scene that reveals an answer the question no longer has.
  const questionId =
    ref.kind === "openQuestion"
      ? ref.id
      : ref.kind === "candidate"
        ? ref.questionId
        : undefined;
  const question = story.openQuestions.find((q) => q.id === questionId);
  if (question !== undefined) {
    const replaced = (question.superseded ?? [])
      .map((old) => old.candidate)
      .filter((id) => !(isAnswered(question) && id === question.answer));
    for (const scene of storyWithBeatLinks(story).scenes) {
      for (const linked of scene.reveals) {
        if (
          linked.kind === "candidate" &&
          linked.questionId === question.id &&
          replaced.includes(linked.id)
        ) {
          suspect(
            record({ kind: "scene", id: scene.id }),
            WEIGHT.replaced,
            `reveals ${linked.id}, an answer since replaced`,
            true,
          );
          if (prose.some((p) => p.scene === scene.id)) {
            suspect(
              { kind: "prose", scene: scene.id, line: 0, text: "" },
              WEIGHT.replaced,
              `the scene reveals ${linked.id}, an answer since replaced`,
              true,
            );
          }
        }
      }
    }
  }

  // What the writer linked comes first. Then, after a change, what states the
  // old version in its text.
  return ok(
    [...suspects.values()].sort(
      (a, b) =>
        Number(b.affected ?? false) - Number(a.affected ?? false) ||
        (was === undefined ? 0 : b.textScore - a.textScore) ||
        b.score - a.score ||
        targetKey(a.target).localeCompare(targetKey(b.target)),
    ),
  );
}
