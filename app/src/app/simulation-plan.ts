/**
 * What Simulate writes to the story, worked out on the story as it is: the
 * scene that comes next, when it opens, and which of the beats a run added
 * are still as it left them.
 */
import { err, ok, type Result } from "neverthrow";
import { nanoid } from "platejs";
import type { JsonValue } from "~/storage/types";
import { applyStoryCommands, type StoryCommand } from "~/story/commands";
import { type ProposedBeat, proposalCommands } from "~/story/simulation";
import { canonical } from "~/story/store";
import { type Beat, beatsOfScene, type Ref, type Story } from "~/story/story";
import { activeStory } from "~/story/trash";
import type { NamedScene } from "./scene-creation";
import type { WhenChosen } from "./simulation-setup";

/** Why nothing was written, in words for the writer. */
export interface NotPlanned {
  readonly kind: "not_planned";
  readonly message: string;
}
const refuse = (message: string) =>
  err<never, NotPlanned>({ kind: "not_planned", message });

/** Whether this says when a scene opens in the story as it is. */
export const isChosen = (
  story: Story,
  when: WhenChosen | null,
): when is WhenChosen =>
  when !== null &&
  (when.how === "new"
    ? activeStory(story).timeline.events.length === 0
    : activeStory(story).timeline.events.some(({ id }) => id === when.eventId));

/** Gives a scene the event it opens at, which may be a new one. */
export function whenCommands(
  story: Story,
  scene: { readonly id: string; readonly title: string },
  when: WhenChosen,
  newEvent: string = nanoid(10),
): Result<StoryCommand[], NotPlanned> {
  if (!isChosen(story, when))
    return refuse("The event it opens at is gone. Choose another.");
  const shown = story.scenes.find(({ id }) => id === scene.id)?.depicts ?? [];
  const shows = (event: string): StoryCommand => ({
    type: "setSceneEvents",
    id: scene.id,
    depicts: [...shown.filter((id) => id !== event), event],
  });
  if (when.how === "at") return ok([shows(when.eventId)]);
  return ok([
    {
      type: "addEvent",
      id: newEvent,
      label: scene.title.trim() || "Untitled scene",
      summary: "",
    },
    ...(when.how === "after"
      ? [
          {
            type: "constrain" as const,
            id: nanoid(10),
            a: newEvent,
            relation: "after" as const,
            b: when.eventId,
          },
        ]
      : []),
    shows(newEvent),
  ]);
}

/** A scene to add, and the IDs it was simulated under. */
export interface NextPlan {
  readonly id: string;
  readonly eventId: string;
  /** The scene it goes after. */
  readonly after: string;
  readonly named: NamedScene;
  /** Beats the writer had planned already, by name. */
  readonly beats: readonly string[];
  readonly when: WhenChosen;
}

/** Adds the scene, with everything it has before a run gives it beats. */
export function nextCommands(
  story: Story,
  plan: NextPlan,
): Result<StoryCommand[], NotPlanned> {
  const { id, named } = plan;
  const { scenes } = activeStory(story);
  const at = scenes.findIndex((scene) => scene.id === plan.after);
  const before = scenes[at];
  if (!before) return refuse("The scene it comes after is gone.");
  return whenCommands(
    story,
    { id, title: named.title },
    plan.when,
    plan.eventId,
  ).map((when) => [
    { type: "addScene", id, title: named.title, summary: named.summary ?? "" },
    { type: "setSceneDocument", id, documentId: id },
    {
      type: "moveScene",
      id,
      index: at + 1,
      bookId: before.bookId ?? null,
      chapterId: before.chapterId ?? null,
    },
    ...(named.actors?.length
      ? [{ type: "setSceneActors" as const, id, actors: [...named.actors] }]
      : []),
    ...(named.paysOff?.length
      ? [
          {
            type: "setSceneLinks" as const,
            id,
            how: "paysOff" as const,
            refs: [...named.paysOff],
          },
        ]
      : []),
    ...when,
    ...plan.beats.map((name, i) => ({
      type: "addBeat" as const,
      sceneId: id,
      id: `planned-${i + 1}`,
      name,
      summary: "",
      purpose: "",
    })),
  ]);
}

/** The story with `commands` in it. */
export const after = (
  story: Story,
  commands: readonly StoryCommand[],
): Result<Story, NotPlanned> =>
  applyStoryCommands(story, commands)
    .map((change) => change.story)
    .mapErr(({ message }) => ({ kind: "not_planned", message }));

