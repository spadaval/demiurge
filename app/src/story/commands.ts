import {
  activeStory,
  canonicalMoveIndex,
  inTrash,
  isActiveStory,
  ownedDocuments,
  type TrashTarget,
  trashedDocuments,
} from "./trash";
/**
 * Typed edits to a story file (`./story.ts`). An agent, the CLI, tests and any
 * later UI change a story only through these, so they all share one path.
 *
 * A command holds what it's told. It is refused only when it is malformed: a
 * blank or duplicate ID, an ID that doesn't exist in its target or in a link
 * it sets, a drive related to itself or an event that causes itself, or a
 * relation or cause already recorded. Anything else is kept, contradictions
 * included: a timeline edit that contradicts the rest of story time is
 * applied, and the problems it added come back with the story; a cycle of
 * causes is kept too (docs/rebuild/story-model.md, Fluidity).
 *
 * A link can only point at something that exists, so add a record first,
 * unconnected if need be. Trash suspends links until their target returns.
 */

import { err, ok, type Result } from "neverthrow";
import type { TimelineProblem } from "../time/chronology";
import {
  applyTimelineCommandKeepingProblems,
  type TimelineCommand,
} from "../time/commands";
import { withoutEvent } from "../time/hierarchy";
import type { EventId, TimeEvent } from "../time/timeline";
import { type Arrangement, rearrange } from "./arrangement";
import { stampAuthoredChange } from "./authoring";
import {
  applyContainerCommand,
  type ContainerCommand,
  containerProblem,
  passedMembership,
  preserveSiblingPlacement,
  sceneMembership,
  setLegacySceneChapter,
} from "./containers";
import { type Era, eraProblem } from "./eras";
import {
  ARTICLE_FIELDS,
  type ArticleMetadata,
  CRAFT_FIELDS,
  type CraftMetadata,
  FOLDER_FIELDS,
  type FolderMetadata,
  type MetadataPatch,
  patchMetadata,
  readMetadata,
  SCENE_FIELDS,
  type SceneMetadata,
} from "./metadata";
import { isScratchpadId } from "./scratchpad-id";
import {
  type ActorKind,
  type Article,
  BEAT_LINK_KINDS,
  type Beat,
  type BeatLinkKind,
  beatNamed,
  beatsOfScene,
  type Count,
  type CountDirection,
  type DriveRelationType,
  type DriveTurnHow,
  describeRef,
  ENTITY_STATE_KEY,
  type EntityState,
  ETUDE_LINK_KEY,
  type Etude,
  type EtudeLink,
  etudeTarget,
  GAP_MARK_KEY,
  GAP_SUBJECTS,
  type GapKind,
  isAnswered,
  type KnowledgeHow,
  MAX_RULE_CODE,
  normalizedRelationship,
  normalizeStateAttribute,
  type OpenQuestion,
  PARTICIPANT_KEY,
  type Ref,
  type Relationship,
  refExists,
  refParts,
  type SceneLinkKind,
  type Story,
  type StoryError,
  type StoryRule,
  sameRef,
  trimBeat,
  type WorldEntityKind,
  withBeats,
  withReliesOn,
} from "./story";
import { type ArticleKind, defaultFolder, foldEntityStates } from "./wiki";

export type StoryCommand =
  /** Sets replace a whole entry. State and link identities are their composite keys. */
  | ({ type: "setRelationship" } & Relationship)
  | { type: "removeRelationship"; id: string }
  | ({ type: "setEntityState" } & EntityState)
  | ({ type: "removeEntityState" } & Pick<
      EntityState,
      "subject" | "attribute" | "event"
    >)
  | ({ type: "setEtude" } & Etude)
  | { type: "removeEtude"; id: string }
  | ({ type: "setEtudeLink" } & EtudeLink)
  | ({ type: "removeEtudeLink" } & EtudeLink)
  | { type: "restoreScene"; id: string }
  | { type: "restoreActor"; id: string }
  | { type: "restoreObject"; id: string }
  | { type: "restoreEntity"; id: string }
  | { type: "removeDocument"; id: string }
  | { type: "restoreDocument"; id: string }
  | ContainerCommand
  | ({ type: "setWorldMetadata" } & MetadataPatch<CraftMetadata>)
  | ({ type: "setBookMetadata"; id: string } & MetadataPatch<CraftMetadata>)
  | ({ type: "setArticleMetadata"; ref: Ref } & MetadataPatch<ArticleMetadata>)
  | ({ type: "setSceneMetadata"; id: string } & MetadataPatch<SceneMetadata>)
  | ({ type: "setFolderMetadata"; id: string } & MetadataPatch<FolderMetadata>)
  | { type: "setPremise"; premise: string }
  /**
   * The world's named eras (`./eras.ts`), all of them; none removes them. No
   * stored time changes, only how it is written.
   */
  | { type: "setEraConfig"; eras: Era[] }
  /**
   * `folderId` files the new actor in a World Wiki folder, null at the top;
   * left out, it goes in its kind's starter folder (`defaultFolder`), as do
   * a new object and entity.
   */
  | {
      type: "addActor";
      id: string;
      name: string;
      kind: ActorKind;
      notes: string;
      folderId?: string | null;
    }
  | {
      type: "updateActor";
      id: string;
      name?: string;
      kind?: ActorKind;
      notes?: string;
    }
  /** Recoverable removal; the canonical actor, prose and references stay. */
  | { type: "removeActor"; id: string }
  /**
   * `member` belongs to the group actor `group` from event `since` until
   * event `until`; either absent means always. An actor can't belong to
   * itself.
   */
  | {
      type: "addMembership";
      id: string;
      member: string;
      group: string;
      since?: EventId;
      until?: EventId;
    }
  /** `since` or `until` null clears it. */
  | {
      type: "updateMembership";
      id: string;
      since?: EventId | null;
      until?: EventId | null;
    }
  | { type: "removeMembership"; id: string }
  | {
      type: "addDrive";
      id: string;
      actorId: string | null;
      want: string;
      stakes: string;
      method: string;
    }
  | {
      type: "updateDrive";
      id: string;
      actorId?: string | null;
      want?: string;
      stakes?: string;
      method?: string;
    }
  | { type: "removeDrive"; id: string }
  /** The events that created the drive. */
  | { type: "setDriveOrigins"; id: string; origins: EventId[] }
  /** Stored on `from`. Two drives have at most one relation, either way round. */
  | {
      type: "relateDrives";
      from: string;
      to: string;
      relation: DriveRelationType;
    }
  /** Removes the relation between `a` and `b`, whichever drive holds it. */
  | { type: "unrelateDrives"; a: string; b: string }
  | { type: "addFact"; id: string; text: string; about: Ref[] }
  | { type: "updateFact"; id: string; text?: string; about?: Ref[] }
  | { type: "removeFact"; id: string }
  | { type: "addReaderQuestion"; id: string; question: string }
  | { type: "updateReaderQuestion"; id: string; question: string }
  | { type: "removeReaderQuestion"; id: string }
  /** Scene IDs; `null` clears. */
  | {
      type: "setReaderQuestionScenes";
      id: string;
      opensAt: string | null;
      answeredAt: string | null;
    }
  /** Added at the end of the telling order. */
  | { type: "addScene"; id: string; title: string; summary: string }
  | { type: "updateScene"; id: string; title?: string; summary?: string }
  | { type: "removeScene"; id: string }
  /**
   * Moves the scene to `index` in the telling order. Without a book and
   * chapter it stays in its own, unless it is all they hold: then it joins
   * the scene it passed, and leaves them where they were.
   */
  | {
      type: "moveScene";
      id: string;
      index: number;
      bookId?: string | null;
      chapterId?: string | null;
    }
  /**
   * The app's own moves (`./manuscript-moves.ts`): puts every scene and
   * heading where the move was planned to leave it, counting those in Trash.
   * Refused when the manuscript is no longer the one it was planned on.
   */
  | { type: "arrangeManuscript"; from: Arrangement; to: Arrangement }
  | { type: "setSceneActors"; id: string; actors: string[] }
  /** The actor whose eyes the scene is told through; `null` clears it. */
  | { type: "setSceneViewpoint"; id: string; actor: string | null }
  /**
   * Links the scene to the Plate document holding its prose; `null` unlinks
   * it. The document isn't checked here: the bible doesn't hold documents.
   * Two scenes never share one.
   */
  | { type: "setSceneDocument"; id: string; documentId: string | null }
  /** The book and chapter the scene is packaged in; `null` clears either. */
  | {
      type: "setSceneChapter";
      id: string;
      book: string | null;
      chapter: string | null;
    }
  | { type: "setSceneEvents"; id: string; depicts: EventId[] }
  /** The drives the scene puts under pressure. */
  | { type: "setScenePressures"; id: string; pressures: string[] }
  /** The records the scene reveals, implies or withholds (`SceneLinkKind`). */
  | { type: "setSceneLinks"; id: string; how: SceneLinkKind; refs: Ref[] }
  /** What the scene takes as established before it opens; none clears it. */
  | { type: "setSceneReliesOn"; id: string; refs: Ref[] }
  /**
   * Adds a beat to a scene, at `index` among its beats or at the end. Its ID
   * is unique in the scene. A beat an older build wrote is in the scene's
   * document until these commands move it (`./beats-migration.ts`).
   */
  | ({
      type: "addBeat";
      sceneId: string;
      id: string;
      index?: number;
    } & BeatText)
  /** Fields left out are kept; blank text clears learns or holdsBack. */
  | ({
      type: "setBeat";
      sceneId: string;
      id: string;
      flashback?: boolean;
      outdated?: boolean;
    } & Partial<BeatText>)
  /** What the beat reveals, implies, relies on and so on; none clears it. */
  | {
      type: "setBeatLinks";
      sceneId: string;
      id: string;
      how: BeatLinkKind;
      refs: Ref[];
    }
  | { type: "setBeatEvents"; sceneId: string; id: string; depicts: EventId[] }
  | {
      type: "setBeatPressures";
      sceneId: string;
      id: string;
      pressures: string[];
    }
  | { type: "moveBeat"; sceneId: string; id: string; index: number }
  | { type: "removeBeat"; sceneId: string; id: string }
  /** A law of the world as code (`StoryRule`). It runs unless it is off. */
  | {
      type: "addRule";
      id: string;
      name: string;
      description: string;
      code: string;
      enabled?: boolean;
      tags?: string[];
    }
  /** Fields left out are kept; no tags clears them. */
  | {
      type: "updateRule";
      id: string;
      name?: string;
      description?: string;
      code?: string;
      enabled?: boolean;
      tags?: string[];
    }
  | { type: "removeRule"; id: string }
  | {
      type: "addOpenQuestion";
      id: string;
      question: string;
      about: Ref[];
      conflict: boolean;
    }
  | {
      type: "updateOpenQuestion";
      id: string;
      question?: string;
      about?: Ref[];
      conflict?: boolean;
    }
  | { type: "removeOpenQuestion"; id: string }
  | {
      type: "addCandidate";
      questionId: string;
      id: string;
      answer: string;
      touches: Ref[];
    }
  | {
      type: "updateCandidate";
      questionId: string;
      id: string;
      answer?: string;
      touches?: Ref[];
    }
  /**
   * Clears the question's answer if this was the chosen candidate, keeping it
   * as superseded.
   */
  | { type: "removeCandidate"; questionId: string; id: string }
  /**
   * Records the chosen candidate, clearing its rejection if it had one, and
   * changes nothing else: whoever answers makes what the answer implies as
   * commands of their own. A different answer already chosen is kept as
   * superseded, with what replaced it.
   */
  | { type: "answerOpenQuestion"; id: string; candidateId: string }
  /** The answer is kept as superseded, with nothing in its place. */
  | { type: "unanswerOpenQuestion"; id: string }
  /**
   * Rules a candidate out, keeping it and the reason; `reason` null puts it
   * back in the running. Refused for the chosen candidate.
   */
  | {
      type: "rejectCandidate";
      questionId: string;
      id: string;
      reason: string | null;
    }
  /**
   * Leaves the question open for the reader on purpose, with why; `reason`
   * null takes the mark off.
   */
  | { type: "leaveForReader"; id: string; reason: string | null }
  | { type: "addEvent"; id: EventId; label: string; summary: string }
  | { type: "describeEvent"; id: EventId; label?: string; summary?: string }
  /**
   * An event's tags, where it happens and whether it is fixed. Omission keeps
   * a field; null, no tags or false clears it. It is apart from
   * `describeEvent`, whose tool definition saved proposals are compared with.
   */
  | {
      type: "setEventDetails";
      id: EventId;
      tags?: string[] | null;
      location?: Ref | null;
      canon?: boolean | null;
    }
  /**
   * `effect` happened because of `cause`. A cycle of causes, or an effect
   * placed before its cause, is kept and listed by `storyContradictions`.
   */
  | { type: "addCause"; cause: EventId; effect: EventId }
  | { type: "removeCause"; cause: EventId; effect: EventId }
  /**
   * Also removes the event's positions, constraints, correspondences and
   * causes. The events that were part of it become part of what it was part
   * of, or of nothing.
   */
  | { type: "removeEvent"; id: EventId }
  /** An account of `event`, told by the actors in `by`. */
  | {
      type: "addVersion";
      id: string;
      event: EventId;
      text: string;
      by: string[];
    }
  | {
      type: "updateVersion";
      id: string;
      event?: EventId;
      text?: string;
      by?: string[];
    }
  /** Also removes knowledge of it, and links to that. */
  | { type: "removeVersion"; id: string }
  /**
   * `actor` knows or believes `what` from event `since` until event `until`;
   * either absent means always. A record can't be knowledge of itself.
   */
  | {
      type: "addKnowledge";
      id: string;
      actor: string;
      how: KnowledgeHow;
      what: Ref;
      since?: EventId;
      until?: EventId;
    }
  /** `since` or `until` null clears it. */
  | {
      type: "updateKnowledge";
      id: string;
      how?: KnowledgeHow;
      what?: Ref;
      since?: EventId | null;
      until?: EventId | null;
    }
  | { type: "removeKnowledge"; id: string }
  | {
      type: "addObject";
      id: string;
      name: string;
      notes: string;
      folderId?: string | null;
    }
  | { type: "updateObject"; id: string; name?: string; notes?: string }
  /** Recoverable removal; participation, knowledge and links stay canonical. */
  | { type: "removeObject"; id: string }
  /** A place, culture, magic system, technology, natural law, species or note. */
  | {
      type: "addEntity";
      id: string;
      name: string;
      kind: WorldEntityKind;
      notes: string;
      folderId?: string | null;
    }
  | {
      type: "updateEntity";
      id: string;
      name?: string;
      kind?: WorldEntityKind;
      notes?: string;
    }
  /** Recoverable removal; the article, its prose and references stay canonical. */
  | { type: "removeEntity"; id: string }
  /**
   * Links an actor, object or entity to the Plate document holding its World
   * Wiki article; `null` unlinks it. The document isn't checked here, as
   * with `setSceneDocument`. One document is one article, so a document
   * another article or a scene links is refused.
   */
  | { type: "setArticleDocument"; ref: Ref; documentId: string | null }
  /** Puts an actor, object or entity in a folder; `null` puts it at the top. */
  | { type: "fileArticle"; ref: Ref; folderId: string | null }
  /** Added after its siblings. `parentId` null puts it at the top. */
  | { type: "addFolder"; id: string; name: string; parentId: string | null }
  | { type: "renameFolder"; id: string; name: string }
  /**
   * Moves the folder into `parentId` (null: the top), after its new siblings,
   * or at `order` if given. A folder can't go inside itself or a folder
   * inside it.
   */
  | {
      type: "moveFolder";
      id: string;
      parentId: string | null;
      order?: number;
    }
  /**
   * Removes the folder and nothing in it: its folders and articles move up
   * into its parent (or to the top), so no article or document is lost.
   */
  | { type: "removeFolder"; id: string }
  /**
   * A number that changes at events (`Count`). `total` and `of` are
   * alternatives; `of` names another count, not this one.
   */
  | {
      type: "addCount";
      about?: Ref[];
      id: string;
      label: string;
      notes: string;
      total?: number;
      of?: string;
      threshold?: number | "more_than_half";
      direction?: CountDirection;
    }
  /** null clears an optional field. */
  | {
      type: "updateCount";
      about?: Ref[] | null;
      id: string;
      label?: string;
      notes?: string;
      total?: number | null;
      of?: string | null;
      threshold?: number | "more_than_half" | null;
      direction?: CountDirection | null;
    }
  /** Also clears it as another count's total, knowledge of it, and links. */
  | { type: "removeCount"; id: string }
  /**
   * The count's value from event `at`; value null removes it. Without
   * `note`, a value already there keeps its note.
   */
  | {
      type: "setCount";
      id: string;
      at: EventId;
      value: number | null;
      note?: string;
    }
  /**
   * An actor, object or entity (a place, say) takes part in an event, with
   * its part in words.
   * Setting it again replaces the role.
   */
  | { type: "setParticipant"; event: EventId; who: Ref; role: string }
  | { type: "removeParticipant"; event: EventId; who: Ref }
  /**
   * Adds a turn at the end of the drive's life. `into` is only for replaced
   * or flipped, and can't be the drive itself.
   */
  | {
      type: "addDriveTurn";
      drive: string;
      how: DriveTurnHow;
      at?: EventId;
      into?: string;
      note: string;
    }
  /** `index` counts the drive's turns from 0. */
  | { type: "removeDriveTurn"; drive: string; index: number }
  /**
   * Marks one gap on one record (or, with `ref` null, on the whole story) as
   * judged fine, so `storyGaps` stops listing it. Marking it again replaces
   * the reason.
   */
  | { type: "markGapDeliberate"; gap: GapKind; ref: Ref | null; reason: string }
  | { type: "unmarkGapDeliberate"; gap: GapKind; ref: Ref | null }
  | Extract<
      TimelineCommand,
      {
        type:
          | "setEventParent"
          | "setPosition"
          | "constrain"
          | "removeConstraint";
      }
    >;

