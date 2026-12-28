import { storyWithBeatLinks } from "./scene-links";
import { parseTrash } from "./trash";
/**
 * A story sketch held in one file a person can read and git can diff
 * (docs/rebuild/story-model.md, decision worldcrafter-2y4g), and the parser
 * and writer for it.
 *
 * Anything here may be unconnected, unanswered or contradictory: blank squares
 * are normal. The parser checks only that a file has the right shape and that
 * IDs are unique. Whether references resolve is a question for the commands
 * and queries, so a story with a dangling reference still loads.
 *
 * Actors and scenes are plain records here, not documents, and a scene has no
 * place in story time: `depicts` is its only link to events. The file is the
 * author's bible: a scene's prose is kept apart from it, and a scene record
 * says only what the scene does with the bible's records. In the app the
 * prose is the Plate document the scene's `documentId` names, and the bible
 * is stored record by record (`./store.ts`); the CLI keeps each scene's prose
 * in a file of its own (`proseFile` in `scripts/story.ts`).
 */

import { err, ok, Result } from "neverthrow";
import type { JsonValue } from "../storage/types";
import {
  type EventId,
  emptyTimeline,
  type Following,
  type Position,
  parseTimeline,
  type ScenePlacement,
  type Timeline,
} from "../time/timeline";
import {
  type Book,
  type Chapter,
  type LegacyScene,
  migrateContainers,
} from "./containers";
import { ERA_DIRECTIONS, type Era, type EraConfig } from "./eras";

import {
  ARTICLE_FIELDS,
  type ArticleMetadata,
  type AuthoredTimes,
  CRAFT_FIELDS,
  type CraftMetadata,
  FOLDER_FIELDS,
  type FolderMetadata,
  readMetadata,
  SCENE_FIELDS,
  type SceneMetadata,
  TIME_FIELDS,
} from "./metadata";
import { checkRef, type Ref, type RefKind } from "./ref";

export { REF_KINDS, type Ref, type RefKind } from "./ref";

export const STORY_VERSION = 2;

export type ActorKind = "person" | "organization";

/**
 * Where a World Wiki article sits and what holds its prose, shared by every
 * record that is an article: actors, objects and world entities. A record
 * can be sketched before it has prose, so `documentId` (the Plate document,
 * `StoredDocument.id`) is created on demand, as a scene's is. A record with
 * no `folderId` sits at the top of the Wiki. Both are absent from the file
 * when unset, so older files read the same.
 */
export type Article = {
  documentId?: string;
  folderId?: string;
} & ArticleMetadata &
  AuthoredTimes;

/** A person or organization, and its World Wiki article. */
export type Actor = {
  id: string;
  name: string;
  kind: ActorKind;
  notes: string;
} & Article;

export type DriveRelationType = "opposes" | "allies" | "competes";

/** Stored on one drive of the pair only. */
export type DriveRelation = { to: string; type: DriveRelationType };

/**
 * How a want ends or changes: met, given up, replaced by another want, or
 * turned into its opposite (another want, often against what it was allied
 * with). A drive with no turns is still live.
 */
export const DRIVE_TURN_HOWS = [
  "satisfied",
  "renounced",
  "replaced",
  "flipped",
] as const;

export type DriveTurnHow = (typeof DRIVE_TURN_HOWS)[number];

/**
 * One turn in a drive's life, at an event if it has one. `into` is the drive
 * that replaces it or that it flips into.
 */
export type DriveTurn = {
  how: DriveTurnHow;
  at?: EventId;
  into?: string;
  note: string;
};

/** An actor's want. A motive can come before its owner, so `actorId` may be null. */
export type Drive = {
  id: string;
  actorId: string | null;
  want: string;
  stakes: string;
  method: string;
  /** The events that created this drive. */
  origins: EventId[];
  relations: DriveRelation[];
  /**
   * Its life after it starts, in the order the turns happen. Left out of the
   * file when empty, so older files read the same.
   */
  turns: DriveTurn[];
};

/**
 * A thing that matters to the story: a knife, a letter, a hook. Scenes plant
 * it and pay it off; events can have it as a participant.
 */
export type StoryObject = { id: string; name: string; notes: string } & Article;

/**
 * The kinds of world entity that are neither actors nor objects: what the
 * World Wiki holds besides people, organizations and things.
 */
export const WORLD_ENTITY_KINDS = [
  "place",
  "culture",
  "magic_system",
  "technology",
  "natural_law",
  "species",
  "note",
] as const;

export type WorldEntityKind = (typeof WORLD_ENTITY_KINDS)[number];

/** Each world entity kind as a reader names it. */
export const WORLD_ENTITY_KIND_WORDS: Record<WorldEntityKind, string> = {
  place: "Place",
  culture: "Culture",
  magic_system: "Magic system",
  technology: "Technology",
  natural_law: "Natural law",
  species: "Species",
  note: "Note",
};

/**
 * A place, culture, magic system, technology, natural law, species or note:
 * a record any fact, event, question, scene, knowledge or talk topic can
 * name with an `entity` ref, and its World Wiki article.
 */
export type WorldEntity = {
  id: string;
  name: string;
  kind: WorldEntityKind;
  notes: string;
} & Article;

/**
 * A record folded into another (`reconcileArticles` in `./wiki.ts`): refs to
 * `from` that a talk topic, an agent session or another device still holds
 * resolve to `to` (`resolveRef`). `kind` is the kind of both.
 */
export type ArticleAlias = {
  kind: "actor" | "object" | "entity";
  from: string;
  to: string;
};

/**
 * A folder of the World Wiki. Folders nest: `parentId` is the folder it sits
 * in, or null at the top. `order` places it among its siblings, lowest
 * first; ties fall back to the ID. The commands never put a folder inside
 * itself, but two devices' moves can merge into a loop, or leave a parent
 * that was deleted, so a story holding either still loads: `wikiTree`
 * (`./wiki.ts`) shows such a folder at the top.
 */
export type WikiFolder = {
  id: string;
  name: string;
  parentId: string | null;
  order: number;
} & FolderMetadata &
  AuthoredTimes;

/** A count's value from an event on, with a note on why it is that. */
export type CountValue = { at: EventId; value: number; note: string };

/** Which way a count may move in story time, if the writer says. */
export const COUNT_DIRECTIONS = ["rises", "falls"] as const;
export type CountDirection = (typeof COUNT_DIRECTIONS)[number];

/**
 * A number that changes at events: hands aboard, days of food, oil left
 * in the lamp. Each value holds from its event until the next one in story
 * order. `total` is a fixed number it is out of, or `of` another count whose
 * value at the time is (a total that itself changes). `threshold` is a value
 * that matters, or more than half of the total. With `direction`, a value
 * that moves the other way is a contradiction.
 */
export type Count = {
  about?: Ref[];
  id: string;
  label: string;
  notes: string;
  total?: number;
  of?: string;
  threshold?: number | "more_than_half";
  direction?: CountDirection;
  /** One per event; their order in the file means nothing. */
  values: CountValue[];
};

/**
 * An actor, object or entity taking part in an event, with its part in it in words:
 * "did it", "witness", "the weapon". One per event and participant.
 */
export type Participant = { event: EventId; who: Ref; role: string };

/** A plain statement about the world. Unlike the app's facts, it doesn't change at events. */
export type Fact = { id: string; text: string; about: Ref[] };

/** What the reader is waiting for. */
export type ReaderQuestion = {
  id: string;
  question: string;
  opensAt?: string;
  answeredAt?: string;
};

/**
 * What a scene does with a record: tells the reader outright, lets the reader
 * infer it, or keeps it from the reader where the reader would expect it;
 * plants it, setting it up to matter later, or pays off what an earlier scene
 * planted. Any record can be planted: an object, a fact, a drive.
 */
export const SCENE_LINK_KINDS = [
  "reveals",
  "implies",
  "withholds",
  "plants",
  "paysOff",
] as const;

export type SceneLinkKind = (typeof SCENE_LINK_KINDS)[number];

/** Each link kind as a verb: `pays off`. */
export const SCENE_LINK_WORDS: Record<SceneLinkKind, string> = {
  reveals: "reveals",
  implies: "implies",
  withholds: "withholds",
  plants: "plants",
  paysOff: "pays off",
};

export type Scene = {
  id: string;
  title: string;
  /** The author's note on the scene, not its prose. */
  summary: string;
  actors: string[];
  /**
   * The actor whose eyes the scene is told through, if the writer says.
   * Absent from the file when unset, so older files read the same.
   */
  viewpoint?: string;
  /**
   * The Plate document that holds the scene's prose (`StoredDocument.id`),
   * once it has one. A scene can be sketched before any prose exists.
   * Absent from the file when unset, so older files read the same.
   */
  documentId?: string;
  /** Durable membership; only Story.scenes supplies telling order. */
  bookId?: string;
  chapterId?: string;
  depicts: EventId[];
  pressures: string[];
  /**
   * What the scene takes as established, or as told to the reader, before it
   * opens. It tells the reader nothing itself, so it is no `SceneLinkKind`.
   * Absent when empty: builds before the field existed refuse a scene with it.
   */
  reliesOn?: Ref[];
  /**
   * The IDs of the scene's beats in order (`beatsOfScene` reads them). One it
   * doesn't name, as after a sync, comes after those it does, by ID. Absent
   * when empty, for the same reason.
   */
  beats?: string[];
} & Record<SceneLinkKind, Ref[]> &
  SceneMetadata &
  AuthoredTimes;

/** The lists of what a scene links, which its beats can add to for a reader. */
type SceneLinks = "depicts" | "pressures" | SceneLinkKind | "reliesOn";

/**
 * A scene to read, whose links may have its beats' among them
 * (`./scene-links.ts`). It isn't a `Scene`, which is what commands are made
 * from, so its links can't be saved as the scene's own. A `Scene` will do
 * wherever this is asked for.
 */
export type SceneView = Readonly<Omit<Scene, SceneLinks>> & {
  readonly [K in Exclude<SceneLinks, "reliesOn">]: Readonly<Scene[K]>;
} & { readonly reliesOn?: readonly Ref[] };

/** A story to read, whose scenes may have their beats' links among theirs. */
export type StoryView = Omit<Story, "scenes"> & {
  readonly scenes: readonly SceneView[];
};

/** The lists of records a beat can name, as its scene can. */
export const BEAT_LINK_KINDS = [...SCENE_LINK_KINDS, "reliesOn"] as const;

export type BeatLinkKind = (typeof BEAT_LINK_KINDS)[number];

