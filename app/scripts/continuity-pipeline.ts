/** This file also runs verbatim inside the detached pre-mission checkout.
 * Keep production imports limited to APIs present at 405ec020. */
import {
  type BookkeepingResult,
  captureProseSnapshot,
  runBookkeeping,
} from "../src/agent/bookkeeping";
import { createAgentRunner } from "../src/agent/runner";
import { createDocumentEditor } from "../src/editor/document-editor";
import type { BackendProfile, Fetch } from "../src/llm/types";
import { createMemoryStorage } from "../src/storage/memory";
import type { StorageAdapter } from "../src/storage/types";
import { addSceneWithDocument, loadStory, saveStory } from "../src/story/store";
import type { Ref, Story } from "../src/story/story";
import { activeStory } from "../src/story/trash";
import { sceneEventId, WORLD_FRAME } from "../src/time/timeline";
import {
  type ContinuityScene,
  continuityBraindump,
  continuityIssues,
  continuityScenes,
} from "./fixtures/continuity-world";

export const ingestionMessage = `Store this settled story world using the production tools, including dates, changes, bonds, numeric tracks and who knows each secret when. Choose the appropriate available record homes. Save everything directly without asking for confirmation; if a detail has no dedicated field in the available tools, store it in the best available record or notes instead of stopping. Use direct tool calls; run is unavailable here. Do not draft scenes or prose. Do not omit future events or secret truths.\n\n${continuityBraindump}`;

export function recordCounts(story: Story) {
  const result: Record<string, number> = {
    relationships: 0,
    entityStates: 0,
    etudes: 0,
    etudeLinks: 0,
  };
  for (const [kind, records] of Object.entries(story))
    if (Array.isArray(records)) result[kind] = records.length;
  result.events = story.timeline.events.length;
  result.positions = story.timeline.positions.length;
  return result;
}

export interface Finding {
  id: string;
  kind: string;
  text: string;
  rationale?: string;
  evidence?: string;
}

/** No LLM judge. Count unique seeds, retain every match and unmatched alert.
 * Matching uses descriptions only: rationale/evidence can quote correct world
 * data or every paragraph and would otherwise inflate recall. */
export function scoreContinuity(scene: string, findings: readonly Finding[]) {
  const seeds = continuityIssues.filter((issue) => issue.scene === scene);
  const matches = findings
    .filter((f) => f.kind === "discrepancy")
    .map((finding) => {
      const text = finding.text.toLowerCase();
      const issues = seeds
        .filter((issue) =>
          issue.match.every((group) =>
            group.some((part) => {
              if (/^\d+$/.test(part))
                return new RegExp(`\\b${part}\\b`).test(text);
              return text.includes(part);
            }),
          ),
        )
        .map((issue) => issue.id);
      return { finding: finding.id, text: finding.text, issues };
    });
  const caught = new Set(matches.flatMap((m) => m.issues));
  const count = (kind: "structural" | "control") => ({
    caught: seeds.filter((s) => s.kind === kind && caught.has(s.id)).length,
    seeded: seeds.filter((s) => s.kind === kind).length,
    missed: seeds
      .filter((s) => s.kind === kind && !caught.has(s.id))
      .map((s) => s.id),
  });
  return {
    structural: count("structural"),
    controls: count("control"),
    matches,
    falseAlarms: matches.filter((m) => m.issues.length === 0),
    duplicateAlerts: matches.filter(
      (m, i) =>
        m.issues.length > 0 &&
        m.issues.every((id) =>
          matches.slice(0, i).some((old) => old.issues.includes(id)),
        ),
    ),
  };
}

const normalized = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const withoutArticle = (s: string) => normalized(s).replace(/^the /, "");
function resolveAnchor<T extends { id: string }>(
  records: readonly T[],
  label: string,
  name: (record: T) => string,
  kind: string,
): T {
  const target = normalized(label);
  const targetBare = withoutArticle(label);
  const exact = records.filter((record) => normalized(name(record)) === target);
  const matches =
    exact.length === 1
      ? exact
      : records.filter(
          (record) =>
            withoutArticle(name(record)) === targetBare ||
            withoutArticle(record.id) === targetBare,
        );
  if (matches.length !== 1)
    throw new Error(
      `Missing or ambiguous ${kind} anchor "${label}" (${matches.length} matches). Available: ${records.map((r) => `${r.id}: ${name(r)}`).join("; ")}`,
    );
  const result = matches[0];
  if (!result) throw new Error("Anchor disappeared");
  return result;
}

