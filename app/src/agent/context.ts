import { projectProse } from "../content/projections";
import { isScratchpadId } from "../story/scratchpad-id";
import { activeStory } from "../story/trash";
/**
 * The context packet: what the story agent is told about the bible at the
 * start of each writer message, assembled from the store for the session's
 * scope. It is deterministic: the same bible and prose give the same packet,
 * byte for byte, so a session can be replayed and two packets compared.
 *
 * Planning uses story queries (`story/queries.ts`). Prose uses only the
 * scene projection, since a record’s full history can disclose later events.
 *
 * - World: the premise, the scenes in telling order, the open questions and
 *   the contradictions.
 * - Scene: the scene record, `reader-order --before` the scene (what the
 *   reader has been told and what is held back, the viewpoint character's
 *   marks, and each count as the scene opens and as it changes), each event
 *   it depicts, each person in it, what it touches, and its prose so far.
 * - Record: the record, what it touches, and the scenes that touch it.
 */

import { errAsync, okAsync, type Result, type ResultAsync } from "neverthrow";
import type { StorageAdapter, StorageError } from "../storage/types";
import {
  type Contradiction,
  storyContradictions,
} from "../story/contradictions";
import {
  contradictionReport,
  listQuery,
  readerOrderQuery,
  scenesQuery,
  showQuery,
  touchesQuery,
} from "../story/queries";
import { describe, formatRef, parseRef } from "../story/refs";
import { projectScene, sceneEvidence } from "../story/scene-evidence";
import { linkedSources } from "../story/sources";
import {
  articleDocument,
  loadStory,
  type StoryStoreError,
} from "../story/store";
import { type StoredProse, storedProse } from "../story/stored-prose";
import {
  type Ref,
  refExists,
  resolveRef,
  SCENE_LINK_KINDS,
  type Story,
} from "../story/story";

import { type AgentScope, agentScopeProblem } from "./scope";

export type { AgentScope } from "./scope";

export type ContextSection = { title: string; lines: string[] };

export type ContextPacket = {
  scope: AgentScope;
  sections: ContextSection[];
  /**
   * What it could have told of, as refs. Nothing here reads it. Older
   * builds (up to `c84bbb1a`) do when they try a synced turn again, and
   * without it they refuse one whose context has changed since.
   */
  sources?: string[];
  /**
   * What was in Trash then, as refs. The next message is compared with it, to
   * say what has gone there since (`talk/turn-context.ts`).
   */
  trash?: string[];
};

/** The scope names a scene or record the bible doesn't have. */
export type ScopeError = { kind: "invalid_scope"; message: string };

export type ContextError = ScopeError | StoryStoreError | StorageError;

export type PacketOptions = {
  /**
   * Whether a scene packet ends with the scene's stored prose ("Its prose so
   * far") and includes its word count. Prose generation takes the prose
   * before the cursor from the open editor (`context/builder.ts`).
   */
  prose?: boolean;
  /**
   * Whether a scene packet has what the scene touches ("What it touches").
   * Prose generation leaves it out: the events and people it depicts are
   * already in the packet, and the step past them is for planning, not for
   * writing the next lines.
   */
  touches?: boolean;
  /** Prose sees only resolved scene state. Planning sees the full history. */
  forProse?: boolean;
};

/** The title of a scene packet's prose section. */
export const SCENE_PROSE_SECTION = "Its prose so far";

/** The title of the section of what a scene or record touches. */
export const TOUCHES_SECTION = "What it touches";

