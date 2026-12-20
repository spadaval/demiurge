import { err, ok, type Result } from "neverthrow";
import { preserveSiblingPlacement } from "./containers";
/** Trash keeps identities, ownership and references in the canonical story.
 * activeStory is a read projection only. Never persist it. */
import type { Ref, Story } from "./story";

export type TrashTarget = {
  kind: "scene" | "actor" | "object" | "entity" | "document";
  id: string;
  documentId?: string;
};
const projections = new WeakSet<Story>();
const sources = new WeakMap<Story, Story>();
export const isActiveStory = (story: Story) => projections.has(story);
export const inTrash = (story: Story, target: { kind: string; id: string }) =>
  (story.trash ?? []).some((t) => t.kind === target.kind && t.id === target.id);

export function ownedDocuments(story: Story): Set<string> {
  return new Set(
    [
      ...story.scenes,
      ...story.actors,
      ...story.objects,
      ...story.entities,
    ].flatMap((r) => (r.documentId === undefined ? [] : [r.documentId])),
  );
}

export function trashedDocuments(story: Story): Set<string> {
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

export function activeStory(story: Story): Story {
  if (!story.trash?.length || projections.has(story)) return story;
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
  const visible = (ref: Ref) => !hidden.has(`${ref.kind}:${ref.id}`);
  const drives = story.drives.filter(
    (d) => d.actorId === null || visible({ kind: "actor", id: d.actorId }),
  );
  for (const d of story.drives)
    if (!drives.includes(d)) hidden.add(`drive:${d.id}`);
  const facts = story.facts.filter((f) => f.about.every(visible));
  for (const f of story.facts)
    if (!facts.includes(f)) hidden.add(`fact:${f.id}`);
  const versions = story.versions.filter((v) =>
    v.by.every((id) => visible({ kind: "actor", id })),
  );
  for (const v of story.versions)
    if (!versions.includes(v)) hidden.add(`version:${v.id}`);
  let knowledge = story.knowledge.filter(
    (k) => visible({ kind: "actor", id: k.actor }) && visible(k.what),
  );
  for (const k of story.knowledge)
    if (!knowledge.includes(k)) hidden.add(`knowledge:${k.id}`);
  // Knowledge can name other knowledge; suspend the whole dependency chain.
  for (;;) {
    const kept = knowledge.filter((k) => visible(k.what));
    if (kept.length === knowledge.length) break;
    for (const k of knowledge)
      if (!kept.includes(k)) hidden.add(`knowledge:${k.id}`);
    knowledge = kept;
  }
  const scenes = story.scenes
    .filter((s) => visible({ kind: "scene", id: s.id }))
    .map((s) => {
      const { viewpoint, ...rest } = s;
      return {
        ...rest,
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
  let layout = story;
  for (const removed of story.scenes.filter(
    (s) => !visible({ kind: "scene", id: s.id }),
  ))
    layout = preserveSiblingPlacement(
      layout,
      { ...layout, scenes: layout.scenes.filter((s) => s.id !== removed.id) },
      [removed],
    );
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
      placements: story.timeline.placements.filter((p) =>
        visible({ kind: "scene", id: p.scene }),
      ),
      reveals: story.timeline.reveals.filter((r) =>
        visible({ kind: "scene", id: r.scene }),
      ),
    },
  };
  sources.set(next, story);
  projections.add(next);
  return next;
}

/** Check the independent marker even when the rest of a partially synced bible is invalid. */
export function parseTrash(value: unknown): Result<TrashTarget[], string> {
  if (!Array.isArray(value)) return err("Trash must be a list of identities.");
  const seen = new Set<string>();
  const targets: TrashTarget[] = [];
  for (const item of value as unknown[]) {
    if (typeof item !== "object" || item === null)
      return err("Invalid Trash identity.");
    const t = item as Record<string, unknown>;
    if (
      typeof t.kind !== "string" ||
      !["scene", "actor", "object", "entity", "document"].includes(t.kind) ||
      typeof t.id !== "string" ||
      !t.id.trim() ||
      t.id === "demiurge:world-scratchpad" ||
      Object.keys(t).some((k) => !["kind", "id", "documentId"].includes(k)) ||
      (t.documentId !== undefined &&
        (typeof t.documentId !== "string" ||
          !t.documentId.trim() ||
          t.documentId === "demiurge:world-scratchpad"))
    )
      return err("Invalid Trash identity or document owner.");
    const key = `${t.kind}:${t.id}`;
    if (seen.has(key)) return err("Duplicate Trash identity.");
    seen.add(key);
    targets.push(t as TrashTarget);
  }
  return ok(targets);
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
  story: Story,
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
        source.scenes
          .find((s) => s.id === ref.id)
          ?.pressures.some(missingDrive) ?? false
      );
    case "drive_without_scene":
      return source.scenes.some(
        (s) => missingScene(s.id) && s.pressures.includes(ref.id),
      );
    case "drive_unopposed":
      return source.drives.some(
        (d) =>
          (missingDrive(d.id) && d.relations.some((r) => r.to === ref.id)) ||
          (d.id === ref.id && d.relations.some((r) => missingDrive(r.to))),
      );
    case "event_unreferenced":
      return source.scenes.some(
        (s) => missingScene(s.id) && s.depicts.includes(ref.id),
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
  kind: "scene" | "book" | "chapter",
  id: string,
  index: number,
): Result<number, string> {
  const moving = (s: Story["scenes"][number]) =>
    kind === "scene"
      ? s.id === id
      : kind === "book"
        ? s.bookId === id
        : s.chapterId === id;
  const active = activeStory(story).scenes;
  const rest = story.scenes.filter((s) => !moving(s));
  const visibleRest = active.filter((s) => !moving(s));
  if (!Number.isInteger(index) || index < 0 || index > visibleRest.length)
    return err(`index must be a whole number from 0 to ${visibleRest.length}`);
  const start = story.scenes.findIndex(moving);
  const visibleIds = new Set(active.map((s) => s.id));
  if (
    start !== -1 &&
    story.scenes.slice(0, start).filter((s) => visibleIds.has(s.id)).length ===
      index
  )
    return ok(Math.min(start, rest.length));
  const before = visibleRest[index];
  return ok(
    before === undefined
      ? rest.length
      : rest.findIndex((s) => s.id === before.id),
  );
}