/**
 * One step of a scene. Its ID is unique in its scene, not in the world. Which
 * paragraphs belong to it is kept with the scene's document
 * (`app/passages-model.ts`), and its place in the scene in `Scene.beats`.
 * Beats written before this record existed are still in that document's
 * record, until the scene's beats are next changed (`./beats-migration.ts`).
 */
export type Beat = {
  id: string;
  sceneId: string;
  name: string;
  summary: string;
  purpose: string;
  /** What the reader learns, and what is held back. Absent when blank. */
  learns?: string;
  holdsBack?: string;
  /** Told out of its place in story time. */
  flashback?: boolean;
  /** Its prose changed since the beat was written. */
  outdated?: true;
  /** Each list is absent when empty. */
  depicts?: EventId[];
  pressures?: string[];
} & { [K in BeatLinkKind]?: Ref[] } & AuthoredTimes;

/**
 * A law of the world, written as a TypeScript function that lists where the
 * story breaks it. Its code can come from the model or from another device,
 * so it only ever runs in the browser's sandbox (`./rules.ts`).
 */
export type StoryRule = {
  id: string;
  name: string;
  description: string;
  /** Whether a check of the story runs it. */
  enabled: boolean;
  code: string;
  /** Absent when it has none. */
  tags?: string[];
} & AuthoredTimes;

/** The longest code a rule can have, which bounds the work of reading it. */
export const MAX_RULE_CODE = 50_000;

/** Every field of a beat that can be absent, in the order files have them. */
const BEAT_LISTS = ["depicts", "pressures", ...BEAT_LINK_KINDS] as const;

/** The beat with no field for what is blank, empty or false. */
export function trimBeat(beat: Beat): Beat {
  const next: Beat = { ...beat };
  if (!next.learns) delete next.learns;
  if (!next.holdsBack) delete next.holdsBack;
  if (!next.flashback) delete next.flashback;
  if (!next.outdated) delete next.outdated;
  for (const list of BEAT_LISTS) if (!next[list]?.length) delete next[list];
  return next;
}

/** The scene with these beats in order, and no field for none. */
export function withBeats<T extends { beats?: string[] }>(
  scene: T,
  beats: readonly string[],
): T {
  if (beats.length > 0) return { ...scene, beats: [...beats] };
  if (scene.beats === undefined) return scene;
  const { beats: _, ...rest } = scene;
  // Only an optional field is left out.
  return rest as T;
}

/**
 * The scene's beats in order: those `Scene.beats` names, then any other by
 * ID. A name with no beat, which a deletion on another device can leave, is
 * passed over.
 */
export function beatsOfScene(
  story: {
    readonly scenes: readonly Pick<Scene, "id" | "beats">[];
    readonly beats: readonly Beat[];
  },
  sceneId: string,
): Beat[] {
  const own = new Map(
    story.beats.flatMap((beat) =>
      beat.sceneId === sceneId ? [[beat.id, beat] as const] : [],
    ),
  );
  if (own.size === 0) return [];
  const listed = story.scenes.find(({ id }) => id === sceneId)?.beats ?? [];
  const ids = new Set([...listed, ...[...own.keys()].sort()]);
  return [...ids].flatMap((id) => own.get(id) ?? []);
}

/** The scene relying on `refs`, with no field for none. */
export function withReliesOn<T extends { reliesOn?: readonly Ref[] }>(
  scene: T,
  refs: Ref[],
): T {
  if (refs.length > 0) return { ...scene, reliesOn: refs };
  if (scene.reliesOn === undefined) return scene;
  const { reliesOn: _, ...rest } = scene;
  // Only an optional field is left out.
  return rest as T;
}

export type Candidate = {
  id: string;
  answer: string;
  touches: Ref[];
  /**
   * Why the author ruled it out, kept so the reasoning isn't lost. Absent
   * while it is still in the running or once chosen.
   */
  rejected?: string;
};

/**
 * An answer that was chosen and then replaced or withdrawn, oldest first.
 * `answer` is its text when it stopped being chosen, so the history reads the
 * same if the candidate is later changed or removed.
 */
export type SupersededAnswer = {
  /** The candidate's ID. */
  candidate: string;
  answer: string;
  /** The candidate chosen in its place; absent if the question was unanswered. */
  by?: string;
};

/**
 * What the story's makers haven't decided, unlike a reader question. With
 * `conflict`, it records a contradiction someone noticed.
 */
export type OpenQuestion = {
  id: string;
  question: string;
  about: Ref[];
  /** IDs are unique within this question. */
  candidates: Candidate[];
  /** The chosen candidate's ID. */
  answer?: string;
  conflict: boolean;
  /**
   * Why the author leaves it open for the reader on purpose: the story never
   * answers it, whether or not the author has. Absent when not.
   */
  leftOpen?: string;
  /** Absent when empty, so files written before the field existed read the same. */
  superseded?: SupersededAnswer[];
};

/**
 * Where an open question stands. Undecided is an author task; the others are
 * normal places for a question to rest, and most of a story's questions may
 * never be revealed.
 *
 * - `undecided`: no candidate chosen.
 * - `decided`: answered, and no scene reveals the answer yet.
 * - `left_open`: marked to stay open for the reader, answered or not, and no
 *   scene reveals it.
 * - `revealed`: answered, and `scene` is the first scene in telling order
 *   that reveals the question or its chosen candidate.
 */
export type QuestionState =
  | { state: "undecided" }
  | { state: "decided" }
  | { state: "left_open"; reason: string }
  | { state: "revealed"; scene: string };

export function questionState(
  story: StoryView,
  q: OpenQuestion,
): QuestionState {
  story = storyWithBeatLinks(story);
  if (isAnswered(q)) {
    const revealing = story.scenes.find((scene) =>
      scene.reveals.some(
        (ref) =>
          (ref.kind === "openQuestion" && ref.id === q.id) ||
          (ref.kind === "candidate" &&
            ref.questionId === q.id &&
            ref.id === q.answer),
      ),
    );
    if (revealing !== undefined) {
      return { state: "revealed", scene: revealing.id };
    }
  }
  if (q.leftOpen !== undefined) {
    return { state: "left_open", reason: q.leftOpen };
  }
  return isAnswered(q) ? { state: "decided" } : { state: "undecided" };
}

/**
 * One event happened because of another. Stored on the story, not the
 * timeline, since it says why and not when; whether the cause still comes
 * first is for `storyContradictions`.
 */
export type Cause = { cause: EventId; effect: EventId };

/**
 * One account of an event, as `by` tell it, held beside the others and the
 * event's own summary, which is what really happened. An account can be true,
 * partial or a lie; what someone believes is a `Knowledge` record.
 */
export type Version = {
  id: string;
  event: EventId;
  text: string;
  /** The actors who tell it. */
  by: string[];
};

export const KNOWLEDGE_HOWS = ["knows", "believes"] as const;

export type KnowledgeHow = (typeof KNOWLEDGE_HOWS)[number];

/**
 * What one actor knows or believes, in story time: `what` is any record (a
 * fact, a version of an event, an event, a candidate answer) and `since` and
 * `until` are the events it holds from and to, absent when it always has or
 * never stops. Time is told by events, so a finer timeline needs no change
 * here. A scene tells the reader this by revealing the record.
 */
export type Knowledge = {
  id: string;
  actor: string;
  how: KnowledgeHow;
  what: Ref;
  since?: EventId;
  until?: EventId;
};

/**
 * An actor's membership of a group actor in story time: `since` and `until`
 * are the events it holds from and to, absent when it always has or never
 * stops, as with `Knowledge`. Someone who leaves and rejoins has two.
 */
export type Membership = {
  id: string;
  member: string;
  group: string;
  since?: EventId;
  until?: EventId;
};

/** The kinds of gap `storyGaps` reports (`./gaps.ts`). */
export const GAP_KINDS = [
  "drive_without_actor",
  "drive_without_origin",
  "drive_unopposed",
  "scene_without_pressure",
  "drive_without_scene",
  "no_reader_question",
  "reader_question_never_opens",
  "open_question_without_candidates",
  "open_question_one_candidate",
] as const;

export type GapKind = (typeof GAP_KINDS)[number];

/**
 * Gap kinds `storyGaps` no longer reports. A deliberate mark of one in an old
 * file has nothing left to silence, so it is dropped on load. A person with
 * no drive is no gap: reporting it pushed sessions to delete minor characters.
 * Nor is a fact linked to nothing: listing each one pushed a writer to link
 * every world fact just to clear the list (Round 1 reading, issue 4). Nor is an
 * event linked to nothing: a scene that depicts it links it, so the gap could
 * only ever be raised about what happened off the page, which is most of a
 * world's past (mission worldcrafter-4jvf).
 */
const RETIRED_GAP_KINDS: readonly string[] = [
  "reader_question_never_answered",
  "person_without_drive",
  "fact_unconnected",
  "event_unreferenced",
];

/** The kind of record each gap is about, or null for the whole story. */
export const GAP_SUBJECTS: Record<GapKind, RefKind | null> = {
  drive_without_actor: "drive",
  drive_without_origin: "drive",
  drive_unopposed: "drive",
  scene_without_pressure: "scene",
  drive_without_scene: "drive",
  no_reader_question: null,
  reader_question_never_opens: "readerQuestion",
  open_question_without_candidates: "openQuestion",
  open_question_one_candidate: "openQuestion",
};

/**
 * A gap the team has judged fine, such as a drive that comes from temperament
 * and no event, so `storyGaps` doesn't list it. `ref` is the record the gap is
 * about, or null for a gap about the whole story.
 */
export type DeliberateGap = { gap: GapKind; ref: Ref | null; reason: string };

export interface Relationship {
  readonly id: string;
  readonly from: Ref;
  readonly to: Ref;
  readonly kind: string;
  readonly inverseKind?: string;
  readonly note: string;
  readonly since?: EventId;
  readonly until?: EventId;
}

export const normalizeRelationshipKind = (kind: string) =>
  kind.trim().replace(/\s+/g, " ").toLowerCase();

export function normalizedRelationship(tie: Relationship): Relationship {
  return {
    ...tie,
    kind: normalizeRelationshipKind(tie.kind),
    ...(tie.inverseKind === undefined
      ? {}
      : { inverseKind: normalizeRelationshipKind(tie.inverseKind) }),
  };
}

export const RESERVED_STATE_ATTRIBUTES = [
  "location",
  "heldBy",
  "status",
] as const;

export function normalizeStateAttribute(attribute: string): string {
  const key = attribute
    .replace(/[\s_-]+/g, " ")
    .trim()
    .toLowerCase();
  if (key === "held by" || key === "heldby") return "heldBy";
  return key === "loc" ? "location" : key;
}