/** The packet for `scope` from the bible and prose in `storage` now. */
export function buildContextPacket(
  storage: StorageAdapter,
  scope: AgentScope,
  options: PacketOptions = {},
): ResultAsync<ContextPacket, ContextError> {
  // The stored excerpt is the entire source. Never open the pad, even on retry.
  if (scope.kind === "scratchpad") {
    const problem = agentScopeProblem(scope, 2);
    return problem
      ? errAsync({ kind: "invalid_scope", message: problem })
      : okAsync({
          scope: structuredClone(scope),
          sources: [],
          sections: [
            { title: "Chosen Scratchpad text", lines: [scope.excerpt] },
          ],
        });
  }
  return loadStory(storage)
    .map(activeStory)
    .mapErr((error): ContextError => error)
    .andThen((story) => {
      const problem = scopeProblem(story, scope);
      if (problem !== undefined) return errAsync(problem);
      const findings = scope.kind === "world" ? storyContradictions(story) : [];
      // The editor supplies its own window for writing. A saved word count
      // can be stale and changes the prefix before the rest of the bible.
      return storedProse(storage, story, {
        includeWordCount: scope.kind !== "scene" || options.prose !== false,
      })
        .mapErr((error): ContextError => error)
        .andThen((prose) =>
          articleProse(storage, story, scope).map((article) => ({
            scope,
            sources: contextSources(story, scope, findings),
            sections: [
              ...sections(story, prose, scope, findings, options),
              ...article,
            ].filter(
              (section) =>
                scope.kind !== "scene" ||
                ((options.prose !== false ||
                  section.title !== SCENE_PROSE_SECTION) &&
                  (options.touches !== false ||
                    section.title !== TOUCHES_SECTION)),
            ),
          })),
        );
    });
}

/** Why `scope` doesn't fit `story`, if it doesn't. */
export function scopeProblem(
  story: Story,
  scope: AgentScope,
): ScopeError | undefined {
  story = activeStory(story);
  const invalid = (message: string): ScopeError => ({
    kind: "invalid_scope",
    message,
  });
  if (scope.kind === "scratchpad") {
    const problem = agentScopeProblem(scope, 2);
    return problem ? invalid(problem) : undefined;
  }
  if (scope.kind === "chapter")
    return story.chapters.some((c) => c.id === scope.chapter)
      ? undefined
      : invalid(`The story has no chapter ${scope.chapter}`);
  if (scope.kind === "scene") {
    return story.scenes.some((scene) => scene.id === scope.scene)
      ? undefined
      : invalid(`The story has no scene ${scope.scene}`);
  }
  if (scope.kind === "record") {
    const ref = parseRef(scope.ref).map((r) => resolveRef(story, r));
    if (ref.isErr()) return invalid(ref.error);
    return refExists(story, ref.value)
      ? undefined
      : invalid(`The story has no ${scope.ref}`);
  }
  return undefined;
}

/** The packet as the text that opens a writer's message. */
export function packetText(packet: ContextPacket): string {
  return [
    `# Context: ${scopeName(packet.scope)}`,
    ...packet.sections.map(sectionText),
  ].join("\n\n");
}

/** One section as the packet's text sets it. */
export function sectionText({ title, lines }: ContextSection): string {
  return `## ${title}\n\n${lines.join("\n")}`;
}

export function scopeName(scope: AgentScope): string {
  switch (scope.kind) {
    case "scratchpad":
      return "chosen Scratchpad excerpt";
    case "world":
      return "the whole story";
    case "chapter":
      return `chapter:${scope.chapter}`;
    case "scene":
      return `scene:${scope.scene}`;
    case "record":
      return scope.ref;
  }
}

/** A query's lines; a query the checked scope still can't answer says so. */
const linesOf = (result: Result<{ lines: string[] }, { message: string }>) =>
  result.match(
    (found) => found.lines,
    (error) => [`(not available: ${error.message})`],
  );

function sections(
  story: Story,
  prose: StoredProse,
  scope: AgentScope,
  findings: readonly Contradiction[],
  options: PacketOptions,
): ContextSection[] {
  switch (scope.kind) {
    case "scratchpad":
      return [{ title: "Chosen Scratchpad text", lines: [scope.excerpt] }];
    case "chapter": {
      const chapter = story.chapters.find((c) => c.id === scope.chapter);
      return [
        { title: `Chapter ${scope.chapter}`, lines: [JSON.stringify(chapter)] },
        ...story.scenes
          .filter((s) => s.chapterId === scope.chapter)
          .flatMap((scene) => [
            {
              title: `Scene ${scene.id}`,
              lines: linesOf(
                showQuery(story, { kind: "scene", id: scene.id }, prose),
              ),
            },
            {
              title: `Prose of scene:${scene.id}`,
              lines: [sceneProse(prose, scene.id)],
            },
          ]),
      ];
    }
    case "world":
      return worldSections(story, findings);
    case "scene":
      return sceneSections(story, prose, scope.scene, options);
    case "record":
      return recordSections(story, prose, scope.ref);
  }
}

