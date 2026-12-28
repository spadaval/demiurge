import { err, ok, type Result } from "neverthrow";
import { manuscriptTree, withoutScenes, withTree } from "./arrangement";
import { containerPosition, preserveSiblingPlacement } from "./containers";
/** Trash keeps identities, ownership and references in the canonical story.
 * activeStory is a read projection only. Never persist it. */
import {
  BEAT_LINK_KINDS,
  type Ref,
  type Story,
  type StoryView,
  trimBeat,
  withReliesOn,
} from "./story";

export { parseTrash, type TrashTarget } from "./trash-record";

const sources = new WeakMap<StoryView, Story>();
/** The whole story behind an active one, with what is in Trash. */
export const canonicalStory = (story: StoryView): Story =>
  // Only a projection has scenes that aren't stored ones, and it is known.
  sources.get(story) ?? (story as Story);
export const isActiveStory = (story: StoryView) => sources.has(story);
/** `next`, made for reading from the active `story`, known as a projection
 * too, so that nothing can store it. */
export function projectionOf(story: StoryView, next: StoryView): StoryView {
  sources.set(next, canonicalStory(story));
  return next;
}
export const inTrash = (
  story: Pick<Story, "trash">,
  target: { kind: string; id: string },
) =>
  (story.trash ?? []).some((t) => t.kind === target.kind && t.id === target.id);

export function ownedDocuments(story: StoryView): Set<string> {
  story = sources.get(story) ?? story;
  return new Set(
    [
      ...story.scenes,
      ...story.actors,
      ...story.objects,
      ...story.entities,
    ].flatMap((r) => (r.documentId === undefined ? [] : [r.documentId])),
  );
}

/** The name of the record that has a document, whether or not it is in Trash. */
export function ownerName(story: StoryView, documentId: string) {
  story = sources.get(story) ?? story;
  return (
    story.scenes.find((s) => s.documentId === documentId)?.title ??
    [...story.actors, ...story.objects, ...story.entities].find(
      (r) => r.documentId === documentId,
    )?.name
  );
}

export function trashedDocuments(story: StoryView): Set<string> {
  story = sources.get(story) ?? story;
  return new Set(
    (story.trash ?? []).flatMap((target) => {
      if (target.kind === "document") return [target.id];
      const records =
        target.kind === "scene"
          ? story.scenes
          : target.kind === "actor"
            ? story.actors
            : target.kind === "object"
              ? story.objects
              : story.entities;
      const doc = records.find((r) => r.id === target.id)?.documentId;
      return [
        ...(target.documentId === undefined ? [] : [target.documentId]),
        ...(doc === undefined ? [] : [doc]),
      ];
    }),
  );
}

function withoutHidden(story: Story, shown: ReadonlySet<string>): Story {
  const visible = {
    ...story,
    scenes: story.scenes.filter((s) => shown.has(s.id)),
  };
  if (visible.scenes.length === story.scenes.length) return story;
  const kept = withTree(visible, withoutScenes(manuscriptTree(story), shown));
  if (kept) return kept;
  // A story still waiting for some of its records has no complete tree.
  let layout = story;
  for (const removed of story.scenes.filter((s) => !shown.has(s.id)))
    layout = preserveSiblingPlacement(
      layout,
      { ...layout, scenes: layout.scenes.filter((s) => s.id !== removed.id) },
      [removed],
    );
  return layout;
}

export function activeStory<S extends StoryView>(source: S): S {
  // A projection is given back as it is, and a stored story as a `Story`.
  if (sources.has(source)) return source;
  const story: StoryView = active(canonicalStory(source));
  return story as S;
}