export interface EntityState {
  readonly id: string;
  readonly subject: Ref;
  readonly attribute: string;
  /** Omitted for a starting value. An event may itself be called "baseline". */
  readonly event?: EventId;
  readonly value: Ref | string;
  readonly note?: string;
}

export interface Etude {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly scope: "world" | "story";
  readonly since?: EventId;
  readonly until?: EventId;
  readonly outcome?: "resolved" | "abandoned";
  /**
   * What happens next if nobody steps in. Absent when unset: builds before
   * the field existed refuse an Etude with it.
   */
  readonly trajectory?: string;
}

export interface EtudeLink {
  readonly etudeId: string;
  readonly target: Ref;
}

export const etudeTarget = (ref: Ref) =>
  [
    "event",
    "scene",
    "actor",
    "entity",
    "object",
    "drive",
    "openQuestion",
  ].includes(ref.kind);

// Candidate IDs are local to their question.
export const refParts = (ref: Ref): string[] =>
  ref.kind === "candidate"
    ? [ref.kind, ref.questionId, ref.id]
    : ref.kind === "beat"
      ? [ref.kind, ref.sceneId, ref.id]
      : [ref.kind, ref.id];

/** What a ref's ID is unique in, when that isn't the world. */
export const refOwner = (ref: Ref): string =>
  ref.kind === "candidate"
    ? ref.questionId
    : ref.kind === "beat"
      ? ref.sceneId
      : "";

export type BeatRef = Extract<Ref, { kind: "beat" }>;

export const beatNamed = (
  story: Pick<Story, "beats">,
  { sceneId, id }: Pick<BeatRef, "sceneId" | "id">,
): Beat | undefined =>
  story.beats.find((beat) => beat.sceneId === sceneId && beat.id === id);

/** Whether two refs name one record. */
export const sameRef = (a: Ref, b: Ref): boolean =>
  a.kind === b.kind && a.id === b.id && refOwner(a) === refOwner(b);

export const ENTITY_STATE_KEY = ({
  subject,
  attribute,
  event,
}: Pick<EntityState, "subject" | "attribute" | "event">) => [
  ...refParts(subject),
  normalizeStateAttribute(attribute),
  ...(event === undefined ? ["baseline"] : ["event", event]),
];

export const ETUDE_LINK_KEY = ({ etudeId, target }: EtudeLink) => [
  etudeId,
  ...refParts(target),
];

export type Story = {
  /** Recoverable removal markers; all canonical records remain in place. */
  trash?: import("./trash").TrashTarget[];
  version: typeof STORY_VERSION;
  premise: string;
  /** Separate owner record; absent until the first edit. */
  scratchpad?: { documentId: "demiurge:world-scratchpad" };
  /** The world's named eras (`./eras.ts`); absent until it has one. */
  eraConfig?: EraConfig;
  actors: Actor[];
  drives: Drive[];
  facts: Fact[];
  readerQuestions: ReaderQuestion[];
  /** In telling order. */
  scenes: Scene[];
  /** Left out of the file when empty, as `causes` is. */
  beats: Beat[];
  /** Left out of the file when empty, as `causes` is. */
  rules: StoryRule[];
  books: Book[];
  chapters: Chapter[];
  openQuestions: OpenQuestion[];
  /** Left out of the file when empty, so older files read the same. */
  causes: Cause[];
  /** Left out of the file when empty, as `causes` is. */
  deliberateGaps: DeliberateGap[];
  /** Left out of the file when empty, as `causes` is. */
  versions: Version[];
  /** Left out of the file when empty, as `causes` is. */
  knowledge: Knowledge[];
  /** Left out of the file when empty, as `causes` is. */
  objects: StoryObject[];
  /** Left out of the file when empty, as `causes` is. */
  participants: Participant[];
  /** Left out of the file when empty, as `causes` is. */
  counts: Count[];
  /** Left out of the file when empty, as `causes` is. */
  relationships: Relationship[];
  entityStates: EntityState[];
  etudes: Etude[];
  etudeLinks: EtudeLink[];
  memberships: Membership[];
  /** Left out of the file when empty, as `causes` is. */
  entities: WorldEntity[];
  /** Left out of the file when empty, as `causes` is. */
  folders: WikiFolder[];
  /**
   * Whether the starter folders were ever created (`./wiki.ts`), so deleting
   * them doesn't bring them back. Left out of the file when false.
   */
  wikiSeeded: boolean;
  /**
   * The documents whose legacy world entry (`WorldEntry`) has been made a
   * record here, so a record the writer later removes isn't made again.
   * Left out of the file when empty.
   */
  migratedEntries: string[];
  /** Left out of the file when empty, as `causes` is. */
  aliases: ArticleAlias[];
  timeline: Timeline;
} & CraftMetadata &
  AuthoredTimes;

const has = (items: readonly { id: string }[], id: string) =>
  items.some((item) => item.id === id);

/** Whether the record `ref` names is in the story. */
export function refExists(story: StoryView, ref: Ref): boolean {
  switch (ref.kind) {
    case "actor":
      return has(story.actors, ref.id);
    case "drive":
      return has(story.drives, ref.id);
    case "fact":
      return has(story.facts, ref.id);
    case "readerQuestion":
      return has(story.readerQuestions, ref.id);
    case "event":
      return has(story.timeline.events, ref.id);
    case "scene":
      return has(story.scenes, ref.id);
    case "openQuestion":
      return has(story.openQuestions, ref.id);
    case "version":
      return has(story.versions, ref.id);
    case "knowledge":
      return has(story.knowledge, ref.id);
    case "object":
      return has(story.objects, ref.id);
    case "entity":
      return has(story.entities, ref.id);
    case "count":
      return has(story.counts, ref.id);
    case "rule":
      return has(story.rules, ref.id);
    case "candidate": {
      const { questionId, id } = ref;
      const question = story.openQuestions.find((q) => q.id === questionId);
      return question !== undefined && has(question.candidates, id);
    }
    case "beat":
      return beatNamed(story, ref) !== undefined;
  }
}

/**
 * The record `ref` names, following aliases of folded records while the
 * record it names is gone. A ref that names a record, or no alias, is
 * returned as it is.
 */
export function resolveRef(story: StoryView, ref: Ref): Ref {
  let at = ref;
  const seen = new Set<string>();
  while (
    !refExists(story, at) &&
    at.kind !== "candidate" &&
    at.kind !== "beat"
  ) {
    const { kind, id } = at;
    const alias = story.aliases.find((a) => a.kind === kind && a.from === id);
    if (alias === undefined || seen.has(id)) return at;
    seen.add(id);
    at = { kind, id: alias.to };
  }
  return at;
}

/** Whether the question has a chosen candidate that still exists. */
export function isAnswered(question: OpenQuestion): boolean {
  return question.candidates.some(({ id }) => id === question.answer);
}

/** `drive shut`, or `candidate cargo of open question why`. */
export function describeRef(ref: Ref): string {
  return ref.kind === "candidate"
    ? `candidate ${ref.id} of open question ${ref.questionId}`
    : ref.kind === "beat"
      ? `beat ${ref.id} of scene ${ref.sceneId}`
      : `${ref.kind} ${ref.id}`;
}

export function newStory(premise: string, now?: number): Story {
  return {
    version: STORY_VERSION,
    ...(now === undefined ? {} : { createdAt: now }),
    premise,
    actors: [],
    drives: [],
    facts: [],
    readerQuestions: [],
    scenes: [],
    beats: [],
    rules: [],
    books: [],
    chapters: [],
    openQuestions: [],
    causes: [],
    deliberateGaps: [],
    versions: [],
    knowledge: [],
    objects: [],
    participants: [],
    relationships: [],
    entityStates: [],
    etudes: [],
    etudeLinks: [],
    memberships: [],
    counts: [],
    entities: [],
    folders: [],
    wikiSeeded: false,
    migratedEntries: [],
    aliases: [],
    timeline: emptyTimeline,
  };
}

export type StoryError =
  | { kind: "not_json"; message: string }
  | { kind: "invalid_story"; message: string }
  /** A command refused (`./commands.ts`): `command` is its type. */
  | {
      kind:
        | "unknown_id"
        | "duplicate_id"
        | "self_relation"
        | "relation_exists"
        | "invalid_command";
      command: string;
      message: string;
    };

type Check<T> = Result<T, string>;
type JsonRecord = { [key: string]: JsonValue };

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function checkString(value: unknown, at: string): Check<string> {
  return typeof value === "string" ? ok(value) : err(`${at} must be a string`);
}

function checkOptionalString(
  value: unknown,
  at: string,
): Check<string | undefined> {
  return value === undefined ? ok(undefined) : checkString(value, at);
}

function checkStrings(value: unknown, at: string): Check<string[]> {
  return Array.isArray(value) && value.every((item) => typeof item === "string")
    ? ok(value)
    : err(`${at} must be a list of strings`);
}

function checkOneOf<T extends string>(
  value: unknown,
  options: readonly T[],
  at: string,
): Check<T> {
  const found = options.find((option) => option === value);
  return found === undefined
    ? err(`${at} must be one of ${options.join(", ")}`)
    : ok(found);
}

function checkRecords<T>(
  value: unknown,
  at: string,
  item: (v: JsonRecord, at: string) => Check<T>,
): Check<T[]> {
  if (!Array.isArray(value)) return err(`${at} must be a list`);
  const items: T[] = [];
  for (const [i, v] of value.entries()) {
    const itemAt = `${at}[${i}]`;
    if (!isRecord(v)) return err(`${itemAt} must be an object`);
    const checked = item(v, itemAt);
    if (checked.isErr()) return err(checked.error);
    items.push(checked.value);
  }
  return ok(items);
}

/** Like `checkRecords`, for records with IDs, which must be unique in the list. */
function checkIdentified<T extends { id: string }>(
  value: unknown,
  at: string,
  item: (v: JsonRecord, at: string) => Check<T>,
): Check<T[]> {
  return checkRecords(value, at, item).andThen((items) => {
    const seen = new Set<string>();
    for (const { id } of items) {
      if (seen.has(id)) return err(`${at} has duplicate id ${id}`);
      seen.add(id);
    }
    return ok(items);
  });
}

/**
 * Refuses a key this file format doesn't have. Writing a story back drops what
 * the parser doesn't keep, so a misspelled optional key would silently lose
 * data. Apart from event keys, the timeline's records are parsed as the app
 * parses them.
 */
function checkKeys(
  v: JsonRecord,
  at: string,
  keys: readonly string[],
): Check<JsonRecord> {
  const unknown = Object.keys(v).find((key) => !keys.includes(key));
  return unknown === undefined
    ? ok(v)
    : err(`${at}.${unknown} is not a known field`);
}