/** What a beat says in words. */
type BeatText = {
  name: string;
  summary: string;
  purpose: string;
  learns?: string;
  holdsBack?: string;
};

/**
 * The commands that say one thing about the story, which the agent's tools
 * offer. An arrangement is a whole manuscript, worked out by the app.
 */
export type StoryCommandType = Exclude<
  StoryCommand["type"],
  "arrangeManuscript"
>;

/** The story after the command, and the timeline problems the command added. */
export type StoryChange = { story: Story; problems: TimelineProblem[] };

type Refusal = Extract<StoryError, { command: string }>["kind"];
type Checked<T> = Result<T, StoryError>;

/** Applies one command. It never changes `story`. */
export function applyStoryCommand(
  story: Story,
  command: StoryCommand,
  now?: number,
): Result<StoryChange, StoryError> {
  return applyStoryCommands(story, [command], now);
}

/** Compound edits stamp their final result once, so net no-ops write nothing. */
export function applyStoryCommands(
  story: Story,
  commands: readonly StoryCommand[],
  now?: number,
): Result<StoryChange, StoryError> {
  if (now !== undefined && (!Number.isFinite(now) || now < 0))
    return err({
      kind: "invalid_command",
      command: commands[0]?.type ?? "batch",
      message: "Mutation time must be a nonnegative finite timestamp.",
    });
  if (isActiveStory(story))
    return err({
      kind: "invalid_command",
      command: commands[0]?.type ?? "batch",
      message: "Edit the canonical story, never its active projection.",
    });
  let next = story;
  const problems: TimelineProblem[] = [];
  for (const command of commands) {
    const change = applyCommand(next, command);
    if (change.isErr()) return err(change.error);
    next = change.value.story;
    problems.push(...change.value.problems);
  }
  return ok({
    story: now === undefined ? next : stampAuthoredChange(story, next, now),
    problems,
  });
}

function applyCommand(
  story: Story,
  command: StoryCommand,
): Result<StoryChange, StoryError> {
  if (
    story.trash?.length &&
    (command.type === "moveScene" ||
      command.type === "moveBook" ||
      command.type === "moveChapter")
  ) {
    return canonicalMoveIndex(story, command)
      .mapErr(
        (message): StoryError => ({
          kind: "invalid_command",
          command: command.type,
          message,
        }),
      )
      .andThen((index) => applyCanonicalCommand(story, { ...command, index }));
  }
  return applyCanonicalCommand(story, command);
}