function active(story: Story): Story {
  const etudes = new Set(story.etudes.map((e) => e.id));
  const links = story.etudeLinks.filter((l) => etudes.has(l.etudeId));
  if (!story.trash?.length) {
    if (links.length === story.etudeLinks.length) return story;
    const next = { ...story, etudeLinks: links };
    sources.set(next, story);
    return next;
  }
  const hidden = new Set(story.trash.map((t) => `${t.kind}:${t.id}`));
  const docs = trashedDocuments(story);
  for (const [kind, records] of [
    ["scene", story.scenes],
    ["actor", story.actors],
    ["object", story.objects],
    ["entity", story.entities],
  ] as const)
    for (const r of records)
      if (r.documentId !== undefined && docs.has(r.documentId))
        hidden.add(`${kind}:${r.id}`);
  const visible = (ref: Ref) =>
    ref.kind === "beat"
      ? !hidden.has(`scene:${ref.sceneId}`)
      : !hidden.has(`${ref.kind}:${ref.id}`);
  for (const d of story.drives)
    if (d.actorId !== null && !visible({ kind: "actor", id: d.actorId }))
      hidden.add(`drive:${d.id}`);
  const drives = story.drives.filter((d) =>
    visible({ kind: "drive", id: d.id }),
  );
  for (const v of story.versions)
    if (v.by.some((id) => !visible({ kind: "actor", id })))
      hidden.add(`version:${v.id}`);
  // Facts and knowledge can name each other, in either storage order.
  let count: number;
  do {
    count = hidden.size;
    for (const f of story.facts)
      if (!f.about.every(visible)) hidden.add(`fact:${f.id}`);
    for (const k of story.knowledge)
      if (!visible({ kind: "actor", id: k.actor }) || !visible(k.what))
        hidden.add(`knowledge:${k.id}`);
  } while (hidden.size !== count);
  const facts = story.facts.filter((f) => visible({ kind: "fact", id: f.id }));
  const versions = story.versions.filter((v) =>
    visible({ kind: "version", id: v.id }),
  );
  const knowledge = story.knowledge.filter((k) =>
    visible({ kind: "knowledge", id: k.id }),
  );
  const scenes = story.scenes
    .filter((s) => visible({ kind: "scene", id: s.id }))
    .map((s) => {
      const { viewpoint, ...rest } = s;
      return {
        ...withReliesOn(rest, (s.reliesOn ?? []).filter(visible)),
        ...(viewpoint !== undefined && visible({ kind: "actor", id: viewpoint })
          ? { viewpoint }
          : {}),
        actors: s.actors.filter((id) => visible({ kind: "actor", id })),
        pressures: s.pressures.filter((id) => visible({ kind: "drive", id })),
        reveals: s.reveals.filter(visible),
        implies: s.implies.filter(visible),
        withholds: s.withholds.filter(visible),
        plants: s.plants.filter(visible),
        paysOff: s.paysOff.filter(visible),
      };
    });
  // Headings keep their places as the scenes in Trash leave from among them.
  const layout = withoutHidden(story, new Set(scenes.map((s) => s.id)));
  const next: Story = {
    ...story,
    books: layout.books,
    chapters: layout.chapters,
    actors: story.actors.filter((a) => visible({ kind: "actor", id: a.id })),
    objects: story.objects.filter((a) => visible({ kind: "object", id: a.id })),
    entities: story.entities.filter((a) =>
      visible({ kind: "entity", id: a.id }),
    ),
    scenes,
    // A beat goes with its scene.
    beats: story.beats
      .filter((b) => visible({ kind: "scene", id: b.sceneId }))
      .map((b) => {
        const next = { ...b };
        if (next.pressures)
          next.pressures = next.pressures.filter((id) =>
            visible({ kind: "drive", id }),
          );
        for (const how of BEAT_LINK_KINDS)
          if (next[how]) next[how] = next[how].filter(visible);
        return trimBeat(next);
      }),
    drives: drives.map((d) => ({
      ...d,
      relations: d.relations.filter((r) =>
        visible({ kind: "drive", id: r.to }),
      ),
      turns: d.turns.map(({ into, ...turn }) => ({
        ...turn,
        ...(into !== undefined && visible({ kind: "drive", id: into })
          ? { into }
          : {}),
      })),
    })),
    facts,
    versions,
    knowledge,
    relationships: story.relationships.filter(
      (r) => visible(r.from) && visible(r.to),
    ),
    entityStates: story.entityStates.filter(
      (s) =>
        visible(s.subject) && (typeof s.value === "string" || visible(s.value)),
    ),
    etudeLinks: links.filter((l) => visible(l.target)),
    counts: story.counts.map((c) =>
      c.about ? { ...c, about: c.about.filter(visible) } : c,
    ),
    memberships: story.memberships.filter((m) =>
      [m.member, m.group].every((id) => visible({ kind: "actor", id })),
    ),
    participants: story.participants.filter((p) => visible(p.who)),
    readerQuestions: story.readerQuestions.map(
      ({ opensAt, answeredAt, ...q }) => ({
        ...q,
        ...(opensAt !== undefined && visible({ kind: "scene", id: opensAt })
          ? { opensAt }
          : {}),
        ...(answeredAt !== undefined &&
        visible({ kind: "scene", id: answeredAt })
          ? { answeredAt }
          : {}),
      }),
    ),
    openQuestions: story.openQuestions.map((q) => ({
      ...q,
      about: q.about.filter(visible),
      candidates: q.candidates.map((c) => ({
        ...c,
        touches: c.touches.filter(visible),
      })),
    })),
    aliases: story.aliases.filter(
      (a) =>
        visible({ kind: a.kind, id: a.from }) &&
        visible({ kind: a.kind, id: a.to }),
    ),
    timeline: {
      ...story.timeline,
      events: story.timeline.events.map((event) => {
        const { location, ...rest } = event;
        return location === undefined || visible(location) ? event : rest;
      }),
      placements: story.timeline.placements.filter((p) =>
        visible({ kind: "scene", id: p.scene }),
      ),
      reveals: story.timeline.reveals.filter((r) =>
        visible({ kind: "scene", id: r.scene }),
      ),
    },
  };
  sources.set(next, story);
  return next;
}