const orNone = (lines: string[]) => (lines.length === 0 ? ["(none)"] : lines);

function worldSections(
  story: Story,
  findings: readonly Contradiction[],
): ContextSection[] {
  return [
    { title: "Premise", lines: [story.premise.trim() || "(none yet)"] },
    {
      title: "Scenes in telling order",
      lines: orNone(listQuery(story, "scene").lines),
    },
    {
      title: "Open questions",
      lines: orNone(listQuery(story, "open-question").lines),
    },
    { title: "Contradictions", lines: contradictionReport(findings).lines },
  ];
}

function sceneSections(
  story: Story,
  prose: StoredProse,
  id: string,
  { forProse }: PacketOptions,
): ContextSection[] {
  const scene = story.scenes.find((s) => s.id === id);
  if (scene === undefined) return [];
  // Planning can consult the full record. A prose request must never inherit
  // showQuery's backlinks, which include later changes and disclosures.
  if (forProse) {
    const context = projectScene(story, id);
    const { lines, peopleLines, visible } = sceneEvidence(
      story,
      scene,
      context,
    );
    const name = (r: Ref) => describe(story, r);
    const depicted = scene.depicts.flatMap((event) => {
      const found = story.timeline.events.find((e) => e.id === event);
      if (!found || !visible({ kind: "event", id: event })) return [];
      return [
        `event:${event}`,
        `label: ${found.label}`,
        found.summary,
        ...story.participants
          .filter((p) => p.event === event && visible(p.who))
          .map((p) => `${name(p.who)} ${p.role}`),
      ].filter(Boolean);
    });
    return [
      {
        title: "The scene",
        lines: [
          name({ kind: "scene", id }),
          scene.summary,
          ...(scene.viewpoint && visible({ kind: "actor", id: scene.viewpoint })
            ? [`Viewpoint: ${name({ kind: "actor", id: scene.viewpoint })}`]
            : []),
          ...SCENE_LINK_KINDS.flatMap((how) =>
            scene[how].filter(visible).map((r) => `${how}: ${name(r)}`),
          ),
          ...scene.pressures
            .filter((id) => visible({ kind: "drive", id }))
            .map((id) => name({ kind: "drive", id })),
          ...lines,
        ].filter(Boolean),
      },
      {
        title: "What the reader has been told before it",
        lines: orNone(
          context.reader.told
            .filter((t) => visible(t.ref))
            .map(
              (t) =>
                `${name(t.ref)} (${t.tellings.map((h) => h.how).join(", ")})`,
            ),
        ),
      },
      { title: "Events it depicts", lines: orNone(depicted) },
      { title: "People in it", lines: orNone(peopleLines) },
      { title: SCENE_PROSE_SECTION, lines: [sceneProse(prose, id)] },
    ];
  }
  const show = (ref: Ref) => linesOf(showQuery(story, ref, prose));
  const people = [
    ...scene.actors,
    ...(scene.viewpoint === undefined || scene.actors.includes(scene.viewpoint)
      ? []
      : [scene.viewpoint]),
  ];
  return [
    { title: "The scene", lines: show({ kind: "scene", id }) },
    {
      title: "What the reader has been told before it",
      lines: linesOf(readerOrderQuery(story, id)),
    },
    {
      title: "Events it depicts",
      lines: orNone(
        scene.depicts.flatMap((event, i) => [
          ...(i === 0 ? [] : [""]),
          ...show({ kind: "event", id: event }),
        ]),
      ),
    },
    {
      title: "People in it",
      lines: orNone(
        people.flatMap((actor, i) => [
          ...(i === 0 ? [] : [""]),
          ...show({ kind: "actor", id: actor }),
        ]),
      ),
    },
    {
      title: TOUCHES_SECTION,
      lines: linesOf(touchesQuery(story, { kind: "scene", id })),
    },
    {
      title: SCENE_PROSE_SECTION,
      lines: [sceneProse(prose, id)],
    },
  ];
}

function sceneProse(prose: StoredProse, id: string): string {
  const notRead = prose.notRead.find((n) => n.scene === id);
  if (notRead) return `(could not be read: ${notRead.message})`;
  return (
    prose.prose.find((p) => p.scene === id)?.text.trimEnd() ||
    "(not written yet)"
  );
}