function applyCanonicalCommand(
  story: Story,
  command: StoryCommand,
): Result<StoryChange, StoryError> {
  const refuse = (kind: Refusal, message: string) =>
    err<never, StoryError>({ kind, command: command.type, message });
  const kept = (next: Story): Checked<StoryChange> =>
    ok({ story: next, problems: [] });

  /** Refuses the first ID that doesn't exist. */
  const resolve = (
    what: string,
    ids: readonly string[],
    exists: (id: string) => boolean,
  ): Checked<null> => {
    const missing = ids.find((id) => !exists(id));
    return missing === undefined
      ? ok(null)
      : refuse("unknown_id", `${what} ${missing} does not exist`);
  };
  // Validate against what the writer can see, but always edit the originals.
  const active = activeStory(story);
  const available = (ref: Ref) => refExists(active, ref);
  const resolveRefs = (refs: readonly Ref[]): Checked<null> => {
    if (refs.some(({ kind }) => kind === "rule"))
      return refuse(
        "invalid_command",
        "a rule is about the story, so nothing in it can link to one",
      );
    const missing = refs.find((ref) => !available(ref));
    return missing === undefined
      ? ok(null)
      : refuse("unknown_id", `${describeRef(missing)} does not exist`);
  };
  /** Refuses a record that doesn't exist or isn't the kind the gap is about. */
  const gapTarget = (gap: GapKind, ref: Ref | null): Checked<null> => {
    const subject = GAP_SUBJECTS[gap];
    if (ref === null || subject === null) {
      return ref === subject
        ? ok(null)
        : refuse(
            "invalid_command",
            subject === null
              ? `${gap} is about the whole story, not a record`
              : `${gap} is about a ${subject}`,
          );
    }
    return ref.kind !== subject
      ? refuse("invalid_command", `${gap} is about a ${subject}`)
      : resolveRefs([ref]);
  };
  const isActor = (id: string) => has(active.actors, id);
  const isDrive = (id: string) => has(active.drives, id);
  const isScene = (id: string) => has(active.scenes, id);
  const isEvent = (id: string) => has(story.timeline.events, id);
  // List setters receive only visible links. Keep suspended references in
  // their existing slots so an unrelated edit cannot silently unlink them.
  function editLinks<T>(
    previous: T[],
    next: T[],
    visible: (item: T) => boolean,
  ): T[] {
    if (active === story) return next;
    const kept = [...next];
    previous.forEach((item, index) => {
      if (!visible(item)) kept.splice(index, 0, item);
    });
    return kept;
  }
  /** Refuses a blank ID or one already in `items`. */
  const fresh = (
    what: string,
    items: readonly { id: string }[],
    id: string,
  ): Checked<null> =>
    id.trim() === ""
      ? refuse("invalid_command", `${what} ID is empty`)
      : has(items, id) || inTrash(story, { kind: what, id })
        ? refuse("duplicate_id", `${what} ${id} already exists`)
        : ok(null);
  const existing = <T extends { id: string }>(
    what: string,
    items: readonly T[],
    id: string,
  ): Checked<T> => {
    const found = items.find((item) => item.id === id);
    const hidden = () => {
      switch (what) {
        case "actor":
        case "scene":
        case "object":
        case "entity":
        case "drive":
        case "fact":
        case "version":
        case "knowledge":
          return !available({ kind: what, id });
        case "relationship":
          return !has(active.relationships, id);
        case "membership":
          return !has(active.memberships, id);
        default:
          return false;
      }
    };
    return found === undefined || (active !== story && hidden())
      ? refuse("unknown_id", `${what} ${id} does not exist`)
      : ok(found);
  };
  /**
   * Where a new article goes: the folder named, which must exist, the top
   * for null, or its kind's default folder when none is named.
   */
  const filing = (
    kind: ArticleKind,
    folderId: string | null | undefined,
  ): Checked<{ folderId?: string }> => {
    const folder =
      folderId === undefined ? defaultFolder(story, kind) : folderId;
    return folder === null
      ? ok({})
      : resolve("folder", [folder], (id) => has(story.folders, id)).map(() => ({
          folderId: folder,
        }));
  };
  const question = (id: string) =>
    existing("open question", story.openQuestions, id);
  const withQuestion = (
    id: string,
    change: (q: OpenQuestion) => OpenQuestion,
  ) =>
    kept({
      ...story,
      openQuestions: replace(story.openQuestions, id, change),
    });
  /** Applies a timeline command, keeping the problems it adds. */
  const onTimeline = (timelineCommand: TimelineCommand): Checked<StoryChange> =>
    applyTimelineCommandKeepingProblems(story.timeline, timelineCommand, [])
      .mapErr(
        ({ message }): StoryError => ({
          kind: "invalid_command",
          command: command.type,
          message,
        }),
      )
      .map(
        ({ timeline, problems }): StoryChange => ({
          story: { ...story, timeline },
          problems,
        }),
      );

  const beatIndex = (index: number, most: number) =>
    Number.isInteger(index) && index >= 0 && index <= most
      ? ok(null)
      : refuse(
          "invalid_command",
          `index must be a whole number from 0 to ${most}`,
        );
  /** Changes one beat of a scene that is there and not in Trash. */
  const onBeat = (
    sceneId: string,
    id: string,
    change: (beat: Beat) => Beat,
  ): Checked<StoryChange> =>
    existing("scene", story.scenes, sceneId).andThen(() =>
      beatNamed(story, { sceneId, id }) === undefined
        ? refuse("unknown_id", `beat ${id} does not exist in scene ${sceneId}`)
        : kept({
            ...story,
            beats: story.beats.map((beat) =>
              beat.sceneId === sceneId && beat.id === id
                ? trimBeat(change(beat))
                : beat,
            ),
          }),
    );

  switch (command.type) {
    case "removeDocument": {
      if (!command.id.trim() || /[\ud800-\udfff]/u.test(command.id))
        return refuse("invalid_command", "Invalid document ID.");
      if (isScratchpadId(command.id) || ownedDocuments(story).has(command.id))
        return refuse(
          "invalid_command",
          "Only loose documents can be removed directly. Use the scene or article owner.",
        );
      const target: TrashTarget = { kind: "document", id: command.id };
      return kept(
        inTrash(story, target)
          ? story
          : { ...story, trash: [...(story.trash ?? []), target] },
      );
    }
    case "restoreScene":
    case "restoreActor":
    case "restoreObject":
    case "restoreEntity":
    case "restoreDocument": {
      const kind = command.type.slice(7).toLowerCase() as TrashTarget["kind"];
      // Sync can deliver the marker before its owner. Recheck inside the
      // serialized command even if the row was available when listed.
      if (
        kind !== "document" &&
        inTrash(story, { kind, id: command.id }) &&
        !refExists(story, { kind, id: command.id })
      )
        return refuse(
          "unknown_id",
          "This record has not arrived on this device yet.",
        );
      const trash = (story.trash ?? []).filter(
        (t) => t.kind !== kind || t.id !== command.id,
      );
      const { trash: _removed, ...rest } = story;
      return kept(trash.length ? { ...rest, trash } : rest);
    }
    case "setWorldMetadata":
    case "setBookMetadata":
    case "setArticleMetadata":
    case "setSceneMetadata":
    case "setFolderMetadata": {
      const { type, ...given } = command;
      const fields =
        type === "setWorldMetadata" || type === "setBookMetadata"
          ? CRAFT_FIELDS
          : type === "setArticleMetadata"
            ? ARTICLE_FIELDS
            : type === "setSceneMetadata"
              ? SCENE_FIELDS
              : FOLDER_FIELDS;
      const patch = Object.fromEntries(
        Object.entries(given).filter(([key]) => Object.hasOwn(fields, key)),
      );
      const valid = readMetadata(
        Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== null)),
        type,
        fields,
      );
      if (valid.isErr()) return refuse("invalid_command", valid.error);
      if (command.type === "setWorldMetadata")
        return kept(patchMetadata(story, patch));
      if (command.type === "setArticleMetadata") {
        if (!isArticleRef(command.ref))
          return refuse(
            "invalid_command",
            "Metadata needs an actor, object or entity.",
          );
        const ref = command.ref;
        return resolveRefs([ref]).andThen(() =>
          kept(
            withArticleChange(story, ref, (article) =>
              patchMetadata(article, patch),
            ),
          ),
        );
      }
      const key =
        command.type === "setBookMetadata"
          ? "books"
          : command.type === "setSceneMetadata"
            ? "scenes"
            : "folders";
      if (!has(active[key], command.id))
        return refuse("unknown_id", `${key} ${command.id} does not exist`);
      return kept({
        ...story,
        [key]: story[key].map((record) =>
          record.id === command.id ? patchMetadata(record, patch) : record,
        ),
      });
    }
    case "setPremise":
      return kept({ ...story, premise: command.premise });

    case "setEraConfig": {
      const { eraConfig: _, ...rest } = story;
      const eras = command.eras.map((era) => ({
        ...era,
        label: era.label.trim(),
        name: era.name.trim(),
      }));
      const problem = eraProblem(eras);
      if (problem !== undefined)
        return refuse("invalid_command", problem.message);
      return kept(eras.length === 0 ? rest : { ...rest, eraConfig: { eras } });
    }

    case "addActor": {
      const { id, name, kind, notes, folderId } = command;
      return fresh("actor", story.actors, id)
        .andThen(() => filing(kind, folderId))
        .andThen((filed) =>
          kept({
            ...story,
            actors: [...story.actors, { id, name, kind, notes, ...filed }],
          }),
        );
    }

    case "updateActor":
      return existing("actor", story.actors, command.id).andThen((actor) =>
        kept({
          ...story,
          actors: replace(story.actors, actor.id, () => ({
            ...actor,
            name: command.name ?? actor.name,
            kind: command.kind ?? actor.kind,
            notes: command.notes ?? actor.notes,
          })),
        }),
      );

    case "removeActor": {
      const id = command.id;
      const documentId = story.actors.find((r) => r.id === id)?.documentId;
      const target: TrashTarget = {
        kind: "actor",
        id,
        ...(documentId === undefined ? {} : { documentId }),
      };
      if (!has(story.actors, id))
        return refuse("unknown_id", `actor ${id} does not exist`);
      return kept(
        inTrash(story, target)
          ? story
          : { ...story, trash: [...(story.trash ?? []), target] },
      );
    }

    case "setRelationship": {
      const { type: _, ...fields } = command;
      const tie = normalizedRelationship(fields);
      if (!tie.id.trim() || !tie.kind || tie.inverseKind === "")
        return refuse(
          "invalid_command",
          "A relationship needs an ID and nonempty predicates.",
        );
      const found = has(story.relationships, tie.id);
      if (found && !has(active.relationships, tie.id))
        return refuse("unknown_id", `relationship ${tie.id} is suspended`);
      return resolveRefs([tie.from, tie.to])
        .andThen(() =>
          resolve(
            "event",
            [tie.since, tie.until].filter((e) => e !== undefined),
            isEvent,
          ),
        )
        .andThen(() =>
          kept({
            ...story,
            relationships: found
              ? replace(story.relationships, tie.id, () => tie)
              : [...story.relationships, tie],
          }),
        );
    }
    case "removeRelationship":
      return existing("relationship", story.relationships, command.id).andThen(
        () =>
          kept({
            ...story,
            relationships: story.relationships.filter(
              (r) => r.id !== command.id,
            ),
          }),
      );
    case "setEntityState":
    case "removeEntityState": {
      const attribute = normalizeStateAttribute(command.attribute);
      if (!attribute)
        return refuse("invalid_command", "A state needs an attribute.");
      const key = JSON.stringify(ENTITY_STATE_KEY(command));
      const matches = (s: EntityState) =>
        JSON.stringify(ENTITY_STATE_KEY(s)) === key;
      const found = story.entityStates.find(matches);
      if (found && !active.entityStates.some(matches))
        return refuse("unknown_id", "This state is suspended.");
      if (command.type === "removeEntityState")
        return found
          ? kept({
              ...story,
              entityStates: story.entityStates.filter((s) => s !== found),
            })
          : refuse("unknown_id", "This state does not exist.");
      const { type: _, ...fields } = command;
      if (!fields.id.trim())
        return refuse("invalid_command", "State ID is empty.");
      const next = { ...fields, attribute };
      return resolveRefs([
        next.subject,
        ...(typeof next.value === "string" ? [] : [next.value]),
      ])
        .andThen(() =>
          resolve(
            "event",
            next.event === undefined ? [] : [next.event],
            isEvent,
          ),
        )
        .andThen(() =>
          kept({
            ...story,
            entityStates: found
              ? story.entityStates.map((s) => (s === found ? next : s))
              : [...story.entityStates, next],
          }),
        );
    }
    case "setEtude": {
      const { type: _, trajectory, ...rest } = command;
      const etude: Etude = trajectory?.trim() ? { ...rest, trajectory } : rest;
      if (!etude.id.trim())
        return refuse("invalid_command", "Etude ID is empty.");
      return resolve(
        "event",
        [etude.since, etude.until].filter((e) => e !== undefined),
        isEvent,
      ).andThen(() =>
        kept({
          ...story,
          etudes: has(story.etudes, etude.id)
            ? replace(story.etudes, etude.id, () => etude)
            : [...story.etudes, etude],
        }),
      );
    }
    case "removeEtude":
      return existing("etude", story.etudes, command.id).andThen(() =>
        kept({
          ...story,
          etudes: story.etudes.filter((e) => e.id !== command.id),
          etudeLinks: story.etudeLinks.filter((l) => l.etudeId !== command.id),
        }),
      );
    case "setEtudeLink":
    case "removeEtudeLink": {
      const { etudeId, target } = command;
      if (!etudeTarget(target))
        return refuse("invalid_command", "Invalid Etude target.");
      const key = JSON.stringify(ETUDE_LINK_KEY(command));
      const found = story.etudeLinks.find(
        (l) => JSON.stringify(ETUDE_LINK_KEY(l)) === key,
      );
      // Concurrent deletion can leave a link whose target no longer exists.
      if (
        command.type === "removeEtudeLink" &&
        refExists(story, target) &&
        !available(target)
      )
        return refuse("unknown_id", "This Etude link is suspended.");
      if (command.type === "removeEtudeLink")
        return found
          ? kept({
              ...story,
              etudeLinks: story.etudeLinks.filter((l) => l !== found),
            })
          : refuse("unknown_id", "This Etude link does not exist.");
      return existing("etude", story.etudes, etudeId)
        .andThen(() => resolveRefs([target]))
        .andThen(() => {
          return kept(
            found
              ? story
              : {
                  ...story,
                  etudeLinks: [...story.etudeLinks, { etudeId, target }],
                },
          );
        });
    }
    case "addMembership": {
      const { id, member, group, since, until } = command;
      return fresh("membership", story.memberships, id)
        .andThen(() => resolve("actor", [member, group], isActor))
        .andThen(() =>
          member === group
            ? refuse("self_relation", `actor ${member} can't belong to itself`)
            : resolve(
                "event",
                [since, until].filter((e) => e !== undefined),
                isEvent,
              ),
        )
        .andThen(() =>
          kept({
            ...story,
            memberships: [
              ...story.memberships,
              {
                id,
                member,
                group,
                ...(since === undefined ? {} : { since }),
                ...(until === undefined ? {} : { until }),
              },
            ],
          }),
        );
    }

    case "updateMembership": {
      const { id, since, until } = command;
      return existing("membership", story.memberships, id)
        .andThen((m) =>
          resolve(
            "event",
            [since, until].filter((e) => typeof e === "string"),
            isEvent,
          ).map(() => m),
        )
        .andThen(({ since: oldSince, until: oldUntil, ...m }) => {
          const from = since === undefined ? oldSince : (since ?? undefined);
          const to = until === undefined ? oldUntil : (until ?? undefined);
          return kept({
            ...story,
            memberships: replace(story.memberships, id, () => ({
              ...m,
              ...(from === undefined ? {} : { since: from }),
              ...(to === undefined ? {} : { until: to }),
            })),
          });
        });
    }

    case "removeMembership": {
      const { id } = command;
      return existing("membership", story.memberships, id).andThen(() =>
        kept({
          ...story,
          memberships: story.memberships.filter((m) => m.id !== id),
        }),
      );
    }

    case "addDrive": {
      const { id, actorId, want, stakes, method } = command;
      return fresh("drive", story.drives, id)
        .andThen(() =>
          resolve("actor", actorId === null ? [] : [actorId], isActor),
        )
        .andThen(() =>
          kept({
            ...story,
            drives: [
              ...story.drives,
              {
                id,
                actorId,
                want,
                stakes,
                method,
                origins: [],
                relations: [],
                turns: [],
              },
            ],
          }),
        );
    }

    case "updateDrive": {
      const { actorId } = command;
      return existing("drive", story.drives, command.id)
        .andThen((drive) =>
          resolve(
            "actor",
            actorId === undefined || actorId === null ? [] : [actorId],
            isActor,
          ).map(() => drive),
        )
        .andThen((drive) =>
          kept({
            ...story,
            drives: replace(story.drives, drive.id, () => ({
              ...drive,
              actorId: actorId === undefined ? drive.actorId : actorId,
              want: command.want ?? drive.want,
              stakes: command.stakes ?? drive.stakes,
              method: command.method ?? drive.method,
            })),
          }),
        );
    }

    case "removeDrive": {
      const { id } = command;
      return existing("drive", story.drives, id).andThen(() =>
        kept(
          withoutRefs(
            {
              ...story,
              drives: story.drives
                .filter((drive) => drive.id !== id)
                .map((drive) => ({
                  ...drive,
                  relations: drive.relations.filter(({ to }) => to !== id),
                })),
              scenes: story.scenes.map((scene) => ({
                ...scene,
                pressures: without(scene.pressures, id),
              })),
              beats: story.beats.map((beat) =>
                beat.pressures?.includes(id)
                  ? trimBeat({
                      ...beat,
                      pressures: without(beat.pressures, id),
                    })
                  : beat,
              ),
            },
            (ref) => ref.kind === "drive" && ref.id === id,
          ),
        ),
      );
    }

    case "setDriveOrigins":
      return existing("drive", story.drives, command.id)
        .andThen(() => resolve("event", command.origins, isEvent))
        .andThen(() =>
          kept({
            ...story,
            drives: replace(story.drives, command.id, (drive) => ({
              ...drive,
              origins: command.origins,
            })),
          }),
        );

    case "relateDrives": {
      const { from, to, relation } = command;
      return resolve("drive", [from, to], isDrive)
        .andThen(() =>
          from === to
            ? refuse("self_relation", `drive ${from} cannot relate to itself`)
            : relationBetween(story, from, to)
              ? refuse(
                  "relation_exists",
                  `drives ${from} and ${to} are already related`,
                )
              : ok(null),
        )
        .andThen(() =>
          kept({
            ...story,
            drives: replace(story.drives, from, (drive) => ({
              ...drive,
              relations: [...drive.relations, { to, type: relation }],
            })),
          }),
        );
    }

    case "unrelateDrives": {
      const { a, b } = command;
      return resolve("drive", [a, b], isDrive)
        .andThen(() =>
          relationBetween(story, a, b)
            ? ok(null)
            : refuse("invalid_command", `drives ${a} and ${b} are not related`),
        )
        .andThen(() =>
          kept({
            ...story,
            drives: story.drives.map((drive) =>
              drive.id === a || drive.id === b
                ? {
                    ...drive,
                    relations: drive.relations.filter(
                      ({ to }) => to !== (drive.id === a ? b : a),
                    ),
                  }
                : drive,
            ),
          }),
        );
    }

    case "addFact": {
      const { id, text, about } = command;
      return fresh("fact", story.facts, id)
        .andThen(() => resolveRefs(about))
        .andThen(() =>
          kept({ ...story, facts: [...story.facts, { id, text, about }] }),
        );
    }

    case "updateFact":
      return existing("fact", story.facts, command.id)
        .andThen((fact) => resolveRefs(command.about ?? []).map(() => fact))
        .andThen((fact) =>
          kept({
            ...story,
            facts: replace(story.facts, fact.id, () => ({
              ...fact,
              text: command.text ?? fact.text,
              about: command.about ?? fact.about,
            })),
          }),
        );

    case "removeFact": {
      const { id } = command;
      return existing("fact", story.facts, id).andThen(() =>
        kept(
          withoutRefs(
            { ...story, facts: story.facts.filter((fact) => fact.id !== id) },
            (ref) => ref.kind === "fact" && ref.id === id,
          ),
        ),
      );
    }

    case "addReaderQuestion": {
      const { id, question } = command;
      return fresh("reader question", story.readerQuestions, id).andThen(() =>
        kept({
          ...story,
          readerQuestions: [...story.readerQuestions, { id, question }],
        }),
      );
    }

    case "updateReaderQuestion":
      return existing(
        "reader question",
        story.readerQuestions,
        command.id,
      ).andThen(() =>
        kept({
          ...story,
          readerQuestions: replace(story.readerQuestions, command.id, (q) => ({
            ...q,
            question: command.question,
          })),
        }),
      );

    case "removeReaderQuestion": {
      const { id } = command;
      return existing("reader question", story.readerQuestions, id).andThen(
        () =>
          kept(
            withoutRefs(
              {
                ...story,
                readerQuestions: story.readerQuestions.filter(
                  (q) => q.id !== id,
                ),
              },
              (ref) => ref.kind === "readerQuestion" && ref.id === id,
            ),
          ),
      );
    }

    case "setReaderQuestionScenes": {
      const { id, opensAt, answeredAt } = command;
      // The editor sends both ends. An absent hidden end should survive
      // when the writer edits the other one.
      const preserve = (id: string | undefined): id is string =>
        id !== undefined && has(story.scenes, id) && !isScene(id);
      return existing("reader question", story.readerQuestions, id)
        .andThen(() =>
          resolve(
            "scene",
            [opensAt, answeredAt].filter((scene) => scene !== null),
            isScene,
          ),
        )
        .andThen(() =>
          kept({
            ...story,
            readerQuestions: replace(story.readerQuestions, id, (q) => ({
              id: q.id,
              question: q.question,
              ...(opensAt !== null
                ? { opensAt }
                : preserve(q.opensAt)
                  ? { opensAt: q.opensAt }
                  : {}),
              ...(answeredAt !== null
                ? { answeredAt }
                : preserve(q.answeredAt)
                  ? { answeredAt: q.answeredAt }
                  : {}),
            })),
          }),
        );
    }

    case "addRule":
    case "updateRule": {
      const { type, id, name, description, code, enabled, tags } = command;
      if (code !== undefined && code.length > MAX_RULE_CODE)
        return refuse(
          "invalid_command",
          `a rule's code can have at most ${MAX_RULE_CODE} characters`,
        );
      const labels =
        tags === undefined
          ? undefined
          : [...new Set(tags.map((tag) => tag.trim()))].filter(Boolean);
      const written = (rule: StoryRule): StoryRule => {
        const { tags: had, ...rest } = rule;
        const kept = labels ?? had ?? [];
        return {
          ...rest,
          name: name ?? rule.name,
          description: description ?? rule.description,
          enabled: enabled ?? rule.enabled,
          code: code ?? rule.code,
          ...(kept.length === 0 ? {} : { tags: kept }),
        };
      };
      return type === "addRule"
        ? fresh("rule", story.rules, id).andThen(() =>
            kept({
              ...story,
              rules: [
                ...story.rules,
                written({
                  id,
                  name: "",
                  description: "",
                  enabled: true,
                  code: "",
                }),
              ],
            }),
          )
        : existing("rule", story.rules, id).andThen(() =>
            kept({ ...story, rules: replace(story.rules, id, written) }),
          );
    }
    // Nothing links to a rule, so nothing else goes with it.
    case "removeRule":
      return existing("rule", story.rules, command.id).andThen(() =>
        kept({
          ...story,
          rules: story.rules.filter(({ id }) => id !== command.id),
        }),
      );

    case "addScene": {
      const { id, title, summary } = command;
      return fresh("scene", story.scenes, id)
        .andThen(() =>
          // The ID names the scene's prose file.
          /^\.*$|[/\\]/.test(id)
            ? refuse(
                "invalid_command",
                `scene ID ${id} can't name a file: use letters, digits and dashes`,
              )
            : ok(null),
        )
        .andThen(() =>
          kept({
            ...story,
            scenes: [
              ...story.scenes,
              {
                id,
                title,
                summary,
                actors: [],
                depicts: [],
                pressures: [],
                reveals: [],
                implies: [],
                withholds: [],
                plants: [],
                paysOff: [],
              },
            ],
          }),
        );
    }

    case "updateScene":
      return existing("scene", story.scenes, command.id).andThen((scene) =>
        kept({
          ...story,
          scenes: replace(story.scenes, scene.id, () => ({
            ...scene,
            title: command.title ?? scene.title,
            summary: command.summary ?? scene.summary,
          })),
        }),
      );

    case "removeScene": {
      const id = command.id;
      const documentId = story.scenes.find((r) => r.id === id)?.documentId;
      const target: TrashTarget = {
        kind: "scene",
        id,
        ...(documentId === undefined ? {} : { documentId }),
      };
      if (!has(story.scenes, id))
        return refuse("unknown_id", `scene ${id} does not exist`);
      return kept(
        inTrash(story, target)
          ? story
          : { ...story, trash: [...(story.trash ?? []), target] },
      );
    }

    case "moveScene": {
      const { id, index } = command;
      return existing("scene", story.scenes, id).andThen((scene) => {
        if (
          !Number.isInteger(index) ||
          index < 0 ||
          index >= story.scenes.length
        ) {
          return refuse(
            "invalid_command",
            `index must be a whole number from 0 to ${story.scenes.length - 1}`,
          );
        }
        if (
          (command.bookId === undefined) !==
          (command.chapterId === undefined)
        )
          return refuse(
            "invalid_command",
            "An explicit move requires both bookId and chapterId (null clears either).",
          );
        const to =
          command.bookId === undefined
            ? passedMembership(story, scene, index)
            : { bookId: command.bookId, chapterId: command.chapterId ?? null };
        const membership = to
          ? sceneMembership(story, scene, to.bookId, to.chapterId)
          : ok(scene);
        return membership
          .mapErr(
            (message): StoryError => ({
              kind: "invalid_command",
              command: command.type,
              message,
            }),
          )
          .andThen((moved) => {
            const others = story.scenes.filter((s) => s.id !== id);
            const next = {
              ...story,
              scenes: [
                ...others.slice(0, index),
                moved,
                ...others.slice(index),
              ],
            };
            const problem = containerProblem(next);
            return problem
              ? refuse("invalid_command", problem)
              : kept(preserveSiblingPlacement(story, next, [scene]));
          });
      });
    }

    case "arrangeManuscript": {
      const arranged = rearrange(story, command);
      return typeof arranged === "string"
        ? refuse("invalid_command", arranged)
        : kept(arranged);
    }

    case "setSceneActors":
      return existing("scene", story.scenes, command.id)
        .andThen(() => resolve("actor", command.actors, isActor))
        .andThen(() =>
          kept({
            ...story,
            scenes: replace(story.scenes, command.id, (scene) => ({
              ...scene,
              actors: editLinks(scene.actors, command.actors, isActor),
            })),
          }),
        );

    case "setSceneViewpoint": {
      const { id, actor } = command;
      return existing("scene", story.scenes, id)
        .andThen(() => resolve("actor", actor === null ? [] : [actor], isActor))
        .andThen(() =>
          kept({
            ...story,
            scenes: replace(story.scenes, id, ({ viewpoint: _, ...scene }) => ({
              ...scene,
              ...(actor === null ? {} : { viewpoint: actor }),
            })),
          }),
        );
    }

    case "setSceneDocument": {
      const { id, documentId } = command;
      if (documentId !== null && trashedDocuments(story).has(documentId))
        return refuse(
          "invalid_command",
          "Restore the document owner before linking its prose.",
        );
      if (isScratchpadId(documentId))
        return refuse(
          "invalid_command",
          "The World Scratchpad cannot be scene prose.",
        );
      const sharing =
        documentId === null
          ? undefined
          : story.scenes.find(
              (scene) => scene.id !== id && scene.documentId === documentId,
            );
      return existing("scene", story.scenes, id)
        .andThen(() =>
          documentId !== null && documentId.trim() === ""
            ? refuse("invalid_command", "document ID is empty")
            : sharing !== undefined
              ? refuse(
                  "duplicate_id",
                  `document ${documentId} is already the prose of scene ${sharing.id}`,
                )
              : ok(null),
        )
        .andThen(() =>
          kept({
            ...story,
            scenes: replace(
              story.scenes,
              id,
              ({ documentId: _, ...scene }) => ({
                ...scene,
                ...(documentId === null ? {} : { documentId }),
              }),
            ),
          }),
        );
    }

    case "setSceneChapter":
      if (!isScene(command.id))
        return refuse("unknown_id", `scene ${command.id} does not exist`);
      return setLegacySceneChapter(
        story,
        command.id,
        command.book,
        command.chapter,
      )
        .mapErr(
          (message): StoryError => ({
            kind: "invalid_command",
            command: command.type,
            message,
          }),
        )
        .andThen(kept);

    case "addBook":
    case "addChapter":
    case "updateBook":
    case "updateChapter":
    case "moveBook":
    case "moveChapter":
    case "removeBook":
    case "removeChapter":
      return applyContainerCommand(story, command)
        .mapErr(
          (message): StoryError => ({
            kind: "invalid_command",
            command: command.type,
            message,
          }),
        )
        .andThen(kept);

    case "setSceneEvents":
      return existing("scene", story.scenes, command.id)
        .andThen(() => resolve("event", command.depicts, isEvent))
        .andThen(() =>
          kept({
            ...story,
            scenes: replace(story.scenes, command.id, (scene) => ({
              ...scene,
              depicts: command.depicts,
            })),
          }),
        );

    case "setScenePressures":
      return existing("scene", story.scenes, command.id)
        .andThen(() => resolve("drive", command.pressures, isDrive))
        .andThen(() =>
          kept({
            ...story,
            scenes: replace(story.scenes, command.id, (scene) => ({
              ...scene,
              pressures: editLinks(scene.pressures, command.pressures, isDrive),
            })),
          }),
        );

    case "setSceneLinks":
      return existing("scene", story.scenes, command.id)
        .andThen(() => resolveRefs(command.refs))
        .andThen(() =>
          kept({
            ...story,
            scenes: replace(story.scenes, command.id, (scene) => ({
              ...scene,
              [command.how]: editLinks(
                scene[command.how],
                uniqueRefs(command.refs),
                available,
              ),
            })),
          }),
        );

    case "setSceneReliesOn":
      return existing("scene", story.scenes, command.id)
        .andThen(() => resolveRefs(command.refs))
        .andThen(() =>
          kept({
            ...story,
            scenes: replace(story.scenes, command.id, (scene) =>
              withReliesOn(
                scene,
                editLinks(
                  scene.reliesOn ?? [],
                  uniqueRefs(command.refs),
                  available,
                ),
              ),
            ),
          }),
        );

    case "addBeat": {
      const { type: _, index, ...beat } = command;
      const { sceneId, id } = beat;
      const listed = beatsOfScene(story, sceneId).map((b) => b.id);
      const at = index ?? listed.length;
      return existing("scene", story.scenes, sceneId)
        .andThen(() =>
          id.trim() === ""
            ? refuse("invalid_command", "beat ID is empty")
            : listed.includes(id)
              ? refuse(
                  "duplicate_id",
                  `beat ${id} already exists in scene ${sceneId}`,
                )
              : beatIndex(at, listed.length),
        )
        .andThen(() =>
          kept({
            ...story,
            scenes: replace(story.scenes, sceneId, (scene) =>
              withBeats(scene, [
                ...listed.slice(0, at),
                id,
                ...listed.slice(at),
              ]),
            ),
            beats: [...story.beats, trimBeat(beat)],
          }),
        );
    }

    case "setBeat": {
      const { type: _, sceneId, id, outdated, ...fields } = command;
      const given = Object.fromEntries(
        Object.entries(fields).filter(([, value]) => value !== undefined),
      );
      return onBeat(sceneId, id, ({ outdated: was, ...beat }) => ({
        ...beat,
        ...given,
        ...((outdated ?? was) ? { outdated: true as const } : {}),
      }));
    }

    case "setBeatLinks":
      return resolveRefs(command.refs).andThen(() =>
        onBeat(command.sceneId, command.id, (beat) => ({
          ...beat,
          [command.how]: editLinks(
            beat[command.how] ?? [],
            uniqueRefs(command.refs),
            available,
          ),
        })),
      );

    case "setBeatEvents":
      return resolve("event", command.depicts, isEvent).andThen(() =>
        onBeat(command.sceneId, command.id, (beat) => ({
          ...beat,
          depicts: unique(command.depicts),
        })),
      );

    case "setBeatPressures":
      return resolve("drive", command.pressures, isDrive).andThen(() =>
        onBeat(command.sceneId, command.id, (beat) => ({
          ...beat,
          pressures: editLinks(
            beat.pressures ?? [],
            unique(command.pressures),
            isDrive,
          ),
        })),
      );

    case "moveBeat": {
      const { sceneId, id, index } = command;
      const others = beatsOfScene(story, sceneId)
        .map((b) => b.id)
        .filter((other) => other !== id);
      return onBeat(sceneId, id, (beat) => beat)
        .andThen(() => beatIndex(index, others.length))
        .andThen(() =>
          kept({
            ...story,
            scenes: replace(story.scenes, sceneId, (scene) =>
              withBeats(scene, [
                ...others.slice(0, index),
                id,
                ...others.slice(index),
              ]),
            ),
          }),
        );
    }

    case "removeBeat": {
      const { sceneId, id } = command;
      const gone: Ref = { kind: "beat", sceneId, id };
      return onBeat(sceneId, id, (beat) => beat).andThen(() =>
        kept(
          withoutRefs(
            {
              ...story,
              scenes: replace(story.scenes, sceneId, (scene) =>
                withBeats(scene, without(scene.beats ?? [], id)),
              ),
              beats: story.beats.filter(
                (b) => !sameRef(gone, { kind: "beat", ...b }),
              ),
            },
            (ref) => sameRef(ref, gone),
          ),
        ),
      );
    }

    case "addOpenQuestion": {
      const { id, question, about, conflict } = command;
      return fresh("open question", story.openQuestions, id)
        .andThen(() => resolveRefs(about))
        .andThen(() =>
          kept({
            ...story,
            openQuestions: [
              ...story.openQuestions,
              { id, question, about, candidates: [], conflict },
            ],
          }),
        );
    }

    case "updateOpenQuestion":
      return question(command.id)
        .andThen((q) => resolveRefs(command.about ?? []).map(() => q))
        .andThen((q) =>
          withQuestion(q.id, () => ({
            ...q,
            question: command.question ?? q.question,
            about: command.about
              ? editLinks(q.about, command.about, available)
              : q.about,
            conflict: command.conflict ?? q.conflict,
          })),
        );

    case "removeOpenQuestion": {
      const { id } = command;
      return question(id).andThen(() =>
        kept(
          withoutRefs(
            {
              ...story,
              openQuestions: story.openQuestions.filter((q) => q.id !== id),
            },
            (ref) =>
              ref.kind === "candidate"
                ? ref.questionId === id
                : ref.kind === "openQuestion" && ref.id === id,
          ),
        ),
      );
    }

    case "addCandidate": {
      const { questionId, id, answer, touches } = command;
      return question(questionId)
        .andThen((q) => fresh("candidate", q.candidates, id).map(() => q))
        .andThen((q) => resolveRefs(touches).map(() => q))
        .andThen((q) =>
          withQuestion(q.id, () => ({
            ...q,
            candidates: [...q.candidates, { id, answer, touches }],
          })),
        );
    }

    case "updateCandidate": {
      const { questionId, id } = command;
      return question(questionId)
        .andThen((q) => existing("candidate", q.candidates, id))
        .andThen((candidate) =>
          resolveRefs(command.touches ?? []).map(() => candidate),
        )
        .andThen((candidate) =>
          withQuestion(questionId, (q) => ({
            ...q,
            candidates: replace(q.candidates, id, () => ({
              ...candidate,
              answer: command.answer ?? candidate.answer,
              touches: command.touches
                ? editLinks(candidate.touches, command.touches, available)
                : candidate.touches,
            })),
          })),
        );
    }

    case "removeCandidate": {
      const { questionId, id } = command;
      return question(questionId)
        .andThen((q) => existing("candidate", q.candidates, id))
        .andThen(() => {
          const removed = withQuestion(questionId, (q) => {
            const { answer, ...rest } = q.answer === id ? superseding(q) : q;
            return {
              ...rest,
              candidates: q.candidates.filter((c) => c.id !== id),
              ...(answer === undefined || answer === id ? {} : { answer }),
            };
          });
          return removed.map(({ story: next }) => ({
            story: withoutRefs(
              next,
              (ref) =>
                ref.kind === "candidate" &&
                ref.questionId === questionId &&
                ref.id === id,
            ),
            problems: [],
          }));
        });
    }

    case "answerOpenQuestion":
      return question(command.id)
        .andThen((q) =>
          existing("candidate", q.candidates, command.candidateId),
        )
        .andThen(() =>
          withQuestion(command.id, (q) => {
            const answered =
              q.answer === command.candidateId
                ? q
                : superseding(q, command.candidateId);
            return {
              ...answered,
              answer: command.candidateId,
              candidates: answered.candidates.map(({ rejected, ...c }) =>
                c.id === command.candidateId || rejected === undefined
                  ? c
                  : { ...c, rejected },
              ),
            };
          }),
        );

    case "unanswerOpenQuestion":
      return question(command.id).andThen(() =>
        withQuestion(command.id, (q) => {
          const { answer: _, ...rest } = superseding(q);
          return rest;
        }),
      );

    case "rejectCandidate": {
      const { questionId, id, reason } = command;
      return question(questionId)
        .andThen((q) =>
          existing("candidate", q.candidates, id).andThen(() =>
            reason !== null && isAnswered(q) && q.answer === id
              ? refuse(
                  "invalid_command",
                  `candidate ${id} is the chosen answer to ${questionId}: answer with another or unanswer it first`,
                )
              : ok(null),
          ),
        )
        .andThen(() =>
          withQuestion(questionId, (q) => ({
            ...q,
            candidates: replace(q.candidates, id, ({ rejected: _, ...c }) =>
              reason === null ? c : { ...c, rejected: reason },
            ),
          })),
        );
    }

    case "leaveForReader":
      return question(command.id).andThen(() =>
        withQuestion(command.id, ({ leftOpen: _, ...q }) =>
          command.reason === null ? q : { ...q, leftOpen: command.reason },
        ),
      );

    case "addEvent": {
      const { id, label, summary } = command;
      return fresh("event", story.timeline.events, id)
        .andThen(() => onTimeline({ type: "addEvent", id, label }))
        .map(({ story: next, problems }) => ({
          story: {
            ...next,
            timeline: {
              ...next.timeline,
              events: replace(next.timeline.events, id, (event) => ({
                ...event,
                summary,
              })),
            },
          },
          problems,
        }));
    }

    case "describeEvent":
      return existing("event", story.timeline.events, command.id).andThen(
        (event) =>
          kept({
            ...story,
            timeline: {
              ...story.timeline,
              events: replace(story.timeline.events, event.id, () => ({
                ...event,
                label: command.label ?? event.label,
                summary: command.summary ?? event.summary,
              })),
            },
          }),
      );

    case "setEventDetails": {
      const { id, tags, location, canon } = command;
      return existing("event", story.timeline.events, id)
        .andThen(() => resolveRefs(location ? [location] : []))
        .andThen(() =>
          kept({
            ...story,
            timeline: {
              ...story.timeline,
              events: replace(story.timeline.events, id, (event) =>
                patchMetadata(event, {
                  tags: tags?.length === 0 ? null : tags,
                  location,
                  canon: canon === false ? null : canon,
                }),
              ),
            },
          }),
        );
    }

    case "removeEvent": {
      const { id } = command;
      const { timeline } = story;
      return existing("event", timeline.events, id).andThen(() =>
        kept(
          withoutRefs(
            {
              ...story,
              drives: story.drives.map((drive) => ({
                ...drive,
                origins: without(drive.origins, id),
              })),
              scenes: story.scenes.map((scene) => ({
                ...scene,
                depicts: without(scene.depicts, id),
              })),
              beats: story.beats.map((beat) =>
                beat.depicts?.includes(id)
                  ? trimBeat({ ...beat, depicts: without(beat.depicts, id) })
                  : beat,
              ),
              causes: story.causes.filter(
                ({ cause, effect }) => cause !== id && effect !== id,
              ),
              timeline: {
                ...timeline,
                events: withoutEvent(timeline.events, id),
                positions: timeline.positions.filter((p) => p.event !== id),
                constraints: timeline.constraints.filter(
                  ({ a, b }) => a !== id && b !== id,
                ),
                correspondences: timeline.correspondences.filter(
                  ({ from, to }) => from !== id && to !== id,
                ),
              },
            },
            (ref) => ref.kind === "event" && ref.id === id,
          ),
        ),
      );
    }

    case "addVersion": {
      const { id, event, text, by } = command;
      return fresh("version", story.versions, id)
        .andThen(() => resolve("event", [event], isEvent))
        .andThen(() => resolve("actor", by, isActor))
        .andThen(() =>
          kept({
            ...story,
            versions: [...story.versions, { id, event, text, by: unique(by) }],
          }),
        );
    }

    case "updateVersion": {
      const { id, event, text, by } = command;
      return existing("version", story.versions, id)
        .andThen((version) =>
          resolve("event", event === undefined ? [] : [event], isEvent)
            .andThen(() => resolve("actor", by ?? [], isActor))
            .map(() => version),
        )
        .andThen((version) =>
          kept({
            ...story,
            versions: replace(story.versions, id, () => ({
              ...version,
              event: event ?? version.event,
              text: text ?? version.text,
              by: by === undefined ? version.by : unique(by),
            })),
          }),
        );
    }

    case "removeVersion": {
      const { id } = command;
      return existing("version", story.versions, id).andThen(() =>
        kept(
          withoutRefs(story, (ref) => ref.kind === "version" && ref.id === id),
        ),
      );
    }

    case "addKnowledge": {
      const { id, actor, how, what, since, until } = command;
      return fresh("knowledge", story.knowledge, id)
        .andThen(() => resolve("actor", [actor], isActor))
        .andThen(() =>
          what.kind === "knowledge" && what.id === id
            ? refuse("self_relation", `knowledge ${id} can't be of itself`)
            : resolveRefs([what]),
        )
        .andThen(() =>
          resolve(
            "event",
            [since, until].filter((e) => e !== undefined),
            isEvent,
          ),
        )
        .andThen(() =>
          kept({
            ...story,
            knowledge: [
              ...story.knowledge,
              {
                id,
                actor,
                how,
                what,
                ...(since === undefined ? {} : { since }),
                ...(until === undefined ? {} : { until }),
              },
            ],
          }),
        );
    }

    case "updateKnowledge": {
      const { id, how, what, since, until } = command;
      return existing("knowledge", story.knowledge, id)
        .andThen((k) =>
          (what !== undefined && what.kind === "knowledge" && what.id === id
            ? refuse("self_relation", `knowledge ${id} can't be of itself`)
            : resolveRefs(what === undefined ? [] : [what])
          )
            .andThen(() =>
              resolve(
                "event",
                [since, until].filter((e) => typeof e === "string"),
                isEvent,
              ),
            )
            .map(() => k),
        )
        .andThen(({ since: oldSince, until: oldUntil, ...k }) => {
          const from = since === undefined ? oldSince : (since ?? undefined);
          const to = until === undefined ? oldUntil : (until ?? undefined);
          return kept({
            ...story,
            knowledge: replace(story.knowledge, id, () => ({
              ...k,
              how: how ?? k.how,
              what: what ?? k.what,
              ...(from === undefined ? {} : { since: from }),
              ...(to === undefined ? {} : { until: to }),
            })),
          });
        });
    }

    case "removeKnowledge": {
      const { id } = command;
      return existing("knowledge", story.knowledge, id).andThen(() =>
        kept(
          withoutRefs(
            story,
            (ref) => ref.kind === "knowledge" && ref.id === id,
          ),
        ),
      );
    }

    case "addObject": {
      const { id, name, notes, folderId } = command;
      return fresh("object", story.objects, id)
        .andThen(() => filing("object", folderId))
        .andThen((filed) =>
          kept({
            ...story,
            objects: [...story.objects, { id, name, notes, ...filed }],
          }),
        );
    }

    case "updateObject":
      return existing("object", story.objects, command.id).andThen((object) =>
        kept({
          ...story,
          objects: replace(story.objects, object.id, () => ({
            ...object,
            name: command.name ?? object.name,
            notes: command.notes ?? object.notes,
          })),
        }),
      );

    case "removeObject": {
      const id = command.id;
      const documentId = story.objects.find((r) => r.id === id)?.documentId;
      const target: TrashTarget = {
        kind: "object",
        id,
        ...(documentId === undefined ? {} : { documentId }),
      };
      if (!has(story.objects, id))
        return refuse("unknown_id", `object ${id} does not exist`);
      return kept(
        inTrash(story, target)
          ? story
          : { ...story, trash: [...(story.trash ?? []), target] },
      );
    }

    case "addEntity": {
      const { id, name, kind, notes, folderId } = command;
      return fresh("entity", story.entities, id)
        .andThen(() => filing(kind, folderId))
        .andThen((filed) =>
          kept({
            ...story,
            entities: [...story.entities, { id, name, kind, notes, ...filed }],
          }),
        );
    }

    case "updateEntity":
      return existing("entity", story.entities, command.id).andThen((entity) =>
        kept({
          ...story,
          entities: replace(story.entities, entity.id, () => ({
            ...entity,
            name: command.name ?? entity.name,
            kind: command.kind ?? entity.kind,
            notes: command.notes ?? entity.notes,
          })),
        }),
      );

    case "removeEntity": {
      const id = command.id;
      const documentId = story.entities.find((r) => r.id === id)?.documentId;
      const target: TrashTarget = {
        kind: "entity",
        id,
        ...(documentId === undefined ? {} : { documentId }),
      };
      if (!has(story.entities, id))
        return refuse("unknown_id", `entity ${id} does not exist`);
      return kept(
        inTrash(story, target)
          ? story
          : { ...story, trash: [...(story.trash ?? []), target] },
      );
    }

    case "setArticleDocument":
    case "fileArticle": {
      const { ref } = command;
      if (!isArticleRef(ref)) {
        return refuse(
          "invalid_command",
          `${describeRef(ref)} is not an actor, object or entity`,
        );
      }
      const [key, value] =
        command.type === "setArticleDocument"
          ? (["documentId", command.documentId] as const)
          : (["folderId", command.folderId] as const);
      const set = <T extends Article>(article: T): T =>
        withArticle(article, key, value);
      const folder = command.type === "fileArticle" ? command.folderId : null;
      const document =
        command.type === "setArticleDocument" ? command.documentId : null;
      if (document !== null && trashedDocuments(story).has(document))
        return refuse(
          "invalid_command",
          "Restore the document owner before linking its prose.",
        );
      if (isScratchpadId(document))
        return refuse(
          "invalid_command",
          "The World Scratchpad cannot be article prose.",
        );
      const holder =
        document === null ? undefined : documentHolder(story, document, ref);
      if (holder !== undefined) {
        return refuse(
          "invalid_command",
          `document ${document} is already linked by ${describeRef(holder)}`,
        );
      }
      return resolveRefs([ref])
        .andThen(() =>
          folder === null
            ? ok(null)
            : resolve("folder", [folder], (id) => has(story.folders, id)),
        )
        .andThen(() => kept(withArticleChange(story, ref, set)));
    }

    case "addFolder": {
      const { id, name, parentId } = command;
      return fresh("folder", story.folders, id)
        .andThen(() =>
          parentId === null
            ? ok(null)
            : resolve("folder", [parentId], (x) => has(story.folders, x)),
        )
        .andThen(() =>
          kept({
            ...story,
            folders: [
              ...story.folders,
              { id, name, parentId, order: nextOrder(story, parentId) },
            ],
          }),
        );
    }

    case "renameFolder":
      return existing("folder", story.folders, command.id).andThen((folder) =>
        kept({
          ...story,
          folders: replace(story.folders, folder.id, () => ({
            ...folder,
            name: command.name,
          })),
        }),
      );

    case "moveFolder": {
      const { id, parentId, order } = command;
      return existing("folder", story.folders, id)
        .andThen((folder) =>
          parentId === null
            ? ok(folder)
            : resolve("folder", [parentId], (x) => has(story.folders, x)).map(
                () => folder,
              ),
        )
        .andThen((folder) =>
          parentId !== null && folderWithin(story, parentId, id)
            ? refuse(
                "self_relation",
                `folder ${id} can't go inside ${parentId === id ? "itself" : `folder ${parentId}, which is inside it`}`,
              )
            : order !== undefined && !Number.isFinite(order)
              ? refuse("invalid_command", "order must be a finite number")
              : kept({
                  ...story,
                  folders: replace(story.folders, folder.id, () => ({
                    ...folder,
                    parentId,
                    order:
                      order ??
                      (folder.parentId === parentId
                        ? folder.order
                        : nextOrder(story, parentId)),
                  })),
                }),
        );
    }

    case "removeFolder": {
      const { id } = command;
      return existing("folder", story.folders, id).andThen((folder) => {
        const up = <T extends Article>(article: T): T =>
          article.folderId === id
            ? withArticle(article, "folderId", folder.parentId)
            : article;
        return kept({
          ...story,
          folders: story.folders
            .filter((f) => f.id !== id)
            .map((f) =>
              f.parentId === id ? { ...f, parentId: folder.parentId } : f,
            ),
          actors: story.actors.map(up),
          objects: story.objects.map(up),
          entities: story.entities.map(up),
        });
      });
    }

    case "addCount":
    case "updateCount": {
      const { id } = command;
      const found = story.counts.find((c) => c.id === id);
      const checked: Checked<unknown> =
        command.type === "addCount"
          ? fresh("count", story.counts, id)
          : existing("count", story.counts, id);
      const base: Count = found ?? {
        id,
        label: "",
        notes: "",
        values: [],
      };
      // Given replaces, null clears, absent keeps.
      const keep = <T>(given: T | null | undefined, was: T | undefined) =>
        given === undefined ? was : (given ?? undefined);
      const total = keep(command.total, base.total);
      const of = keep(command.of, base.of);
      const threshold = keep(command.threshold, base.threshold);
      const direction = keep(command.direction, base.direction);
      const about =
        command.about === undefined
          ? base.about
          : editLinks(base.about ?? [], command.about ?? [], available);
      const next: Count = {
        ...(about?.length ? { about } : {}),
        id,
        label: command.label ?? base.label,
        notes: command.notes ?? base.notes,
        ...(total === undefined ? {} : { total }),
        ...(of === undefined ? {} : { of }),
        ...(threshold === undefined ? {} : { threshold }),
        ...(direction === undefined ? {} : { direction }),
        values: base.values,
      };
      return checked
        .andThen(() => resolveRefs(command.about ?? []))
        .andThen(() =>
          total !== undefined && of !== undefined
            ? refuse(
                "invalid_command",
                "a count has a fixed total or is of another count, not both",
              )
            : of === id
              ? refuse("self_relation", `count ${id} can't be of itself`)
              : resolve("count", of === undefined ? [] : [of], (c) =>
                  has(story.counts, c),
                ),
        )
        .andThen(() =>
          kept({
            ...story,
            counts:
              found === undefined
                ? [...story.counts, next]
                : replace(story.counts, id, () => next),
          }),
        );
    }

    case "removeCount": {
      const { id } = command;
      return existing("count", story.counts, id).andThen(() =>
        kept(
          withoutRefs(story, (ref) => ref.kind === "count" && ref.id === id),
        ),
      );
    }

    case "setCount": {
      const { id, at, value, note } = command;
      return existing("count", story.counts, id)
        .andThen((count) => resolve("event", [at], isEvent).map(() => count))
        .andThen((count) => {
          const others = count.values.filter((v) => v.at !== at);
          const noteThen =
            note ?? count.values.find((v) => v.at === at)?.note ?? "";
          if (value === null && others.length === count.values.length) {
            return refuse(
              "unknown_id",
              `count ${id} has no value at event ${at}`,
            );
          }
          return kept({
            ...story,
            counts: replace(story.counts, id, (c) => ({
              ...c,
              values:
                value === null
                  ? others
                  : [...others, { at, value, note: noteThen }],
            })),
          });
        });
    }

    case "setParticipant": {
      const { event, who, role } = command;
      return resolve("event", [event], isEvent)
        .andThen(() =>
          isArticleRef(who)
            ? resolveRefs([who])
            : refuse(
                "invalid_command",
                "a participant is an actor, an object or an entity",
              ),
        )
        .andThen(() => {
          const key = JSON.stringify(PARTICIPANT_KEY({ event, who }));
          return kept({
            ...story,
            participants: [
              ...story.participants.filter(
                (p) => JSON.stringify(PARTICIPANT_KEY(p)) !== key,
              ),
              { event, who, role },
            ],
          });
        });
    }

    case "removeParticipant": {
      const key = JSON.stringify(PARTICIPANT_KEY(command));
      return active.participants.some(
        (p) => JSON.stringify(PARTICIPANT_KEY(p)) === key,
      )
        ? kept({
            ...story,
            participants: story.participants.filter(
              (p) => JSON.stringify(PARTICIPANT_KEY(p)) !== key,
            ),
          })
        : refuse(
            "unknown_id",
            `${describeRef(command.who)} is not a participant in event ${command.event}`,
          );
    }

    case "addDriveTurn": {
      const { drive, how, at, into, note } = command;
      return existing("drive", story.drives, drive)
        .andThen(() => resolve("event", at === undefined ? [] : [at], isEvent))
        .andThen(() => {
          if (into === undefined) return ok(null);
          if (how !== "replaced" && how !== "flipped") {
            return refuse(
              "invalid_command",
              `a drive ${how} doesn't turn into another drive`,
            );
          }
          if (into === drive) {
            return refuse(
              "self_relation",
              `drive ${drive} can't turn into itself`,
            );
          }
          return resolve("drive", [into], isDrive);
        })
        .andThen(() =>
          kept({
            ...story,
            drives: replace(story.drives, drive, (d) => ({
              ...d,
              turns: [
                ...d.turns,
                {
                  how,
                  ...(at === undefined ? {} : { at }),
                  ...(into === undefined ? {} : { into }),
                  note,
                },
              ],
            })),
          }),
        );
    }

    case "removeDriveTurn": {
      const { drive, index } = command;
      return existing("drive", story.drives, drive).andThen((d) =>
        Number.isInteger(index) && index >= 0 && index < d.turns.length
          ? kept({
              ...story,
              drives: replace(story.drives, drive, () => ({
                ...d,
                turns: d.turns.filter((_, i) => i !== index),
              })),
            })
          : refuse(
              "invalid_command",
              d.turns.length === 0
                ? `drive ${drive} has no turns`
                : `turn must be a whole number from 1 to ${d.turns.length}`,
            ),
      );
    }

    case "addCause": {
      const { cause, effect } = command;
      return resolve("event", [cause, effect], isEvent)
        .andThen(() =>
          cause === effect
            ? refuse("self_relation", `event ${cause} cannot cause itself`)
            : hasCause(story, cause, effect)
              ? refuse(
                  "relation_exists",
                  `event ${cause} already causes ${effect}`,
                )
              : ok(null),
        )
        .andThen(() =>
          kept({ ...story, causes: [...story.causes, { cause, effect }] }),
        );
    }

    case "removeCause": {
      const { cause, effect } = command;
      return resolve("event", [cause, effect], isEvent)
        .andThen(() =>
          hasCause(story, cause, effect)
            ? ok(null)
            : refuse(
                "invalid_command",
                `event ${cause} is not recorded as causing ${effect}`,
              ),
        )
        .andThen(() =>
          kept({
            ...story,
            causes: story.causes.filter(
              (c) => c.cause !== cause || c.effect !== effect,
            ),
          }),
        );
    }

    case "markGapDeliberate": {
      const { gap, ref, reason } = command;
      const mark = { gap, ref, reason };
      return gapTarget(gap, ref)
        .andThen(() =>
          reason.trim() === ""
            ? refuse("invalid_command", "a deliberate gap needs a reason")
            : ok(null),
        )
        .andThen(() =>
          kept({
            ...story,
            deliberateGaps: [
              ...story.deliberateGaps.filter((m) => !sameMark(m, mark)),
              mark,
            ],
          }),
        );
    }

    case "unmarkGapDeliberate": {
      const { gap, ref } = command;
      return gapTarget(gap, ref)
        .andThen(() =>
          story.deliberateGaps.some((m) => sameMark(m, command))
            ? ok(null)
            : refuse(
                "invalid_command",
                `${gap} on ${ref === null ? "the story" : describeRef(ref)} is not marked deliberate`,
              ),
        )
        .andThen(() =>
          kept({
            ...story,
            deliberateGaps: story.deliberateGaps.filter(
              (m) => !sameMark(m, command),
            ),
          }),
        );
    }

    case "setEventParent":
      return resolve(
        "event",
        [command.event, command.parentEventId].filter((id) => id !== null),
        isEvent,
      ).andThen(() => onTimeline(command));

    case "setPosition":
      return resolve("event", [command.event], isEvent).andThen(() =>
        onTimeline(command),
      );

    case "constrain":
      return fresh("constraint", story.timeline.constraints, command.id)
        .andThen(() => resolve("event", [command.a, command.b], isEvent))
        .andThen(() => onTimeline(command));

    case "removeConstraint":
      return existing(
        "constraint",
        story.timeline.constraints,
        command.id,
      ).andThen(() => onTimeline(command));
  }
}