export function trashMessage(
  command: import("./commands").StoryCommand,
): string[] {
  const match = /^(remove|restore)(Scene|Actor|Object|Entity|Document)$/.exec(
    command.type,
  );
  return match && "id" in command
    ? [
        `${match[1] === "remove" ? "Moved" : "Restored"} ${match[2]?.toLowerCase()}:${command.id} ${match[1] === "remove" ? "to" : "from"} Trash. Its prose and references are kept.`,
      ]
    : [];
}

/** Removing a dependency suspends its continuity prompts instead of creating new gaps. */
export function gapSuspended(
  story: StoryView,
  gap: { kind: string; ref: Ref | null },
): boolean {
  const source = sources.get(story);
  const ref = gap.ref;
  if (!source || !ref) return false;
  const missingDrive = (id: string) => !story.drives.some((d) => d.id === id);
  const missingScene = (id: string) => !story.scenes.some((s) => s.id === id);
  switch (gap.kind) {
    case "scene_without_pressure":
      return (
        (source.scenes
          .find((s) => s.id === ref.id)
          ?.pressures.some(missingDrive) ??
          false) ||
        source.beats.some(
          (b) => b.sceneId === ref.id && b.pressures?.some(missingDrive),
        )
      );
    case "drive_without_scene":
      return (
        source.scenes.some(
          (s) => missingScene(s.id) && s.pressures.includes(ref.id),
        ) ||
        source.beats.some(
          (b) => missingScene(b.sceneId) && b.pressures?.includes(ref.id),
        )
      );
    case "drive_unopposed":
      return source.drives.some(
        (d) =>
          (missingDrive(d.id) && d.relations.some((r) => r.to === ref.id)) ||
          (d.id === ref.id && d.relations.some((r) => missingDrive(r.to))),
      );
    case "reader_question_never_opens": {
      const at = source.readerQuestions.find((q) => q.id === ref.id)?.opensAt;
      return at !== undefined && missingScene(at);
    }
    default:
      return false;
  }
}

/** Writer-facing positions count active scenes; moves still edit the full graph. */
export function canonicalMoveIndex(
  story: Story,
  command: Extract<
    import("./commands").StoryCommand,
    { type: "moveScene" | "moveBook" | "moveChapter" }
  >,
): Result<number, string> {
  const { id, index } = command;
  const moving = (s: Story["scenes"][number]) =>
    command.type === "moveScene"
      ? s.id === id
      : command.type === "moveBook"
        ? s.bookId === id
        : s.chapterId === id;
  const rest = story.scenes.filter((s) => !moving(s));
  const active = activeStory(story).scenes;
  const visibleRest = active.filter((s) => !moving(s));
  if (!Number.isInteger(index) || index < 0 || index > visibleRest.length)
    return err(`index must be a whole number from 0 to ${visibleRest.length}`);

  // Every boundary between these two visible neighbors has the requested
  // index. Pick one inside the destination and outside other runs, even
  // when a run starts or ends with scenes that are currently in Trash.
  const previous = visibleRest[index - 1];
  const next = visibleRest[index];
  const left = previous ? rest.findIndex((s) => s.id === previous.id) + 1 : 0;
  const right = next ? rest.findIndex((s) => s.id === next.id) : rest.length;
  const start = story.scenes.findIndex(moving);
  const original = story.scenes[start];
  const book =
    command.type === "moveBook"
      ? undefined
      : command.bookId === undefined
        ? original?.bookId
        : (command.bookId ?? undefined);
  const chapter =
    command.type !== "moveScene"
      ? undefined
      : command.chapterId === undefined
        ? original?.chapterId
        : (command.chapterId ?? undefined);
  const inside = (key: "bookId" | "chapterId", target: string | undefined) => {
    const populated =
      target !== undefined && rest.some((s) => s[key] === target);
    return (at: number) => {
      const a = rest[at - 1]?.[key],
        b = rest[at]?.[key];
      return populated
        ? a === target || b === target
        : a === undefined || a !== b;
    };
  };
  const inBook = inside("bookId", book);
  const inChapter = inside("chapterId", chapter);
  // Hidden neighbors can collapse several canonical boundaries into one
  // visible position. Filling an empty container must use its own boundary,
  // rather than the rightmost otherwise valid gap between hidden runs.
  if (command.type === "moveScene") {
    const kind = chapter !== undefined ? "chapter" : "book";
    const target = chapter ?? book;
    const key = kind === "chapter" ? "chapterId" : "bookId";
    const container = (kind === "chapter" ? story.chapters : story.books).find(
      (c) => c.id === target,
    );
    if (container && !rest.some((s) => s[key] === target)) {
      const at = containerPosition({ ...story, scenes: rest }, container, kind);
      if (at >= left && at <= right && inBook(at) && inChapter(at))
        return ok(at);
    }
  }
  if (start >= left && start <= right && inBook(start) && inChapter(start))
    return ok(start);
  for (let at = right; at >= left; at--)
    if (inBook(at) && inChapter(at)) return ok(at);
  // Let the canonical command explain an invalid destination.
  return ok(right);
}