/** Only attaches authored prose and its scene metadata/time to ingested refs.
 * Never manufactures a missing actor, event, fact, knowledge or state. */
export async function attachScene(
  storage: StorageAdapter,
  draft: ContinuityScene,
) {
  let story = activeStory((await loadStory(storage))._unsafeUnwrap());
  const event = resolveAnchor(
    story.timeline.events,
    draft.event,
    (e) => e.label,
    "event",
  );
  const actors = draft.actors.map(
    (name) => resolveAnchor(story.actors, name, (a) => a.name, "actor").id,
  );
  const viewpoint = resolveAnchor(
    story.actors,
    draft.viewpoint,
    (a) => a.name,
    "viewpoint",
  ).id;
  const withholds: Ref[] = [];
  const unresolvedWithholds: string[] = [];
  for (const phrase of draft.withholds) {
    const records = story.facts.filter((fact) =>
      normalized(fact.text).includes(normalized(phrase)),
    );
    if (records.length === 1 && records[0]) {
      withholds.push({ kind: "fact", id: records[0].id });
    } else {
      unresolvedWithholds.push(phrase);
    }
  }
  const positions = story.timeline.positions.filter(
    (p) => p.event === event.id && p.frame === WORLD_FRAME,
  );
  if (positions.length !== 1 || !positions[0])
    throw new Error(
      `Event "${draft.event}" needs one ingested world position; found ${positions.length}.`,
    );
  const position = positions[0];
  const id = `continuity-${draft.id}`;
  if (story.scenes.some((s) => s.id === id))
    throw new Error(`Scene anchor collision: ${id}`);
  const content = draft.prose.split("\n\n").map((text, i) => ({
    type: "p",
    id: `${id}-${i}`,
    children: [{ text }],
  }));
  (
    await addSceneWithDocument(
      storage,
      { id, title: draft.title, content, updatedAt: 2 },
      2,
    )
  )._unsafeUnwrap();
  story = activeStory((await loadStory(storage))._unsafeUnwrap());
  story.scenes = story.scenes.map((scene) =>
    scene.id === id
      ? {
          ...scene,
          actors,
          viewpoint,
          depicts: [event.id],
          withholds,
        }
      : scene,
  );
  // Register the scene's own timeline event so placements and positions compile
  // cleanly without spurious missing-event contradictions.
  const sceneEvent = sceneEventId(id);
  if (!story.timeline.events.some((e) => e.id === sceneEvent))
    story.timeline.events.push({
      id: sceneEvent,
      label: draft.title,
      summary: "",
    });
  // Exactly the ingested event's interval, not a second hand-authored chronology.
  story.timeline.positions.push({ ...position, event: sceneEvent });
  const placement = {
    scene: id,
    continues: false,
    authority: { level: "asserted" as const },
    constraints: [
      { event: event.id, relation: "simultaneous" as const, duration: null },
    ],
  };
  // A position alone does not disable manuscript-order default edges. Explicit
  // placements keep this flashback sequence from contradicting its own clock.
  story.timeline.placements.push(placement);
  (await saveStory(storage, story, 3))._unsafeUnwrap();
  const snapshot = captureProseSnapshot({
    documentId: id,
    editor: createDocumentEditor(content),
  });
  return {
    draft: draft.id,
    scene: id,
    event: event.id,
    actors,
    viewpoint,
    withholds,
    unresolvedWithholds,
    position,
    placement,
    snapshot,
  };
}

type Audit = {
  phase: string;
  url: string;
  request: unknown;
  status?: number;
  response?: string;
  error?: string;
};
export interface ContinuityRun {
  initialCounts: Record<string, number>;
  ingestedCounts: Record<string, number>;
  ingestedStory?: Story;
  attachedStory?: Story;
  ingestion?: unknown;
  anchors: Awaited<ReturnType<typeof attachScene>>[];
  scenes: {
    id: string;
    output: BookkeepingResult;
    score: ReturnType<typeof scoreContinuity>;
  }[];
  audit: Audit[];
  error?: string;
}