const has = (items: readonly { id: string }[], id: string) =>
  items.some((item) => item.id === id);

/** The commands that edit the World Wiki: entities, articles and folders. */
export const WIKI_COMMAND_TYPES = [
  "addEntity",
  "updateEntity",
  "removeEntity",
  "setArticleDocument",
  "fileArticle",
  "addFolder",
  "renameFolder",
  "moveFolder",
  "removeFolder",
] as const satisfies readonly StoryCommandType[];

export type WikiCommandType = (typeof WIKI_COMMAND_TYPES)[number];

/**
 * The commands the story CLI offers: every one but the World Wiki's. The
 * story agent's tools offer every command.
 */
export type CliCommandType = Exclude<StoryCommandType, WikiCommandType>;

/** A ref to a record that is a World Wiki article. */
export type ArticleRef = { kind: "actor" | "object" | "entity"; id: string };

export const isArticleRef = (ref: Ref): ref is ArticleRef =>
  ref.kind === "actor" || ref.kind === "object" || ref.kind === "entity";

/** The article with `key` set, or left out when `value` is null. */
function withArticle<T extends Article>(
  article: T,
  key: keyof Article,
  value: string | null,
): T {
  const { [key]: _, ...rest } = article;
  return (value === null ? rest : { ...rest, [key]: value }) as T;
}