const ARTICLE_KEYS = [
  "documentId",
  "folderId",
  ...Object.keys(ARTICLE_FIELDS),
  ...Object.keys(TIME_FIELDS),
] as const;

function checkArticle(v: JsonRecord, at: string): Check<Article> {
  return Result.combine([
    checkOptionalString(v.documentId, `${at}.documentId`),
    checkOptionalString(v.folderId, `${at}.folderId`),
    readMetadata<ArticleMetadata & AuthoredTimes>(v, at, {
      ...ARTICLE_FIELDS,
      ...TIME_FIELDS,
    }),
  ]).map(([documentId, folderId, metadata]) => ({
    ...metadata,
    ...(documentId === undefined ? {} : { documentId }),
    ...(folderId === undefined ? {} : { folderId }),
  }));
}

function checkActor(v: JsonRecord, at: string): Check<Actor> {
  const known = checkKeys(v, at, [
    "id",
    "name",
    "kind",
    "notes",
    ...ARTICLE_KEYS,
  ]);
  if (known.isErr()) return err(known.error);
  return Result.combine([
    checkString(v.id, `${at}.id`),
    checkString(v.name, `${at}.name`),
    checkOneOf(v.kind, ["person", "organization"] as const, `${at}.kind`),
    checkString(v.notes, `${at}.notes`),
    checkArticle(v, at),
  ]).map(([id, name, kind, notes, article]) => ({
    id,
    name,
    kind,
    notes,
    ...article,
  }));
}

function checkEntity(v: JsonRecord, at: string): Check<WorldEntity> {
  const known = checkKeys(v, at, [
    "id",
    "name",
    "kind",
    "notes",
    ...ARTICLE_KEYS,
  ]);
  if (known.isErr()) return err(known.error);
  return Result.combine([
    checkString(v.id, `${at}.id`),
    checkString(v.name, `${at}.name`),
    checkOneOf(v.kind, WORLD_ENTITY_KINDS, `${at}.kind`),
    checkString(v.notes, `${at}.notes`),
    checkArticle(v, at),
  ]).map(([id, name, kind, notes, article]) => ({
    id,
    name,
    kind,
    notes,
    ...article,
  }));
}

function checkContainer(
  v: JsonRecord,
  at: string,
  chapter: boolean,
): Check<Chapter> {
  const fields = chapter ? TIME_FIELDS : { ...CRAFT_FIELDS, ...TIME_FIELDS };
  const known = checkKeys(v, at, [
    "id",
    "title",
    "synopsis",
    "notes",
    "status",
    "wordTarget",
    "beforeSceneId",
    "order",
    ...(chapter ? ["bookId"] : []),
    ...Object.keys(fields),
  ]);
  if (known.isErr()) return err(known.error);
  return Result.combine([
    checkString(v.id, `${at}.id`),
    checkString(v.title, `${at}.title`),
    checkString(v.synopsis, `${at}.synopsis`),
    checkString(v.notes, `${at}.notes`),
    readMetadata<CraftMetadata & AuthoredTimes>(v, at, fields),
    checkNumber(v.order, `${at}.order`),
    checkOptionalString(v.status, `${at}.status`),
    checkOptionalString(v.beforeSceneId, `${at}.beforeSceneId`),
    checkOptionalString(v.bookId, `${at}.bookId`),
    v.wordTarget === undefined
      ? ok(undefined)
      : checkNumber(v.wordTarget, `${at}.wordTarget`).andThen((n) =>
          n >= 0 && Number.isInteger(n)
            ? ok(n)
            : err(`${at}.wordTarget must be a nonnegative integer`),
        ),
  ]).map(
    ([
      id,
      title,
      synopsis,
      notes,
      metadata,
      order,
      status,
      beforeSceneId,
      bookId,
      wordTarget,
    ]) => ({
      id,
      title,
      synopsis,
      notes,
      ...metadata,
      order,
      ...(status === undefined ? {} : { status }),
      ...(beforeSceneId === undefined ? {} : { beforeSceneId }),
      ...(bookId === undefined ? {} : { bookId }),
      ...(wordTarget === undefined ? {} : { wordTarget }),
    }),
  );
}

function checkFolder(v: JsonRecord, at: string): Check<WikiFolder> {
  const known = checkKeys(v, at, [
    "id",
    "name",
    "parentId",
    "order",
    ...Object.keys(FOLDER_FIELDS),
    ...Object.keys(TIME_FIELDS),
  ]);
  if (known.isErr()) return err(known.error);
  const parentId: Check<string | null> =
    v.parentId === null ? ok(null) : checkString(v.parentId, `${at}.parentId`);
  return Result.combine([
    checkString(v.id, `${at}.id`),
    checkString(v.name, `${at}.name`),
    parentId,
    checkNumber(v.order, `${at}.order`),
    readMetadata<FolderMetadata & AuthoredTimes>(v, at, {
      ...FOLDER_FIELDS,
      ...TIME_FIELDS,
    }),
  ]).map(([id, name, parentId, order, metadata]) => ({
    id,
    name,
    parentId,
    order,
    ...metadata,
  }));
}

const ALIAS_KINDS = ["actor", "object", "entity"] as const;

function checkAlias(v: JsonRecord, at: string): Check<ArticleAlias> {
  const known = checkKeys(v, at, ["kind", "from", "to"]);
  if (known.isErr()) return err(known.error);
  return Result.combine([
    checkOneOf(v.kind, ALIAS_KINDS, `${at}.kind`),
    checkString(v.from, `${at}.from`),
    checkString(v.to, `${at}.to`),
  ]).map(([kind, from, to]) => ({ kind, from, to }));
}

const ALIAS_KEY = ({ kind, from }: ArticleAlias) => [kind, from];

/** One alias per record folded away. */
function checkAliases(value: unknown): Check<ArticleAlias[]> {
  if (value === undefined) return ok([]);
  return checkRecords(value, "aliases", checkAlias).andThen((aliases) => {
    const seen = new Set<string>();
    for (const alias of aliases) {
      const key = JSON.stringify(ALIAS_KEY(alias));
      if (seen.has(key)) return err(`aliases has duplicate ${key}`);
      seen.add(key);
    }
    return ok(aliases);
  });
}

function checkMigratedEntries(value: unknown): Check<string[]> {
  if (value === undefined) return ok([]);
  return checkStrings(value, "migratedEntries").andThen((ids) =>
    new Set(ids).size === ids.length
      ? ok(ids)
      : err("migratedEntries has a duplicate document ID"),
  );
}

function checkDriveRelation(v: JsonRecord, at: string): Check<DriveRelation> {
  const known = checkKeys(v, at, ["to", "type"]);
  if (known.isErr()) return err(known.error);
  return Result.combine([
    checkString(v.to, `${at}.to`),
    checkOneOf(
      v.type,
      ["opposes", "allies", "competes"] as const,
      `${at}.type`,
    ),
  ]).map(([to, type]) => ({ to, type }));
}

function checkDrive(v: JsonRecord, at: string): Check<Drive> {
  const known = checkKeys(v, at, [
    "id",
    "actorId",
    "want",
    "stakes",
    "method",
    "origins",
    "relations",
    "turns",
  ]);
  if (known.isErr()) return err(known.error);
  const actorId: Check<string | null> =
    v.actorId === null ? ok(null) : checkString(v.actorId, `${at}.actorId`);
  return Result.combine([
    checkString(v.id, `${at}.id`),
    actorId,
    checkString(v.want, `${at}.want`),
    checkString(v.stakes, `${at}.stakes`),
    checkString(v.method, `${at}.method`),
    checkStrings(v.origins, `${at}.origins`),
    checkRecords(v.relations, `${at}.relations`, checkDriveRelation),
    v.turns === undefined
      ? ok([])
      : checkRecords(v.turns, `${at}.turns`, checkDriveTurn),
  ]).map(([id, actorId, want, stakes, method, origins, relations, turns]) => ({
    id,
    actorId,
    want,
    stakes,
    method,
    origins,
    relations,
    turns,
  }));
}

function checkDriveTurn(v: JsonRecord, at: string): Check<DriveTurn> {
  const known = checkKeys(v, at, ["how", "at", "into", "note"]);
  if (known.isErr()) return err(known.error);
  return Result.combine([
    checkOneOf(v.how, DRIVE_TURN_HOWS, `${at}.how`),
    checkOptionalString(v.at, `${at}.at`),
    checkOptionalString(v.into, `${at}.into`),
    checkString(v.note, `${at}.note`),
  ]).map(([how, when, into, note]) => ({
    how,
    ...(when === undefined ? {} : { at: when }),
    ...(into === undefined ? {} : { into }),
    note,
  }));
}

function checkObject(v: JsonRecord, at: string): Check<StoryObject> {
  const known = checkKeys(v, at, ["id", "name", "notes", ...ARTICLE_KEYS]);
  if (known.isErr()) return err(known.error);
  return Result.combine([
    checkString(v.id, `${at}.id`),
    checkString(v.name, `${at}.name`),
    checkString(v.notes, `${at}.notes`),
    checkArticle(v, at),
  ]).map(([id, name, notes, article]) => ({ id, name, notes, ...article }));
}

function checkParticipant(v: JsonRecord, at: string): Check<Participant> {
  const known = checkKeys(v, at, ["event", "who", "role"]);
  if (known.isErr()) return err(known.error);
  const who: Check<Ref> = isRecord(v.who)
    ? checkRef(v.who, `${at}.who`)
    : err(`${at}.who must be a ref`);
  return Result.combine([
    checkString(v.event, `${at}.event`),
    who,
    checkString(v.role, `${at}.role`),
  ]).map(([event, who, role]) => ({ event, who, role }));
}

/** One participant per event and record, so the file's text doesn't depend on the edit. */
function checkNumber(value: unknown, at: string): Check<number> {
  return typeof value === "number" && Number.isFinite(value)
    ? ok(value)
    : err(`${at} must be a number`);
}

function checkCountValue(v: JsonRecord, at: string): Check<CountValue> {
  const known = checkKeys(v, at, ["at", "value", "note"]);
  if (known.isErr()) return err(known.error);
  return Result.combine([
    checkString(v.at, `${at}.at`),
    checkNumber(v.value, `${at}.value`),
    checkString(v.note, `${at}.note`),
  ]).map(([when, value, note]) => ({ at: when, value, note }));
}