/** `first`, and then the beats, planned on the story `first` leaves. */
export const withBeats = (
  story: Story,
  first: readonly StoryCommand[],
  beats: readonly ProposedBeat[],
  sceneId: string,
): Result<StoryCommand[], NotPlanned> =>
  after(story, first)
    .andThen((next) =>
      proposalCommands(next, { beats }, sceneId).mapErr(
        (issues): NotPlanned => ({
          kind: "not_planned",
          message: issues.map(({ message }) => message).join(" "),
        }),
      ),
    )
    .map((added) => [...first, ...added]);

// ------------------------------------------------------- Beats still untouched

/** What a run left in a scene, to tell what the writer has done with it. */
export interface Landed {
  /** The change that did. */
  readonly change: string;
  readonly beats: ReadonlyMap<string, string>;
  /** Every beat of the scene, in order. */
  readonly order: readonly string[];
}

/** All that a beat says, without when it was written. */
const said = ({ createdAt: _, updatedAt: __, ...beat }: Beat): string =>
  canonical(JSON.parse(JSON.stringify(beat)) as JsonValue);

export const landedIn = (
  story: Story,
  sceneId: string,
  added: ReadonlySet<string>,
  change: string,
): Landed => {
  const beats = beatsOfScene(story, sceneId);
  return {
    change,
    beats: new Map(
      beats.flatMap((beat) =>
        added.has(beat.id) ? [[beat.id, said(beat)] as const] : [],
      ),
    ),
    order: beats.map(({ id }) => id),
  };
};

/** How long the longest run of `a` that `b` has in the same order is. */
function inOrder(a: readonly string[], b: readonly string[]): number {
  let row = new Array<number>(b.length + 1).fill(0);
  for (const each of a) {
    const next = [0];
    for (const [i, other] of b.entries())
      next.push(
        each === other
          ? (row[i] ?? 0) + 1
          : Math.max(row[i + 1] ?? 0, next[i] ?? 0),
      );
    row = next;
  }
  return row.at(-1) ?? 0;
}

/**
 * The beats that stand elsewhere among the ones they were left with. Of two
 * that changed places either could have been the one moved, so both count.
 */
export function movedBeats(
  was: readonly string[],
  now: readonly string[],
): ReadonlySet<string> {
  const before = was.filter((id) => now.includes(id));
  const since = now.filter((id) => before.includes(id));
  const kept = inOrder(before, since);
  return new Set(
    kept === before.length
      ? []
      : before.filter((id) => {
          const others = (all: readonly string[]) =>
            all.filter((x) => x !== id);
          return inOrder(others(before), others(since)) === kept;
        }),
  );
}

/** Whether anything in the story links this beat. */
function isLinked(story: Story, beat: Ref & { kind: "beat" }): boolean {
  const visit = (value: unknown): boolean => {
    if (typeof value !== "object" || value === null) return false;
    const { kind, sceneId, id }: { [key: string]: unknown } = { ...value };
    return (
      (kind === "beat" && sceneId === beat.sceneId && id === beat.id) ||
      Object.values(value).some(visit)
    );
  };
  return visit(story);
}

/**
 * The beats of a run's that are as it left them, and those the writer has made
 * theirs: changed, moved, linked from elsewhere, or in `inUse` because there
 * is text or unsaved work under them.
 */
export function sinceLanded(
  story: Story,
  sceneId: string,
  takes: readonly Landed[],
  inUse: ReadonlySet<string>,
): { readonly untouched: readonly Beat[]; readonly kept: readonly Beat[] } {
  const beats = beatsOfScene(story, sceneId);
  const now = beats.map(({ id }) => id);
  // Two answers can give a beat the same ID, and the last one put it there.
  const from = (id: string) =>
    [...takes].reverse().find((t) => t.beats.has(id));
  const own = beats.filter(({ id }) => from(id));
  const untouched = own.filter((beat) => {
    const take = from(beat.id);
    return (
      take?.beats.get(beat.id) === said(beat) &&
      !movedBeats(take.order, now).has(beat.id) &&
      !inUse.has(beat.id) &&
      !isLinked(story, { kind: "beat", sceneId, id: beat.id })
    );
  });
  return { untouched, kept: own.filter((beat) => !untouched.includes(beat)) };
}