/** The story with `change` made to the article `ref` names. */
function withArticleChange(
  story: Story,
  ref: ArticleRef,
  change: <T extends Article>(article: T) => T,
): Story {
  const edit = <T extends Article & { id: string }>(items: readonly T[]) =>
    items.map((item) => (item.id === ref.id ? change(item) : item));
  switch (ref.kind) {
    case "actor":
      return { ...story, actors: edit(story.actors) };
    case "object":
      return { ...story, objects: edit(story.objects) };
    case "entity":
      return { ...story, entities: edit(story.entities) };
  }
}

/** The article or scene other than `self` that links `documentId`, if any. */
function documentHolder(
  story: Story,
  documentId: string,
  self: ArticleRef,
): Ref | undefined {
  const holders: Ref[] = [
    ...story.actors
      .filter((a) => a.documentId === documentId)
      .map((a): Ref => ({ kind: "actor", id: a.id })),
    ...story.objects
      .filter((o) => o.documentId === documentId)
      .map((o): Ref => ({ kind: "object", id: o.id })),
    ...story.entities
      .filter((e) => e.documentId === documentId)
      .map((e): Ref => ({ kind: "entity", id: e.id })),
    ...story.scenes
      .filter((s) => s.documentId === documentId)
      .map((s): Ref => ({ kind: "scene", id: s.id })),
  ];
  return holders.find((h) => !(h.kind === self.kind && h.id === self.id));
}