function checkCount(v: JsonRecord, at: string): Check<Count> {
  const known = checkKeys(v, at, [
    "id",
    "label",
    "notes",
    "total",
    "of",
    "threshold",
    "direction",
    "about",
    "values",
  ]);
  if (known.isErr()) return err(known.error);
  const threshold: Check<Count["threshold"]> =
    v.threshold === undefined || v.threshold === "more_than_half"
      ? ok(v.threshold)
      : checkNumber(v.threshold, `${at}.threshold`);
  return Result.combine([
    checkString(v.id, `${at}.id`),
    checkString(v.label, `${at}.label`),
    checkString(v.notes, `${at}.notes`),
    v.total === undefined ? ok(undefined) : checkNumber(v.total, `${at}.total`),
    checkOptionalString(v.of, `${at}.of`),
    threshold,
    v.direction === undefined
      ? ok(undefined)
      : checkOneOf(v.direction, COUNT_DIRECTIONS, `${at}.direction`),
    v.about === undefined
      ? ok(undefined)
      : checkRecords(v.about, `${at}.about`, checkRef),
    checkRecords(v.values, `${at}.values`, checkCountValue),
  ]).andThen(
    ([id, label, notes, total, of, threshold, direction, about, values]) => {
      if (total !== undefined && of !== undefined) {
        return err(`${at} has both total and of`);
      }
      if (new Set(values.map((x) => x.at)).size !== values.length) {
        return err(`${at}.values has two values at one event`);
      }
      return ok({
        id,
        label,
        notes,
        ...(about === undefined ? {} : { about }),
        ...(total === undefined ? {} : { total }),
        ...(of === undefined ? {} : { of }),
        ...(threshold === undefined ? {} : { threshold }),
        ...(direction === undefined ? {} : { direction }),
        values,
      });
    },
  );
}

function checkFact(v: JsonRecord, at: string): Check<Fact> {
  const known = checkKeys(v, at, ["id", "text", "about"]);
  if (known.isErr()) return err(known.error);
  return Result.combine([
    checkString(v.id, `${at}.id`),
    checkString(v.text, `${at}.text`),
    checkRecords(v.about, `${at}.about`, checkRef),
  ]).map(([id, text, about]) => ({ id, text, about }));
}

function checkReaderQuestion(v: JsonRecord, at: string): Check<ReaderQuestion> {
  const known = checkKeys(v, at, ["id", "question", "opensAt", "answeredAt"]);
  if (known.isErr()) return err(known.error);
  return Result.combine([
    checkString(v.id, `${at}.id`),
    checkString(v.question, `${at}.question`),
    checkOptionalString(v.opensAt, `${at}.opensAt`),
    checkOptionalString(v.answeredAt, `${at}.answeredAt`),
  ]).map(([id, question, opensAt, answeredAt]) => ({
    id,
    question,
    ...(opensAt === undefined ? {} : { opensAt }),
    ...(answeredAt === undefined ? {} : { answeredAt }),
  }));
}

/** Absent when empty, so files written before scene links read the same. */
const checkSceneLinks = (value: unknown, at: string): Check<Ref[]> =>
  value === undefined ? ok([]) : checkRecords(value, at, checkRef);

function checkScene(v: JsonRecord, at: string): Check<LegacyScene> {
  const known = checkKeys(v, at, [
    "id",
    "title",
    "summary",
    "actors",
    "depicts",
    "pressures",
    "viewpoint",
    "documentId",
    "book",
    "chapter",
    "bookId",
    "chapterId",
    "reliesOn",
    "beats",
    ...SCENE_LINK_KINDS,
    ...Object.keys(SCENE_FIELDS),
    ...Object.keys(TIME_FIELDS),
  ]);
  if (known.isErr()) return err(known.error);
  return Result.combine([
    checkString(v.id, `${at}.id`),
    checkString(v.title, `${at}.title`),
    checkString(v.summary, `${at}.summary`),
    checkStrings(v.actors, `${at}.actors`),
    checkStrings(v.depicts, `${at}.depicts`),
    checkStrings(v.pressures, `${at}.pressures`),
    checkSceneLinks(v.reveals, `${at}.reveals`),
    checkSceneLinks(v.implies, `${at}.implies`),
    checkSceneLinks(v.withholds, `${at}.withholds`),
    checkSceneLinks(v.plants, `${at}.plants`),
    checkSceneLinks(v.paysOff, `${at}.paysOff`),
    checkOptionalString(v.viewpoint, `${at}.viewpoint`),
    checkOptionalString(v.documentId, `${at}.documentId`),
    checkOptionalString(v.book, `${at}.book`),
    checkOptionalString(v.chapter, `${at}.chapter`),
    checkOptionalString(v.bookId, `${at}.bookId`),
    checkOptionalString(v.chapterId, `${at}.chapterId`),
    v.reliesOn === undefined
      ? ok(undefined)
      : checkRecords(v.reliesOn, `${at}.reliesOn`, checkRef),
    v.beats === undefined
      ? ok(undefined)
      : checkStrings(v.beats, `${at}.beats`),
    readMetadata<SceneMetadata & AuthoredTimes>(v, at, {
      ...SCENE_FIELDS,
      ...TIME_FIELDS,
    }),
  ]).map(
    ([
      id,
      title,
      summary,
      actors,
      depicts,
      pressures,
      reveals,
      implies,
      withholds,
      plants,
      paysOff,
      viewpoint,
      documentId,
      book,
      chapter,
      bookId,
      chapterId,
      reliesOn,
      beats,
      metadata,
    ]) => ({
      ...metadata,
      id,
      title,
      summary,
      actors,
      ...(viewpoint === undefined ? {} : { viewpoint }),
      ...(documentId === undefined ? {} : { documentId }),
      ...(book === undefined ? {} : { book }),
      ...(chapter === undefined ? {} : { chapter }),
      ...(bookId === undefined ? {} : { bookId }),
      ...(chapterId === undefined ? {} : { chapterId }),
      depicts,
      pressures,
      reveals,
      implies,
      withholds,
      plants,
      paysOff,
      ...(reliesOn === undefined ? {} : { reliesOn }),
      ...(beats === undefined ? {} : { beats }),
    }),
  );
}

// Its scene may be gone, or not have arrived yet: a sync can bring the rows
// apart, so an orphan loads.
function checkBeat(v: JsonRecord, at: string): Check<Beat> {
  const known = checkKeys(v, at, [
    "id",
    "sceneId",
    "name",
    "summary",
    "purpose",
    "learns",
    "holdsBack",
    "flashback",
    "outdated",
    ...BEAT_LISTS,
    ...Object.keys(TIME_FIELDS),
  ]);
  if (known.isErr()) return err(known.error);
  if (v.flashback !== undefined && typeof v.flashback !== "boolean")
    return err(`${at}.flashback must be true or false`);
  if (v.outdated !== undefined && v.outdated !== true)
    return err(`${at}.outdated must be true or absent`);
  const lists: Pick<Beat, (typeof BEAT_LISTS)[number]> = {};
  for (const list of ["depicts", "pressures"] as const) {
    if (v[list] === undefined) continue;
    const ids = checkStrings(v[list], `${at}.${list}`);
    if (ids.isErr()) return err(ids.error);
    lists[list] = ids.value;
  }
  for (const list of BEAT_LINK_KINDS) {
    if (v[list] === undefined) continue;
    const refs = checkRecords(v[list], `${at}.${list}`, checkRef);
    if (refs.isErr()) return err(refs.error);
    lists[list] = refs.value;
  }
  const { flashback } = v;
  return Result.combine([
    checkString(v.id, `${at}.id`),
    checkString(v.sceneId, `${at}.sceneId`),
    checkString(v.name, `${at}.name`),
    checkString(v.summary, `${at}.summary`),
    checkString(v.purpose, `${at}.purpose`),
    checkOptionalString(v.learns, `${at}.learns`),
    checkOptionalString(v.holdsBack, `${at}.holdsBack`),
    readMetadata<AuthoredTimes>(v, at, TIME_FIELDS),
  ]).map(([id, sceneId, name, summary, purpose, learns, holdsBack, times]) => ({
    ...times,
    id,
    sceneId,
    name,
    summary,
    purpose,
    ...(learns === undefined ? {} : { learns }),
    ...(holdsBack === undefined ? {} : { holdsBack }),
    ...(typeof flashback === "boolean" ? { flashback } : {}),
    ...(v.outdated === true ? { outdated: true as const } : {}),
    ...lists,
  }));
}

/** A stored beat; why not, for data that isn't one. */
export const parseBeat = (value: unknown): Result<Beat, string> =>
  isRecord(value) ? checkBeat(value, "beat") : err("beat must be an object");

export const BEAT_KEY = ({ sceneId, id }: Pick<Beat, "sceneId" | "id">) => [
  sceneId,
  id,
];

function checkRule(v: JsonRecord, at: string): Check<StoryRule> {
  const known = checkKeys(v, at, [
    "id",
    "name",
    "description",
    "enabled",
    "code",
    "tags",
    ...Object.keys(TIME_FIELDS),
  ]);
  if (known.isErr()) return err(known.error);
  const { enabled, code: written } = v;
  if (typeof enabled !== "boolean")
    return err(`${at}.enabled must be true or false`);
  // A file or another device never went through the commands that refuse it.
  if (typeof written === "string" && written.length > MAX_RULE_CODE)
    return err(`${at}.code can have at most ${MAX_RULE_CODE} characters`);
  return Result.combine([
    checkString(v.id, `${at}.id`),
    checkString(v.name, `${at}.name`),
    checkString(v.description, `${at}.description`),
    checkString(v.code, `${at}.code`),
    v.tags === undefined ? ok(undefined) : checkStrings(v.tags, `${at}.tags`),
    readMetadata<AuthoredTimes>(v, at, TIME_FIELDS),
  ]).map(([id, name, description, code, tags, times]) => ({
    ...times,
    id,
    name,
    description,
    enabled,
    code,
    ...(tags === undefined ? {} : { tags }),
  }));
}

function checkVersion(v: JsonRecord, at: string): Check<Version> {
  const known = checkKeys(v, at, ["id", "event", "text", "by"]);
  if (known.isErr()) return err(known.error);
  return Result.combine([
    checkString(v.id, `${at}.id`),
    checkString(v.event, `${at}.event`),
    checkString(v.text, `${at}.text`),
    checkStrings(v.by, `${at}.by`),
  ]).map(([id, event, text, by]) => ({ id, event, text, by }));
}