export function continuitySummary(run: ContinuityRun) {
  const scores = run.scenes.map((s) => s.score);
  return {
    structural: {
      caught: scores.reduce((n, s) => n + s.structural.caught, 0),
      seeded: continuityIssues.filter((i) => i.kind === "structural").length,
    },
    controls: {
      caught: scores.reduce((n, s) => n + s.controls.caught, 0),
      seeded: continuityIssues.filter((i) => i.kind === "control").length,
    },
    falseAlarms: scores.reduce((n, s) => n + s.falseAlarms.length, 0),
    checkedScenes: run.scenes.length,
    expectedScenes: continuityScenes.length,
    complete: !run.error && run.scenes.length === continuityScenes.length,
  };
}

export async function runContinuity(
  profile: BackendProfile,
  transport: Fetch,
  checkpoint?: (run: ContinuityRun) => Promise<void>,
): Promise<ContinuityRun> {
  const storage = createMemoryStorage();
  const run: ContinuityRun = {
    initialCounts: {
      ...recordCounts((await loadStory(storage))._unsafeUnwrap()),
      storedStoryRecords: (await storage.storyRecords.list())._unsafeUnwrap()
        .length,
    },
    ingestedCounts: {},
    anchors: [],
    scenes: [],
    audit: [],
  };
  let phase = "ingestion";
  const audited: Fetch = async (url, init) => {
    const entry: Audit = {
      phase,
      url: String(url),
      request: JSON.parse(String(init.body)),
    };
    // Requests contain no auth headers or profile credentials. This is public fixture data.
    run.audit.push(entry);
    try {
      const response = await transport(url, init);
      entry.status = response.status;
      entry.response = await response.clone().text();
      return response;
    } catch (error) {
      entry.error = String(error);
      throw error;
    } finally {
      await checkpoint?.(run);
    }
  };
  try {
    if (Object.values(run.initialCounts).some((n) => n !== 0))
      throw new Error("Continuity ingestion must start empty");
    const runner = createAgentRunner({
      storage,
      bindings: { plan: { profile }, prose: { profile } },
      fetch: audited,
      scripts: {
        run: async () => ({
          kind: "failed",
          message:
            "Use direct tool calls. This Bun harness refuses script execution.",
          printed: [],
        }),
      },
    });
    const started = await runner.start({
      role: "plan",
      scope: { kind: "world" },
    });
    if (started.isErr())
      throw new Error(
        `Cannot start Co-author: ${JSON.stringify(started.error)}`,
      );
    const sent = await runner.send(started.value.id, ingestionMessage);
    if (sent.isErr())
      throw new Error(
        `Co-author ingestion failed: ${JSON.stringify(sent.error)}`,
      );
    const result = sent.value;
    run.ingestion = result;
    run.ingestedStory = activeStory((await loadStory(storage))._unsafeUnwrap());
    run.ingestedCounts = recordCounts(run.ingestedStory);
    await checkpoint?.(run);
    if (result.status !== "done")
      throw new Error(
        `Co-author ingestion incomplete: ${result.session.stopped ?? result.status}`,
      );
    if (run.ingestedStory.scenes.length)
      throw new Error(
        "Co-author created scenes during world ingestion; the fixture requires the same three drafted scenes in both builds.",
      );
    // Attach every scene before checking, so both builds see the same telling order.
    for (const draft of continuityScenes)
      run.anchors.push(await attachScene(storage, draft));
    run.attachedStory = activeStory((await loadStory(storage))._unsafeUnwrap());
    for (const anchor of run.anchors) {
      phase = anchor.draft;
      const checked = await runBookkeeping({
        storage,
        profile,
        snapshot: anchor.snapshot,
        fallbackTitle:
          continuityScenes.find((s) => s.id === anchor.draft)?.title ??
          anchor.draft,
        bounds: { maxTurns: 8, maxToolCalls: 24, maxSuggestions: 12 },
        fetch: audited,
        stream: false,
      });
      if (checked.isErr())
        throw new Error(
          `Check scene ${anchor.draft}: ${JSON.stringify(checked.error)}`,
        );
      const output = checked.value;
      run.scenes.push({
        id: anchor.draft,
        output,
        score: scoreContinuity(anchor.draft, output.suggestions),
      });
      await checkpoint?.(run);
    }
  } catch (error) {
    run.error = error instanceof Error ? error.message : String(error);
  } finally {
    storage.close();
    await checkpoint?.(run);
  }
  return run;
}