/** An order after every folder now in `parentId`. */
function nextOrder(story: Story, parentId: string | null): number {
  const siblings = story.folders.filter((f) => f.parentId === parentId);
  return siblings.length === 0
    ? 0
    : Math.max(...siblings.map((f) => f.order)) + 1;
}

/**
 * Whether `folderId` is `ancestor` or sits somewhere inside it. A loop that
 * a merge made ends the walk rather than running forever.
 */
export function folderWithin(
  story: Story,
  folderId: string,
  ancestor: string,
): boolean {
  const parents = new Map(story.folders.map((f) => [f.id, f.parentId]));
  const seen = new Set<string>();
  let at: string | null = folderId;
  while (at !== null && !seen.has(at)) {
    if (at === ancestor) return true;
    seen.add(at);
    at = parents.get(at) ?? null;
  }
  return false;
}

const unique = (items: readonly string[]) => [...new Set(items)];

/** Each ref once, where it is first given. */
function uniqueRefs(refs: readonly Ref[]): Ref[] {
  const seen = new Set<string>();
  return refs.filter((ref) => {
    const key = JSON.stringify(refParts(ref));
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The event with its location as `change` leaves it, if it has one. */
function withLocation(
  event: TimeEvent,
  change: (location: Ref) => Ref | undefined,
): TimeEvent {
  const { location, ...rest } = event;
  if (location === undefined) return event;
  const next = change(location);
  return next === undefined ? rest : { ...rest, location: next };
}

const without = (items: readonly string[], id: string) =>
  items.filter((item) => item !== id);

function replace<T extends { id: string }>(
  items: readonly T[],
  id: string,
  change: (item: T) => T,
): T[] {
  return items.map((item) => (item.id === id ? change(item) : item));
}

const sameMark = (
  a: { gap: GapKind; ref: Ref | null },
  b: { gap: GapKind; ref: Ref | null },
) => JSON.stringify(GAP_MARK_KEY(a)) === JSON.stringify(GAP_MARK_KEY(b));

/**
 * The question with its chosen answer, if it has one, added to what it
 * superseded, replaced by `by` if given. The answer itself is left for the
 * caller to change.
 */
function superseding(q: OpenQuestion, by?: string): OpenQuestion {
  const chosen = q.candidates.find((c) => c.id === q.answer);
  if (chosen === undefined) return q;
  return {
    ...q,
    superseded: [
      ...(q.superseded ?? []),
      {
        candidate: chosen.id,
        answer: chosen.answer,
        ...(by === undefined ? {} : { by }),
      },
    ],
  };
}

const hasCause = (story: Story, cause: string, effect: string) =>
  story.causes.some((c) => c.cause === cause && c.effect === effect);

/** The beat with `change` made to each list of refs it has. */
function withLinks(beat: Beat, change: (refs: Ref[]) => Ref[]): Beat {
  const next = { ...beat };
  for (const how of BEAT_LINK_KINDS)
    if (next[how]) next[how] = change(next[how]);
  return trimBeat(next);
}

/** Whether either drive holds a relation to the other. */
function relationBetween(story: Story, a: string, b: string): boolean {
  return story.drives.some(
    (drive) =>
      (drive.id === a && drive.relations.some(({ to }) => to === b)) ||
      (drive.id === b && drive.relations.some(({ to }) => to === a)),
  );
}

/**
 * Drops the refs `gone` matches from every fact, scene and beat link, open question,
 * candidate and event's location, and the deliberate gaps on them.
 */
export function withoutRefs(
  story: Story,
  removed: (ref: Ref) => boolean,
): Story {
  // A version goes with its event, and knowledge with its actor or what it
  // is of; whatever refers to those goes too, so repeat until nothing more.
  let goneVersions = new Set<string>();
  let goneKnowledge = new Set<string>();
  const gone = (ref: Ref): boolean =>
    removed(ref) ||
    (ref.kind === "version" && goneVersions.has(ref.id)) ||
    (ref.kind === "knowledge" && goneKnowledge.has(ref.id));
  for (;;) {
    const versions = new Set(
      story.versions
        .filter(
          (v) =>
            gone({ kind: "version", id: v.id }) ||
            gone({ kind: "event", id: v.event }),
        )
        .map((v) => v.id),
    );
    const knowledge = new Set(
      story.knowledge
        .filter(
          (k) =>
            gone({ kind: "knowledge", id: k.id }) ||
            gone({ kind: "actor", id: k.actor }) ||
            gone(k.what),
        )
        .map((k) => k.id),
    );
    if (
      versions.size === goneVersions.size &&
      knowledge.size === goneKnowledge.size
    ) {
      break;
    }
    goneVersions = versions;
    goneKnowledge = knowledge;
  }
  const kept = (refs: readonly Ref[]) => refs.filter((ref) => !gone(ref));
  const event = (id: string | undefined) =>
    id === undefined || gone({ kind: "event", id }) ? undefined : id;
  return {
    ...story,
    deliberateGaps: story.deliberateGaps.filter(
      ({ ref }) => ref === null || !gone(ref),
    ),
    facts: story.facts.map((fact) => ({ ...fact, about: kept(fact.about) })),
    timeline: {
      ...story.timeline,
      events: story.timeline.events.map((e) =>
        withLocation(e, (at) => (gone(at) ? undefined : at)),
      ),
    },
    scenes: story.scenes.map(({ viewpoint, ...scene }) => ({
      ...withReliesOn(scene, kept(scene.reliesOn ?? [])),
      ...(viewpoint === undefined || gone({ kind: "actor", id: viewpoint })
        ? {}
        : { viewpoint }),
      reveals: kept(scene.reveals),
      implies: kept(scene.implies),
      withholds: kept(scene.withholds),
      plants: kept(scene.plants),
      paysOff: kept(scene.paysOff),
    })),
    beats: story.beats.map((beat) => withLinks(beat, kept)),
    // A participant goes with its event or with who it is.
    participants: story.participants.filter(
      (p) => !gone({ kind: "event", id: p.event }) && !gone(p.who),
    ),
    drives: story.drives.map((drive) => ({
      ...drive,
      turns: drive.turns.map(({ at, into, ...turn }) => {
        const when = event(at);
        const next =
          into === undefined || gone({ kind: "drive", id: into })
            ? undefined
            : into;
        return {
          ...turn,
          ...(when === undefined ? {} : { at: when }),
          ...(next === undefined ? {} : { into: next }),
        };
      }),
    })),
    openQuestions: story.openQuestions.map((q) => ({
      ...q,
      about: kept(q.about),
      candidates: q.candidates.map((candidate) => ({
        ...candidate,
        touches: kept(candidate.touches),
      })),
    })),
    versions: story.versions
      .filter((v) => !goneVersions.has(v.id))
      .map((v) => ({
        ...v,
        by: v.by.filter((actor) => !gone({ kind: "actor", id: actor })),
      })),
    knowledge: story.knowledge
      .filter((k) => !goneKnowledge.has(k.id))
      .map(({ since, until, ...k }) => {
        const from = event(since);
        const to = event(until);
        return {
          ...k,
          ...(from === undefined ? {} : { since: from }),
          ...(to === undefined ? {} : { until: to }),
        };
      }),
    relationships: story.relationships
      .filter((r) => !gone(r.from) && !gone(r.to))
      .map(({ since, until, ...r }) => ({
        ...r,
        ...(since === undefined || gone({ kind: "event", id: since })
          ? {}
          : { since }),
        ...(until === undefined || gone({ kind: "event", id: until })
          ? {}
          : { until }),
      })),
    entityStates: story.entityStates.filter(
      (s) =>
        !gone(s.subject) &&
        (typeof s.value === "string" || !gone(s.value)) &&
        (s.event === undefined || event(s.event) !== undefined),
    ),
    etudes: story.etudes.map(({ since, until, outcome, ...e }) => ({
      ...e,
      ...(since === undefined || gone({ kind: "event", id: since })
        ? {}
        : { since }),
      ...(until === undefined || gone({ kind: "event", id: until })
        ? {}
        : { until }),
      ...(outcome === undefined ||
      (until !== undefined && event(until) === undefined)
        ? {}
        : { outcome }),
    })),
    etudeLinks: story.etudeLinks.filter((l) => !gone(l.target)),
    // A membership goes with its member or group, and loses a removed event.
    memberships: story.memberships
      .filter(
        (m) =>
          !gone({ kind: "actor", id: m.member }) &&
          !gone({ kind: "actor", id: m.group }),
      )
      .map(({ since, until, ...m }) => {
        const from = event(since);
        const to = event(until);
        return {
          ...m,
          ...(from === undefined ? {} : { since: from }),
          ...(to === undefined ? {} : { until: to }),
        };
      }),
    // A value goes with its event; a total that was a removed count goes.
    counts: story.counts
      .filter((c) => !gone({ kind: "count", id: c.id }))
      .map(({ of, ...c }) => ({
        ...c,
        ...(c.about ? { about: kept(c.about) } : {}),
        ...(of === undefined || gone({ kind: "count", id: of }) ? {} : { of }),
        values: c.values.filter((v) => !gone({ kind: "event", id: v.at })),
      })),
  };
}

/**
 * The story with every reference to the actor, object or entity `from` pointing at
 * `to` instead, and `from` itself left in place for the caller to remove.
 * A reference that becomes a repeat (a participant `to` already is, an actor
 * listed twice in a scene) is kept once, and a membership of `to` in itself
 * goes.
 */
export function redirectArticle(
  story: Story,
  kind: "actor" | "object" | "entity",
  from: string,
  to: string,
): Story {
  const ref = (r: Ref): Ref =>
    r.kind === kind && r.id === from ? { kind, id: to } : r;
  const refs = (list: readonly Ref[]) => uniqueRefs(list.map(ref));
  const id = (x: string) => (kind === "actor" && x === from ? to : x);
  const ids = (list: readonly string[]) => unique(list.map(id));
  const participants = new Set<string>();
  const links = new Map<string, EtudeLink>();
  for (const link of story.etudeLinks) {
    const next = { ...link, target: ref(link.target) };
    links.set(JSON.stringify(ETUDE_LINK_KEY(next)), next);
  }
  return {
    ...story,
    facts: story.facts.map((f) => ({ ...f, about: refs(f.about) })),
    relationships: story.relationships.map((r) => ({
      ...r,
      from: ref(r.from),
      to: ref(r.to),
    })),
    counts: story.counts.map((c) =>
      c.about ? { ...c, about: refs(c.about) } : c,
    ),
    etudeLinks: [...links.values()],
    entityStates: foldEntityStates(story.entityStates, { kind, id: from }, ref),
    deliberateGaps: story.deliberateGaps
      .map((g) => ({ ...g, ref: g.ref === null ? null : ref(g.ref) }))
      .filter((g, i, all) => all.findIndex((h) => sameMark(g, h)) === i),
    timeline: {
      ...story.timeline,
      events: story.timeline.events.map((e) => withLocation(e, ref)),
    },
    scenes: story.scenes.map(({ viewpoint, ...s }) => ({
      ...withReliesOn(s, refs(s.reliesOn ?? [])),
      ...(viewpoint === undefined ? {} : { viewpoint: id(viewpoint) }),
      actors: ids(s.actors),
      reveals: refs(s.reveals),
      implies: refs(s.implies),
      withholds: refs(s.withholds),
      plants: refs(s.plants),
      paysOff: refs(s.paysOff),
    })),
    beats: story.beats.map((beat) => withLinks(beat, refs)),
    participants: story.participants
      .map((p) => ({ ...p, who: ref(p.who) }))
      .filter((p) => {
        const key = JSON.stringify(PARTICIPANT_KEY(p));
        if (participants.has(key)) return false;
        participants.add(key);
        return true;
      }),
    openQuestions: story.openQuestions.map((q) => ({
      ...q,
      about: refs(q.about),
      candidates: q.candidates.map((c) => ({ ...c, touches: refs(c.touches) })),
    })),
    drives: story.drives.map((d) => ({
      ...d,
      actorId: d.actorId === null ? null : id(d.actorId),
    })),
    versions: story.versions.map((v) => ({ ...v, by: ids(v.by) })),
    knowledge: story.knowledge.map((k) => ({
      ...k,
      actor: id(k.actor),
      what: ref(k.what),
    })),
    memberships: story.memberships
      .map((m) => ({ ...m, member: id(m.member), group: id(m.group) }))
      .filter((m) => m.member !== m.group),
  };
}