function checkKnowledge(v: JsonRecord, at: string): Check<Knowledge> {
  const known = checkKeys(v, at, [
    "id",
    "actor",
    "how",
    "what",
    "since",
    "until",
  ]);
  if (known.isErr()) return err(known.error);
  const what: Check<Ref> = isRecord(v.what)
    ? checkRef(v.what, `${at}.what`)
    : err(`${at}.what must be a ref`);
  return Result.combine([
    checkString(v.id, `${at}.id`),
    checkString(v.actor, `${at}.actor`),
    checkOneOf(v.how, KNOWLEDGE_HOWS, `${at}.how`),
    what,
    checkOptionalString(v.since, `${at}.since`),
    checkOptionalString(v.until, `${at}.until`),
  ]).map(([id, actor, how, what, since, until]) => ({
    id,
    actor,
    how,
    what,
    ...(since === undefined ? {} : { since }),
    ...(until === undefined ? {} : { until }),
  }));
}

const requiredRef = (value: unknown, at: string): Check<Ref> =>
  isRecord(value) ? checkRef(value, at) : err(`${at} must be a ref`);

function checkSpan(v: JsonRecord, at: string) {
  return Result.combine([
    checkOptionalString(v.since, `${at}.since`),
    checkOptionalString(v.until, `${at}.until`),
  ]).map(([since, until]) => ({
    ...(since === undefined ? {} : { since }),
    ...(until === undefined ? {} : { until }),
  }));
}

function checkRelationship(v: JsonRecord, at: string): Check<Relationship> {
  return Result.combine([
    checkString(v.id, `${at}.id`),
    requiredRef(v.from, `${at}.from`),
    requiredRef(v.to, `${at}.to`),
    checkString(v.kind, `${at}.kind`),
    checkOptionalString(v.inverseKind, `${at}.inverseKind`),
    checkString(v.note, `${at}.note`),
    checkSpan(v, at),
    checkKeys(v, at, [
      "id",
      "from",
      "to",
      "kind",
      "inverseKind",
      "note",
      "since",
      "until",
    ]),
  ]).andThen(([id, from, to, kind, inverseKind, note, span]) =>
    !kind.trim() || inverseKind?.trim() === ""
      ? err(`${at} has an empty predicate`)
      : ok(
          normalizedRelationship({
            id,
            from,
            to,
            kind,
            ...(inverseKind === undefined ? {} : { inverseKind }),
            note,
            ...span,
          }),
        ),
  );
}

function checkEntityState(v: JsonRecord, at: string): Check<EntityState> {
  return Result.combine([
    checkString(v.id, `${at}.id`),
    requiredRef(v.subject, `${at}.subject`),
    checkString(v.attribute, `${at}.attribute`).map(normalizeStateAttribute),
    checkOptionalString(v.event, `${at}.event`),
    typeof v.value === "string"
      ? ok(v.value)
      : requiredRef(v.value, `${at}.value`),
    checkOptionalString(v.note, `${at}.note`),
    checkKeys(v, at, ["id", "subject", "attribute", "event", "value", "note"]),
  ]).andThen(([id, subject, attribute, event, value, note]) =>
    !attribute
      ? err(`${at} has an empty attribute`)
      : ok({
          id,
          subject,
          attribute,
          ...(event === undefined ? {} : { event }),
          value,
          ...(note === undefined ? {} : { note }),
        }),
  );
}

function checkEtude(v: JsonRecord, at: string): Check<Etude> {
  return Result.combine([
    checkString(v.id, `${at}.id`),
    checkString(v.title, `${at}.title`),
    checkString(v.summary, `${at}.summary`),
    checkOneOf(v.scope, ["world", "story"] as const, `${at}.scope`),
    checkSpan(v, at),
    v.outcome === undefined
      ? ok(undefined)
      : checkOneOf(
          v.outcome,
          ["resolved", "abandoned"] as const,
          `${at}.outcome`,
        ),
    checkOptionalString(v.trajectory, `${at}.trajectory`),
    checkKeys(v, at, [
      "id",
      "title",
      "summary",
      "scope",
      "since",
      "until",
      "outcome",
      "trajectory",
    ]),
  ]).map(([id, title, summary, scope, span, outcome, trajectory]) => ({
    id,
    title,
    summary,
    scope,
    ...span,
    ...(outcome === undefined ? {} : { outcome }),
    ...(trajectory === undefined ? {} : { trajectory }),
  }));
}

// A concurrent deletion may leave an orphan. Keep it for sync and Undo.
function checkEtudeLink(v: JsonRecord, at: string): Check<EtudeLink> {
  return Result.combine([
    checkString(v.etudeId, `${at}.etudeId`),
    requiredRef(v.target, `${at}.target`),
    checkKeys(v, at, ["etudeId", "target"]),
  ]).andThen(([etudeId, target]) =>
    etudeTarget(target)
      ? ok({ etudeId, target })
      : err(`${at} has an invalid Etude target`),
  );
}

function checkKeyed<T>(
  value: unknown,
  at: string,
  check: (v: JsonRecord, at: string) => Check<T>,
  key: (item: T) => string[],
): Check<T[]> {
  if (value === undefined) return ok([]);
  return checkRecords(value, at, check).andThen((items) => {
    const seen = new Set<string>();
    for (const item of items) {
      const identity = JSON.stringify(key(item));
      if (seen.has(identity)) return err(`${at} has duplicate ${identity}`);
      seen.add(identity);
    }
    return ok(items);
  });
}

function checkMembership(v: JsonRecord, at: string): Check<Membership> {
  const known = checkKeys(v, at, ["id", "member", "group", "since", "until"]);
  if (known.isErr()) return err(known.error);
  return Result.combine([
    checkString(v.id, `${at}.id`),
    checkString(v.member, `${at}.member`),
    checkString(v.group, `${at}.group`),
    checkOptionalString(v.since, `${at}.since`),
    checkOptionalString(v.until, `${at}.until`),
  ]).map(([id, member, group, since, until]) => ({
    id,
    member,
    group,
    ...(since === undefined ? {} : { since }),
    ...(until === undefined ? {} : { until }),
  }));
}

function checkCandidate(v: JsonRecord, at: string): Check<Candidate> {
  const known = checkKeys(v, at, ["id", "answer", "touches", "rejected"]);
  if (known.isErr()) return err(known.error);
  return Result.combine([
    checkString(v.id, `${at}.id`),
    checkString(v.answer, `${at}.answer`),
    checkRecords(v.touches, `${at}.touches`, checkRef),
    checkOptionalString(v.rejected, `${at}.rejected`),
  ]).map(([id, answer, touches, rejected]) => ({
    id,
    answer,
    touches,
    ...(rejected === undefined ? {} : { rejected }),
  }));
}

function checkOpenQuestion(v: JsonRecord, at: string): Check<OpenQuestion> {
  const known = checkKeys(v, at, [
    "id",
    "question",
    "about",
    "candidates",
    "answer",
    "conflict",
    // Files from before question states may still mark a question as being
    // weighed; that is just undecided now, so the mark is dropped.
    "working",
    "leftOpen",
    "superseded",
  ]);
  if (known.isErr()) return err(known.error);
  const superseded: Check<SupersededAnswer[]> =
    v.superseded === undefined
      ? ok([])
      : checkRecords(v.superseded, `${at}.superseded`, checkSuperseded);
  const conflict: Check<boolean> =
    typeof v.conflict === "boolean"
      ? ok(v.conflict)
      : err(`${at}.conflict must be true or false`);
  return Result.combine([
    checkString(v.id, `${at}.id`),
    checkString(v.question, `${at}.question`),
    checkRecords(v.about, `${at}.about`, checkRef),
    checkIdentified(v.candidates, `${at}.candidates`, checkCandidate),
    checkOptionalString(v.answer, `${at}.answer`),
    conflict,
    checkOptionalString(v.leftOpen, `${at}.leftOpen`),
    superseded,
  ]).map(
    ([
      id,
      question,
      about,
      candidates,
      answer,
      conflict,
      leftOpen,
      superseded,
    ]) => ({
      id,
      question,
      about,
      candidates,
      ...(answer === undefined ? {} : { answer }),
      conflict,
      ...(leftOpen === undefined ? {} : { leftOpen }),
      ...(superseded.length === 0 ? {} : { superseded }),
    }),
  );
}

function checkSuperseded(v: JsonRecord, at: string): Check<SupersededAnswer> {
  const known = checkKeys(v, at, ["candidate", "answer", "by"]);
  if (known.isErr()) return err(known.error);
  return Result.combine([
    checkString(v.candidate, `${at}.candidate`),
    checkString(v.answer, `${at}.answer`),
    checkOptionalString(v.by, `${at}.by`),
  ]).map(([candidate, answer, by]) => ({
    candidate,
    answer,
    ...(by === undefined ? {} : { by }),
  }));
}

function checkDeliberateGap(v: JsonRecord, at: string): Check<DeliberateGap> {
  const known = checkKeys(v, at, ["gap", "ref", "reason"]);
  if (known.isErr()) return err(known.error);
  const ref: Check<Ref | null> =
    v.ref === null
      ? ok(null)
      : isRecord(v.ref)
        ? checkRef(v.ref, `${at}.ref`)
        : err(`${at}.ref must be a ref or null`);
  return Result.combine([
    checkOneOf(v.gap, GAP_KINDS, `${at}.gap`),
    ref,
    checkString(v.reason, `${at}.reason`),
  ]).map(([gap, ref, reason]) => ({ gap, ref, reason }));
}

/** A gap marked twice would make the file's text depend on the edit. */
function checkDeliberateGaps(value: unknown): Check<DeliberateGap[]> {
  if (value === undefined) return ok([]);
  const current = Array.isArray(value)
    ? value.filter(
        (mark) =>
          !(
            isRecord(mark) &&
            typeof mark.gap === "string" &&
            RETIRED_GAP_KINDS.includes(mark.gap)
          ),
      )
    : value;
  return checkRecords(current, "deliberateGaps", checkDeliberateGap).andThen(
    (marks) => {
      const seen = new Set<string>();
      for (const mark of marks) {
        const key = JSON.stringify(GAP_MARK_KEY(mark));
        if (seen.has(key)) return err(`deliberateGaps has duplicate ${key}`);
        seen.add(key);
      }
      return ok(marks);
    },
  );
}

const CAUSE_KEY = ({ cause, effect }: Cause) => [cause, effect];

/** Identifies a participant: one per event and record. */
export const PARTICIPANT_KEY = ({
  event,
  who,
}: {
  event: string;
  who: Ref;
}) => [event, ...refKey(who)];

const refKey = (ref: Ref | null): string[] =>
  ref === null ? [] : [ref.kind, refOwner(ref), ref.id];

/** Identifies a deliberate gap: one mark per gap and record. */
export const GAP_MARK_KEY = ({
  gap,
  ref,
}: {
  gap: GapKind;
  ref: Ref | null;
}) => [gap, ...refKey(ref)];