function recordSections(
  story: Story,
  prose: StoredProse,
  text: string,
): ContextSection[] {
  const parsed = parseRef(text);
  if (parsed.isErr()) return [];
  // A record folded into another is read as the one it went to.
  const ref = resolveRef(story, parsed.value);
  return [
    { title: formatRef(ref), lines: linesOf(showQuery(story, ref, prose)) },
    { title: TOUCHES_SECTION, lines: linesOf(touchesQuery(story, ref)) },
    {
      title: "Scenes that touch it",
      lines: linesOf(scenesQuery(story, ref)),
    },
  ];
}

/** Follow structured story links, never names or text, to retain visibility provenance.
 * A connected record may supply a label in a query even when not shown in full. */
function contextSources(
  story: Story,
  scope: AgentScope,
  findings: readonly Contradiction[],
): string[] {
  if (scope.kind === "scratchpad") return [];
  const refs = new Set<string>();
  const add = (ref: Ref) => refs.add(formatRef(ref));
  if (scope.kind === "record") {
    const ref = parseRef(scope.ref);
    if (ref.isOk()) add(resolveRef(story, ref.value));
    const scenes = ref.isOk() ? scenesQuery(story, ref.value) : null;
    if (scenes?.isOk())
      for (const s of scenes.value.data) add({ kind: "scene", id: s.scene });
  } else if (scope.kind === "chapter") {
    for (const scene of story.scenes.filter(
      (s) => s.chapterId === scope.chapter,
    ))
      add({ kind: "scene", id: scene.id });
  } else {
    const end =
      scope.kind === "world"
        ? story.scenes.length
        : story.scenes.findIndex((s) => s.id === scope.scene) + 1;
    for (const s of story.scenes.slice(0, end))
      add({ kind: "scene", id: s.id });
  }
  if (scope.kind === "world") {
    for (const q of story.openQuestions) {
      add({ kind: "openQuestion", id: q.id });
      for (const ref of q.about) add(ref);
      for (const c of q.candidates) for (const ref of c.touches) add(ref);
    }
    // Contradictions can involve records outside a scene or open question.
    const memberships = new Set(
      findings.flatMap((f) => (f.source === "membership" ? [f.id] : [])),
    );
    for (const m of story.memberships) {
      if (!memberships.has(m.id)) continue;
      add({ kind: "actor", id: m.member });
      add({ kind: "actor", id: m.group });
    }
    for (const f of story.facts) add({ kind: "fact", id: f.id });
    for (const v of story.versions) add({ kind: "version", id: v.id });
    for (const k of story.knowledge) add({ kind: "knowledge", id: k.id });
  }
  return linkedSources(story, refs);
}

/** Read only the canonical, active article owner. Never follow a reserved pad link. */
function articleProse(
  storage: StorageAdapter,
  story: Story,
  scope: AgentScope,
): ResultAsync<ContextSection[], ContextError> {
  if (scope.kind !== "record") return okAsync([]);
  const parsed = parseRef(scope.ref);
  if (parsed.isErr()) return okAsync([]);
  const ref = resolveRef(story, parsed.value);
  if (!["actor", "object", "entity"].includes(ref.kind)) return okAsync([]);
  const id = articleDocument(story, ref);
  const section = (text: string): ContextSection[] => [
    { title: "Its article prose", lines: [text] },
  ];
  if (id === undefined) return okAsync(section("(not written yet)"));
  if (isScratchpadId(id))
    return errAsync({
      kind: "invalid_scope",
      message: "An article cannot disclose the Scratchpad.",
    });
  return storage.documents
    .load(id)
    .mapErr((e): ContextError => e)
    .andThen((doc) => {
      if (doc.purpose !== undefined)
        return errAsync<ContextSection[], ContextError>({
          kind: "invalid_scope",
          message: "An article cannot disclose the Scratchpad.",
        });
      const prose = projectProse(doc.content);
      return okAsync(
        section(
          prose.isOk()
            ? prose.value.text || "(not written yet)"
            : `(document ${id} is not valid content)`,
        ),
      );
    })
    .orElse((error) =>
      error.kind === "not_found"
        ? okAsync(section(`(document ${id} does not exist)`))
        : errAsync(error),
    );
}