function checkCause(v: JsonRecord, at: string): Check<Cause> {
  const known = checkKeys(v, at, ["cause", "effect"]);
  if (known.isErr()) return err(known.error);
  return Result.combine([
    checkString(v.cause, `${at}.cause`),
    checkString(v.effect, `${at}.effect`),
  ]).map(([cause, effect]) => ({ cause, effect }));
}

/** A repeated cause would make the file's text depend on the edit. */
function checkCauses(value: unknown): Check<Cause[]> {
  if (value === undefined) return ok([]);
  return checkRecords(value, "causes", checkCause).andThen((causes) => {
    const seen = new Set<string>();
    for (const cause of causes) {
      const key = JSON.stringify(CAUSE_KEY(cause));
      if (seen.has(key)) return err(`causes has duplicate ${key}`);
      seen.add(key);
    }
    return ok(causes);
  });
}

const POSITION_KEY = ({ event, frame }: Position) => [event, frame];
const PLACEMENT_KEY = ({ scene }: ScenePlacement) => [scene];
const FOLLOWING_KEY = ({ entity }: Following) => [entity];

/**
 * The app's parser allows repeats. A story file is edited by hand and merged,
 * and a repeat would make its order, and so its text, depend on the edit.
 */
/** An event's summary is written by hand, so a misspelled key would lose it. */
function checkEventKeys(timeline: JsonValue | undefined): Check<null> {
  if (!isRecord(timeline) || !Array.isArray(timeline.events)) return ok(null);
  for (const [i, event] of timeline.events.entries()) {
    if (!isRecord(event)) continue;
    const known = checkKeys(event, `timeline.events[${i}]`, [
      "id",
      "label",
      "summary",
      "parentEventId",
      "tags",
      "location",
      "canon",
    ]);
    if (known.isErr()) return err(known.error);
  }
  return ok(null);
}

/**
 * The shape only. What makes sense as eras (`eraProblem`) is checked when
 * they are set, so a world whose eras a later build allows still opens.
 */
function checkEraConfig(value: unknown): Check<EraConfig> {
  if (!isRecord(value)) return err("eraConfig must be an object");
  return checkKeys(value, "eraConfig", ["eras"])
    .andThen(() => checkIdentified(value.eras, "eraConfig.eras", checkEra))
    .map((eras) => ({ eras }));
}

function checkEra(v: JsonRecord, at: string): Check<Era> {
  const { epoch, present } = v;
  return checkKeys(v, at, [
    "id",
    "label",
    "name",
    "direction",
    "epoch",
    "present",
  ]).andThen(() =>
    Result.combine([
      checkString(v.id, `${at}.id`),
      checkString(v.label, `${at}.label`),
      checkString(v.name, `${at}.name`),
      checkOneOf(v.direction, ERA_DIRECTIONS, `${at}.direction`),
      typeof epoch === "number" && Number.isFinite(epoch)
        ? ok(epoch)
        : err(`${at}.epoch must be a number`),
      present === undefined ||
      (typeof present === "number" && Number.isFinite(present))
        ? ok(present)
        : err(`${at}.present must be a number`),
    ]).map(([id, label, name, direction, epoch, present]) => ({
      id,
      label,
      name,
      direction,
      epoch,
      ...(present === undefined ? {} : { present }),
    })),
  );
}

function checkTimelineKeys(timeline: Timeline): Check<Timeline> {
  const id = ({ id }: { id: string }) => [id];
  const problem =
    repeatedKey("events", timeline.events, id) ??
    repeatedKey("positions", timeline.positions, POSITION_KEY) ??
    repeatedKey("constraints", timeline.constraints, id) ??
    repeatedKey("placements", timeline.placements, PLACEMENT_KEY) ??
    repeatedKey("frames", timeline.frames, id) ??
    repeatedKey("correspondences", timeline.correspondences, id) ??
    repeatedKey("follows", timeline.follows, FOLLOWING_KEY) ??
    repeatedKey("reveals", timeline.reveals, id);
  return problem === undefined ? ok(timeline) : err(problem);
}

function repeatedKey<T>(
  at: string,
  items: readonly T[],
  key: (item: T) => string[],
): string | undefined {
  const seen = new Set<string>();
  for (const item of items) {
    const value = JSON.stringify(key(item));
    if (seen.has(value)) return `timeline.${at} has duplicate ${value}`;
    seen.add(value);
  }
  return undefined;
}

/** Checks a story file's text. The error names the part that is wrong. */
export function parseStory(text: string): Result<Story, StoryError> {
  let value: JsonValue;
  try {
    value = JSON.parse(text);
  } catch (cause) {
    return err({ kind: "not_json", message: String(cause) });
  }
  return storyFromJson(value);
}

/**
 * Checks a story in the file's shape that is already JSON, such as one
 * assembled from stored records (`./store.ts`), as `parseStory` checks text.
 */
export function storyFromJson(value: JsonValue): Result<Story, StoryError> {
  return checkStory(value).mapErr((message) => ({
    kind: "invalid_story",
    message,
  }));
}

function checkStory(value: JsonValue): Check<Story> {
  if (!isRecord(value)) return err("story must be an object");
  const known = checkKeys(value, "story", [
    "version",
    "premise",
    "actors",
    "drives",
    "facts",
    "readerQuestions",
    "scenes",
    "beats",
    "rules",
    "books",
    "chapters",
    "openQuestions",
    "causes",
    "deliberateGaps",
    "versions",
    "knowledge",
    "objects",
    "participants",
    "counts",
    "relationships",
    "entityStates",
    "etudes",
    "etudeLinks",
    "memberships",
    "entities",
    "folders",
    "trash",
    "scratchpad",
    "eraConfig",
    "wikiSeeded",
    "migratedEntries",
    "aliases",
    "timeline",
    ...Object.keys(CRAFT_FIELDS),
    ...Object.keys(TIME_FIELDS),
  ]);
  if (known.isErr()) return err(known.error);
  const eventKeys = checkEventKeys(value.timeline);
  if (eventKeys.isErr()) return err(eventKeys.error);
  if (value.version !== 1 && value.version !== STORY_VERSION) {
    return err(`unsupported story version ${JSON.stringify(value.version)}`);
  }
  if (
    value.version === 1 &&
    (value.books !== undefined || value.chapters !== undefined)
  )
    return err("v1 stories cannot contain durable containers");
  if (
    Array.isArray(value.scenes) &&
    value.scenes.some(
      (s) =>
        isRecord(s) &&
        (value.version === 2
          ? s.book !== undefined || s.chapter !== undefined
          : s.bookId !== undefined || s.chapterId !== undefined),
    )
  )
    return err("scene membership does not match the story version");
  const scratchpad =
    value.scratchpad === undefined
      ? ok(undefined)
      : isRecord(value.scratchpad) &&
          Object.keys(value.scratchpad).length === 1 &&
          value.scratchpad.documentId === "demiurge:world-scratchpad"
        ? ok({ documentId: "demiurge:world-scratchpad" as const })
        : err("scratchpad must name the reserved document");
  if (scratchpad.isErr()) return err(scratchpad.error);
  const eraConfig =
    value.eraConfig === undefined
      ? ok(undefined)
      : checkEraConfig(value.eraConfig);
  if (eraConfig.isErr()) return err(eraConfig.error);
  const records = Result.combine([
    value.relationships === undefined
      ? ok([])
      : checkIdentified(
          value.relationships,
          "relationships",
          checkRelationship,
        ),
    checkKeyed(
      value.entityStates,
      "entityStates",
      checkEntityState,
      ENTITY_STATE_KEY,
    ),
    value.etudes === undefined
      ? ok([])
      : checkIdentified(value.etudes, "etudes", checkEtude),
    checkKeyed(value.etudeLinks, "etudeLinks", checkEtudeLink, ETUDE_LINK_KEY),
    checkKeyed(value.beats, "beats", checkBeat, BEAT_KEY),
    value.rules === undefined
      ? ok([])
      : checkIdentified(value.rules, "rules", checkRule),
  ]);
  if (records.isErr()) return err(records.error);
  const [relationships, entityStates, etudes, etudeLinks, beats, rules] =
    records.value;
  const parsedTrash =
    value.trash === undefined ? ok([]) : parseTrash(value.trash);
  if (parsedTrash.isErr()) return err(parsedTrash.error);
  const trash = parsedTrash.value;
  return Result.combine([
    readMetadata<CraftMetadata & AuthoredTimes>(value, "story", {
      ...CRAFT_FIELDS,
      ...TIME_FIELDS,
    }),
    checkString(value.premise, "premise"),
    checkIdentified(value.actors, "actors", checkActor),
    checkIdentified(value.drives, "drives", checkDrive),
    checkIdentified(value.facts, "facts", checkFact),
    checkIdentified(
      value.readerQuestions,
      "readerQuestions",
      checkReaderQuestion,
    ),
    checkIdentified(value.scenes, "scenes", checkScene),
    value.version === 1
      ? ok([])
      : checkIdentified(value.books, "books", (v, at) =>
          checkContainer(v, at, false),
        ),
    value.version === 1
      ? ok([])
      : checkIdentified(value.chapters, "chapters", (v, at) =>
          checkContainer(v, at, true),
        ),
    checkIdentified(value.openQuestions, "openQuestions", checkOpenQuestion),
    checkCauses(value.causes),
    checkDeliberateGaps(value.deliberateGaps),
    value.versions === undefined
      ? ok([])
      : checkIdentified(value.versions, "versions", checkVersion),
    value.knowledge === undefined
      ? ok([])
      : checkIdentified(value.knowledge, "knowledge", checkKnowledge),
    value.objects === undefined
      ? ok([])
      : checkIdentified(value.objects, "objects", checkObject),
    checkKeyed(
      value.participants,
      "participants",
      checkParticipant,
      PARTICIPANT_KEY,
    ),
    value.counts === undefined
      ? ok([])
      : checkIdentified(value.counts, "counts", checkCount),
    value.memberships === undefined
      ? ok([])
      : checkIdentified(value.memberships, "memberships", checkMembership),
    value.entities === undefined
      ? ok([])
      : checkIdentified(value.entities, "entities", checkEntity),
    value.folders === undefined
      ? ok([])
      : checkIdentified(value.folders, "folders", checkFolder),
    value.wikiSeeded === undefined || typeof value.wikiSeeded === "boolean"
      ? ok(value.wikiSeeded === true)
      : err("wikiSeeded must be true or false"),
    checkMigratedEntries(value.migratedEntries),
    checkAliases(value.aliases),
    parseTimeline(value.timeline ?? null)
      .mapErr((message) => `timeline: ${message}`)
      .andThen(checkTimelineKeys),
  ])
    .map(
      ([
        metadata,
        premise,
        actors,
        drives,
        facts,
        readerQuestions,
        scenes,
        books,
        chapters,
        openQuestions,
        causes,
        deliberateGaps,
        versions,
        knowledge,
        objects,
        participants,
        counts,
        memberships,
        entities,
        folders,
        wikiSeeded,
        migratedEntries,
        aliases,
        timeline,
      ]): Story => ({
        ...metadata,
        version: STORY_VERSION,
        ...(trash?.length ? { trash } : {}),
        premise,
        ...(scratchpad.value === undefined
          ? {}
          : { scratchpad: scratchpad.value }),
        ...(eraConfig.value === undefined
          ? {}
          : { eraConfig: eraConfig.value }),
        actors,
        drives,
        facts,
        readerQuestions,
        scenes,
        beats,
        rules,
        books,
        chapters,
        openQuestions,
        causes,
        deliberateGaps,
        versions,
        knowledge,
        objects,
        participants,
        counts,
        relationships,
        entityStates,
        etudes,
        etudeLinks,
        memberships,
        entities,
        folders,
        wikiSeeded,
        migratedEntries,
        aliases,
        timeline,
      }),
    )
    .map((story) => (value.version === 1 ? migrateContainers(story) : story));
}

const compareStrings = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function compareKeys(a: readonly string[], b: readonly string[]): number {
  for (const [i, part] of a.entries()) {
    const order = compareStrings(part, b[i] ?? "");
    if (order !== 0) return order;
  }
  return 0;
}

function sortedBy<T>(items: readonly T[], key: (item: T) => string[]): T[] {
  return [...items].sort((a, b) => compareKeys(key(a), key(b)));
}

const byId = <T extends { id: string }>(items: readonly T[]) =>
  sortedBy(items, ({ id }) => [id]);
const sortedStrings = (items: readonly string[]) =>
  sortedBy(items, (item) => [item]);
const sortedRefs = (refs: readonly Ref[]) =>
  sortedBy(refs, (ref) => [ref.kind, refOwner(ref), ref.id]);

/**
 * Sorts every list whose order means nothing, because edits reorder them.
 * Scenes keep their order, which is the telling order, and so do the beats a
 * scene names.
 */
function normalized(story: Story): Story {
  const { timeline } = story;
  return {
    ...story,
    books: byId(story.books),
    chapters: byId(story.chapters),
    actors: byId(story.actors),
    drives: byId(
      story.drives.map((drive) => ({
        ...drive,
        origins: sortedStrings(drive.origins),
        relations: sortedBy(drive.relations, ({ to, type }) => [to, type]),
        // In the order they happen.
        turns: drive.turns,
      })),
    ),
    facts: byId(
      story.facts.map((fact) => ({ ...fact, about: sortedRefs(fact.about) })),
    ),
    readerQuestions: byId(story.readerQuestions),
    scenes: story.scenes.map((scene) => ({
      ...scene,
      actors: sortedStrings(scene.actors),
      depicts: sortedStrings(scene.depicts),
      pressures: sortedStrings(scene.pressures),
      reveals: sortedRefs(scene.reveals),
      implies: sortedRefs(scene.implies),
      withholds: sortedRefs(scene.withholds),
      plants: sortedRefs(scene.plants),
      paysOff: sortedRefs(scene.paysOff),
      ...(scene.reliesOn ? { reliesOn: sortedRefs(scene.reliesOn) } : {}),
    })),
    beats: sortedBy(
      story.beats.map((beat) => {
        const next = { ...beat };
        if (next.depicts) next.depicts = sortedStrings(next.depicts);
        if (next.pressures) next.pressures = sortedStrings(next.pressures);
        for (const list of BEAT_LINK_KINDS)
          if (next[list]) next[list] = sortedRefs(next[list]);
        return next;
      }),
      BEAT_KEY,
    ),
    rules: byId(story.rules),
    openQuestions: byId(
      story.openQuestions.map(({ superseded, ...question }) => ({
        ...question,
        // In the order they happened.
        ...(superseded === undefined || superseded.length === 0
          ? {}
          : { superseded }),
        about: sortedRefs(question.about),
        candidates: byId(
          question.candidates.map((candidate) => ({
            ...candidate,
            touches: sortedRefs(candidate.touches),
          })),
        ),
      })),
    ),
    causes: sortedBy(story.causes, CAUSE_KEY),
    deliberateGaps: sortedBy(story.deliberateGaps, GAP_MARK_KEY),
    versions: byId(
      story.versions.map((version) => ({
        ...version,
        by: sortedStrings(version.by),
      })),
    ),
    knowledge: byId(story.knowledge),
    objects: byId(story.objects),
    participants: sortedBy(story.participants, PARTICIPANT_KEY),
    counts: byId(
      story.counts.map((count) => ({
        ...count,
        ...(count.about ? { about: sortedRefs(count.about) } : {}),
        values: sortedBy(count.values, ({ at }) => [at]),
      })),
    ),
    relationships: byId(story.relationships),
    entityStates: sortedBy(story.entityStates, ENTITY_STATE_KEY),
    etudes: byId(story.etudes),
    etudeLinks: sortedBy(story.etudeLinks, ETUDE_LINK_KEY),
    memberships: byId(story.memberships),
    entities: byId(story.entities),
    folders: byId(story.folders),
    migratedEntries: sortedStrings(story.migratedEntries),
    aliases: sortedBy(story.aliases, ALIAS_KEY),
    timeline: {
      ...timeline,
      events: byId(timeline.events),
      positions: sortedBy(timeline.positions, POSITION_KEY),
      constraints: byId(timeline.constraints),
      placements: sortedBy(
        timeline.placements.map((placement) => ({
          ...placement,
          constraints: sortedBy(
            placement.constraints,
            ({ event, relation, duration }) => [
              event,
              relation,
              JSON.stringify(withOrderedKeys(duration)),
            ],
          ),
        })),
        PLACEMENT_KEY,
      ),
      frames: byId(timeline.frames),
      correspondences: byId(timeline.correspondences),
      follows: sortedBy(timeline.follows, FOLLOWING_KEY),
      reveals: byId(timeline.reveals),
    },
  };
}

/** Keys are written in this order, and any others alphabetically after them. */
const KEY_ORDER = [
  "version",
  "premise",
  "actors",
  "drives",
  "facts",
  "readerQuestions",
  "scenes",
  "beats",
  "rules",
  "books",
  "chapters",
  "openQuestions",
  "causes",
  "deliberateGaps",
  "versions",
  "knowledge",
  "objects",
  "participants",
  "counts",
  "relationships",
  "entityStates",
  "etudes",
  "etudeLinks",
  "memberships",
  "entities",
  "folders",
  "scratchpad",
  "eraConfig",
  "wikiSeeded",
  "migratedEntries",
  "aliases",
  "timeline",
  "id",
  "kind",
  "questionId",
  "name",
  "actorId",
  "want",
  "stakes",
  "method",
  "origins",
  "relations",
  "title",
  "documentId",
  "folderId",
  "parentId",
  "parentEventId",
  "order",
  "book",
  "chapter",
  "text",
  "question",
  "label",
  "summary",
  "notes",
  "opensAt",
  "answeredAt",
  "about",
  "candidates",
  "candidate",
  "answer",
  "touches",
  "rejected",
  "conflict",
  "leftOpen",
  "cause",
  "effect",
  "superseded",
  "by",
  "gap",
  "ref",
  "reason",
  "actor",
  "how",
  "what",
  "member",
  "group",
];

const keyRank = (key: string) => {
  const rank = KEY_ORDER.indexOf(key);
  return rank === -1 ? KEY_ORDER.length : rank;
};

function withOrderedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withOrderedKeys);
  if (!isRecord(value)) return value;
  const keys = Object.keys(value).sort(
    (a, b) => keyRank(a) - keyRank(b) || compareStrings(a, b),
  );
  return Object.fromEntries(
    keys.map((key) => [key, withOrderedKeys(value[key])]),
  );
}

/** Object key order alone does not constitute an authored edit. */
export function sameStoryRecord(a: object, b: object): boolean {
  return (
    a === b ||
    JSON.stringify(withOrderedKeys(a)) === JSON.stringify(withOrderedKeys(b))
  );
}

/** The file's text. Equal stories give equal text, however they were edited. */
export function serializeStory(story: Story): string {
  const {
    causes,
    deliberateGaps,
    versions,
    knowledge,
    objects,
    participants,
    counts,
    relationships,
    entityStates,
    etudes,
    etudeLinks,
    memberships,
    entities,
    folders,
    wikiSeeded,
    migratedEntries,
    aliases,
    scenes,
    beats,
    rules,
    drives,
    ...rest
  } = normalized(story);
  const written = {
    ...rest,
    drives: drives.map(({ turns, ...drive }) => ({
      ...drive,
      ...(turns.length === 0 ? {} : { turns }),
    })),
    scenes: scenes.map((scene) => ({
      ...scene,
      // Links are left out when empty, so files without them read the same.
      ...Object.fromEntries(
        SCENE_LINK_KINDS.map((kind) => [
          kind,
          scene[kind].length === 0 ? undefined : scene[kind],
        ]),
      ),
    })),
    ...(beats.length === 0 ? {} : { beats }),
    ...(rules.length === 0 ? {} : { rules }),
    ...(causes.length === 0 ? {} : { causes }),
    ...(deliberateGaps.length === 0 ? {} : { deliberateGaps }),
    ...(versions.length === 0 ? {} : { versions }),
    ...(knowledge.length === 0 ? {} : { knowledge }),
    ...(objects.length === 0 ? {} : { objects }),
    ...(participants.length === 0 ? {} : { participants }),
    ...(counts.length === 0 ? {} : { counts }),
    ...(relationships.length === 0 ? {} : { relationships }),
    ...(entityStates.length === 0 ? {} : { entityStates }),
    ...(etudes.length === 0 ? {} : { etudes }),
    ...(etudeLinks.length === 0 ? {} : { etudeLinks }),
    ...(memberships.length === 0 ? {} : { memberships }),
    ...(entities.length === 0 ? {} : { entities }),
    ...(folders.length === 0 ? {} : { folders }),
    ...(wikiSeeded ? { wikiSeeded } : {}),
    ...(migratedEntries.length === 0 ? {} : { migratedEntries }),
    ...(aliases.length === 0 ? {} : { aliases }),
  };
  return `${JSON.stringify(withOrderedKeys(written), null, 2)}\n`;
}
