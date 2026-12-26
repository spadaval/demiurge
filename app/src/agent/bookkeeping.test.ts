import { beforeEach, describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { ok, okAsync } from "neverthrow";
import { createDocumentEditor } from "../editor/document-editor";
import { UPSTREAM_HEADER } from "../llm/proxy";
import type { BackendProfile, Fetch, JsonObject } from "../llm/types";
import { openIndexedDbStorage } from "../storage/indexeddb";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter } from "../storage/types";
import {
  addArticleDocument,
  addSceneWithDocument,
  executeStoryCommand,
  loadStory,
  saveStory,
  updateStory,
} from "../story/store";
import { newStory, type Story } from "../story/story";
import { runStoryCommand } from "../story/tools";
import {
  captureProseSnapshot,
  isSnapshotStale,
  runBookkeeping,
} from "./bookkeeping";

import { applyBookkeepingApproval } from "./bookkeeping-approval";
import { planStoryCommands } from "./proposal-plan";

const encoder = new TextEncoder();

interface RecordedRequest {
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly body: JsonObject;
}

type ScriptedSseTurn =
  | {
      readonly kind: "tool_calls";
      readonly calls: readonly {
        readonly id: string;
        readonly name: string;
        readonly args: JsonObject;
      }[];
    }
  | { readonly kind: "text"; readonly text: string }
  | {
      readonly kind: "error";
      readonly status: number;
      readonly message: string;
    };

function sseEvent(
  delta: JsonObject,
  finishReason: string | null = null,
): string {
  return `data: ${JSON.stringify({
    id: "chatcmpl-test",
    object: "chat.completion.chunk",
    model: "scripted-bookkeeper",
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  })}\n\n`;
}

function makeSseResponse(turn: ScriptedSseTurn): Response {
  if (turn.kind === "error") {
    return Response.json(
      { error: { message: turn.message } },
      { status: turn.status },
    );
  }
  const chunks: string[] = [];
  if (turn.kind === "tool_calls") {
    turn.calls.forEach((call, index) => {
      chunks.push(
        sseEvent({
          tool_calls: [
            {
              index,
              id: call.id,
              type: "function",
              function: {
                name: call.name,
                arguments: JSON.stringify(call.args),
              },
            },
          ],
        }),
      );
    });
    chunks.push(sseEvent({}, "tool_calls"));
  } else {
    chunks.push(sseEvent({ content: turn.text }));
    chunks.push(sseEvent({}, "stop"));
  }
  chunks.push("data: [DONE]\n\n");

  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(encoder.encode(chunk));
        }
        controller.close();
      },
    }),
    { headers: { "Content-Type": "text/event-stream" } },
  );
}

function createScriptedFetch(turns: readonly ScriptedSseTurn[]): {
  fetch: Fetch;
  requests: RecordedRequest[];
} {
  const queue = [...turns];
  const requests: RecordedRequest[] = [];
  const fetch: Fetch = async (url, init) => {
    const rawHeaders = init.headers ?? {};
    const headers: Record<string, string> = {};
    if (rawHeaders instanceof Headers) {
      rawHeaders.forEach((v, k) => {
        headers[k.toLowerCase()] = v;
      });
    } else if (Array.isArray(rawHeaders)) {
      for (const [k, v] of rawHeaders) {
        headers[k.toLowerCase()] = v;
      }
    } else {
      for (const [k, v] of Object.entries(rawHeaders)) {
        headers[k.toLowerCase()] = v;
      }
    }
    const body = JSON.parse(String(init.body ?? "{}")) as JsonObject;
    requests.push({ url, headers, body });
    const next = queue.shift();
    if (!next) {
      return Response.json(
        { error: { message: "No scripted turn remaining" } },
        { status: 500 },
      );
    }
    return makeSseResponse(next);
  };
  return { fetch, requests };
}

async function seedWorld(
  storage: StorageAdapter = createMemoryStorage(),
): Promise<{
  storage: StorageAdapter;
  sceneDocId: string;
  articleDocId: string;
}> {
  const base: Story = {
    ...newStory("A lighthouse keeper guards an abandoned harbor."),
    actors: [
      {
        id: "mara",
        name: "Mara Vance",
        kind: "person",
        notes: "Keeps the outer beacon lit. Never carries a brass compass.",
      },
    ],
    entities: [
      {
        id: "harbor",
        name: "Silt Harbor",
        kind: "place",
        notes: "Ice-free only in summer.",
      },
    ],
    facts: [
      {
        id: "mara-no-compass",
        text: "Mara lost her brass compass ten years ago at sea.",
        about: [{ kind: "actor", id: "mara" }],
      },
    ],
  };
  (await saveStory(storage, base, 1000))._unsafeUnwrap();

  (
    await addSceneWithDocument(
      storage,
      {
        id: "arrival",
        title: "Arrival at Silt Harbor",
        content: [
          {
            type: "p",
            id: "p1",
            children: [
              {
                text: "Mara Vance stepped off the ferry into Silt Harbor, checking her brass compass against the red fog bell.",
              },
            ],
          },
        ],
        updatedAt: 1001,
      },
      1001,
    )
  )._unsafeUnwrap();
  (
    await runStoryCommand(
      storage,
      { type: "updateScene", id: "arrival", summary: "Mara reaches the dock." },
      1001,
    )
  )._unsafeUnwrap();

  (
    await addArticleDocument(
      storage,
      { kind: "actor", id: "mara" },
      {
        id: "doc-mara",
        title: "Mara Vance",
        content: [
          {
            type: "p",
            id: "a1",
            children: [
              {
                text: "Mara Vance spent twelve winters tending the outer lens and learned to read fog currents by ear.",
              },
            ],
          },
        ],
        updatedAt: 1002,
      },
      1002,
    )
  )._unsafeUnwrap();

  return {
    storage,
    sceneDocId: "arrival",
    articleDocId: "doc-mara",
  };
}

const directProfile: BackendProfile = {
  name: "agent-direct",
  label: "OpenAI-compat Agent",
  kind: "generic",
  baseUrl: "https://llm.example.test/v1/",
  apiKey: "sk-test-secret",
  model: "bookkeeper-mini",
  sampler: { temperature: 0.1 },
};

const proxiedProfile: BackendProfile = {
  name: "agent-proxied",
  label: "Proxied Agent",
  kind: "openrouter",
  baseUrl: "https://openrouter.ai/api/v1",
  apiKey: "should-never-be-sent",
  model: "anthropic/claude-haiku",
  sampler: {},
  proxied: true,
};

describe("Pi agent bookkeeping", () => {
  let storage: StorageAdapter;
  let sceneDocId: string;
  let articleDocId: string;

  beforeEach(async () => {
    const seeded = await seedWorld();
    storage = seeded.storage;
    sceneDocId = seeded.sceneDocId;
    articleDocId = seeded.articleDocId;
  });

  test("a second review shares the instructions and prose up to the edit", async () => {
    const review = async (documentId: string, text: string) => {
      const editor = createDocumentEditor([
        { type: "p", id: "p1", children: [{ text }] },
      ]);
      const scripted = createScriptedFetch([
        { kind: "text", text: "Checked." },
      ]);
      (
        await runBookkeeping({
          storage,
          profile: directProfile,
          snapshot: captureProseSnapshot({ documentId, editor }),
          fallbackTitle: "Harbor",
          fetch: scripted.fetch,
        })
      )._unsafeUnwrap();
      return scripted.requests[0]?.body.messages as { content: string }[];
    };
    const prose =
      "Mara Vance stepped off the ferry into Silt Harbor, checking her brass compass against the red fog bell.";
    (
      await runStoryCommand(
        storage,
        {
          type: "setEntityState",
          id: "fog",
          subject: { kind: "entity", id: "harbor" },
          attribute: "status",
          value: "closed for fog",
        },
        1003,
      )
    )._unsafeUnwrap();
    const before = await review(sceneDocId, prose);
    const after = await review(sceneDocId, `${prose} The needle spun.`);
    const article = await review(articleDocId, "Mara tends the outer beacon.");
    expect(before[0]?.content).toContain("scene:arrival");
    expect(article[0]?.content).toContain("actor:mara");
    const rules = before[0]?.content.split("You are reviewing")[0] ?? "";
    expect(rules).toContain("propose_discrepancy");
    for (const kind of [
      "EntityState",
      "Relationship",
      "Membership",
      "Count",
      "Knowledge",
      "Etude",
    ])
      expect(rules).toContain(kind);
    expect(before[1]?.content).toContain(
      "entity:harbor status: closed for fog",
    );
    expect(article[0]?.content).toStartWith(rules);
    expect(before[1]?.content).toContain(prose);
    expect(after[1]?.content).toStartWith(
      before[1]?.content.split(prose)[0] + prose,
    );
    expect(after[1]?.content).toContain(
      "The needle spun.\n---\nWord count: 21",
    );
  });

  test("executes real query tools via Pi Agent Core, stages summary/fact/discrepancy, and makes zero direct bible writes", async () => {
    const editor = createDocumentEditor([
      {
        type: "p",
        id: "p1",
        children: [
          {
            text: "Mara Vance stepped off the ferry into Silt Harbor, checking her brass compass against the red fog bell.",
          },
        ],
      },
    ]);
    const snapshot = captureProseSnapshot({ documentId: sceneDocId, editor });
    const beforeStory = (await loadStory(storage))._unsafeUnwrap();

    const scripted = createScriptedFetch([
      {
        kind: "tool_calls",
        calls: [
          { id: "c1", name: "show", args: { ref: "scene:arrival" } },
          { id: "c2", name: "wiki", args: {} },
          { id: "c3", name: "show", args: { ref: "actor:mara" } },
        ],
      },
      {
        kind: "tool_calls",
        calls: [
          {
            id: "c4",
            name: "propose_summary",
            args: {
              summary:
                "Mara arrives at Silt Harbor by ferry, consulting a brass compass beside the red fog bell.",
              rationale: "Captures the ferry arrival and fog bell detail.",
              evidence: "checking her brass compass against the red fog bell",
            },
          },
          {
            id: "c5",
            name: "propose_fact",
            args: {
              id: "silt-harbor-fog-bell",
              text: "Silt Harbor has a red fog bell near the ferry landing.",
              subjects: ["entity:harbor", "scene:arrival"],
              rationale: "Established directly in the arrival scene.",
            },
          },
          {
            id: "c6",
            name: "propose_discrepancy",
            args: {
              id: "mara-compass-conflict",
              description:
                "Prose shows Mara using a brass compass, but fact:mara-no-compass says she lost it ten years ago.",
              subjects: ["actor:mara", "scene:arrival"],
              rationale:
                "Direct contradiction with existing actor notes and fact.",
            },
          },
          // Also verify invalid ref rejection does not stage a broken suggestion:
          {
            id: "c7",
            name: "propose_fact",
            args: {
              text: "Invalid subject fact",
              subjects: ["actor:nonexistent"],
              rationale: "Should be rejected by tool validation.",
            },
          },
        ],
      },
      {
        kind: "text",
        text: "Checked the arrival scene and wiki; staged 3 updates for writer review.",
      },
    ]);

    const result = await runBookkeeping({
      storage,
      profile: directProfile,
      snapshot,
      fallbackTitle: "Arrival at Silt Harbor",
      fetch: scripted.fetch,
    });

    expect(result.isOk()).toBe(true);
    const review = result._unsafeUnwrap();

    // Transport respected generic OpenAI-compatible URL and API key.
    expect(scripted.requests).toHaveLength(3);
    expect(scripted.requests[0]?.url).toBe(
      "https://llm.example.test/v1/chat/completions",
    );
    expect(scripted.requests[0]?.headers.authorization).toBe(
      "Bearer sk-test-secret",
    );

    // Turn 2 request actually received real story query results from Turn 1!
    const turn2Messages = scripted.requests[1]?.body.messages as Array<{
      role: string;
      content?: string;
    }>;
    expect(scripted.requests[0]?.body.messages).toEqual(
      turn2Messages.slice(0, 2),
    );
    expect(scripted.requests[1]?.body.tools).toEqual(
      scripted.requests[0]?.body.tools,
    );
    const toolMessages = turn2Messages.filter((m) => m.role === "tool");
    expect(toolMessages.length).toBe(3);
    expect(toolMessages[0]?.content).toContain("Arrival at Silt Harbor");
    expect(toolMessages[1]?.content).toContain("Mara Vance");
    expect(toolMessages[2]?.content).toContain("Never carries a brass compass");

    // Staged suggestions: summary + inferred fact + discrepancy (invalid ref rejected).
    expect(review.suggestions).toHaveLength(3);
    expect(review.suggestions.map((s) => s.kind)).toEqual([
      "summary",
      "fact",
      "discrepancy",
    ]);
    expect(review.suggestions[0]?.command).toEqual({
      type: "updateScene",
      id: "arrival",
      summary:
        "Mara arrives at Silt Harbor by ferry, consulting a brass compass beside the red fog bell.",
    });
    expect(review.suggestions[1]?.command).toEqual({
      type: "addFact",
      id: "silt-harbor-fog-bell",
      text: "Silt Harbor has a red fog bell near the ferry landing.",
      about: [
        { kind: "entity", id: "harbor" },
        { kind: "scene", id: "arrival" },
      ],
    });
    expect(review.suggestions[2]?.command).toEqual({
      type: "addOpenQuestion",
      id: "mara-compass-conflict",
      question:
        "Prose shows Mara using a brass compass, but fact:mara-no-compass says she lost it ten years ago.",
      about: [
        { kind: "actor", id: "mara" },
        { kind: "scene", id: "arrival" },
      ],
      conflict: true,
    });

    // Zero direct writes happened during the agent run!
    const stillUnchanged = (await loadStory(storage))._unsafeUnwrap();
    expect(stillUnchanged).toEqual(beforeStory);

    // Apply the reviewed immutable plans through the serialized writer.
    for (const suggestion of review.suggestions) {
      if (!suggestion.approval) throw new Error("Expected reviewed approval");
      expect(
        (
          await applyBookkeepingApproval(
            storage,
            suggestion.approval,
            () => ok(undefined),
            2000,
          )
        ).isOk(),
      ).toBe(true);
    }
    const updated = (await loadStory(storage))._unsafeUnwrap();
    expect(updated.scenes.find((s) => s.id === "arrival")?.summary).toContain(
      "red fog bell",
    );
    expect(updated.facts.some((f) => f.id === "silt-harbor-fog-bell")).toBe(
      true,
    );
    expect(
      updated.openQuestions.some(
        (q) => q.id === "mara-compass-conflict" && q.conflict === true,
      ),
    ).toBe(true);
  });

  for (const kind of ["actor", "object", "entity"] as const) {
    test(`${kind} bookkeeping compares and applies summary while retaining notes`, async () => {
      const id = "summary-target";
      const ref = { kind, id };
      const before = (await loadStory(storage))._unsafeUnwrap();
      const notes = "Author notes that must stay";
      const summary = "Earlier summary";
      const record = { id, name: "Target", notes, summary };
      const target: Story = {
        ...before,
        actors:
          kind === "actor"
            ? [...before.actors, { ...record, kind: "person" }]
            : before.actors,
        objects:
          kind === "object" ? [...before.objects, record] : before.objects,
        entities:
          kind === "entity"
            ? [...before.entities, { ...record, kind: "place" }]
            : before.entities,
      };
      (await saveStory(storage, target, 100))._unsafeUnwrap();
      const documentId = `${kind}-summary-document`;
      (
        await addArticleDocument(
          storage,
          ref,
          {
            id: documentId,
            title: "Target",
            content: [
              {
                type: "p",
                id: "summary-p",
                children: [{ text: "A changed account." }],
              },
            ],
            updatedAt: 101,
          },
          101,
        )
      )._unsafeUnwrap();
      const editor = createDocumentEditor([
        {
          type: "p",
          id: "summary-p",
          children: [{ text: "A changed account." }],
        },
      ]);
      const snapshot = captureProseSnapshot({ documentId, editor });
      const scripted = createScriptedFetch([
        {
          kind: "tool_calls",
          calls: [
            {
              id: "summary",
              name: "propose_summary",
              args: {
                summary: "New concise summary",
                rationale: "Reflects the account",
              },
            },
          ],
        },
        { kind: "text", text: "Checked summary." },
      ]);
      const review = (
        await runBookkeeping({
          storage,
          profile: proxiedProfile,
          snapshot,
          fallbackTitle: "Target",
          fetch: scripted.fetch,
        })
      )._unsafeUnwrap();
      expect(review.subject).toMatchObject({
        kind: "article",
        currentSummary: summary,
        currentNotes: notes,
      });
      const prompt = JSON.stringify(scripted.requests[0]?.body);
      expect(prompt).toContain("Current bible summary: Earlier summary");
      expect(prompt).toContain(
        "Author notes (retain separately): Author notes that must stay",
      );
      expect(prompt).not.toContain(
        "concise notes for the current World Wiki article",
      );
      const suggestion = review.suggestions[0];
      if (!suggestion) throw new Error("Expected summary suggestion");
      expect(suggestion.title).toBe("Article summary");
      expect(suggestion.previousText).toBe(summary);
      expect(suggestion.command).toEqual({
        type: "setArticleMetadata",
        ref,
        summary: "New concise summary",
      });
      if (!suggestion.approval) throw new Error("Expected reviewed approval");
      expect(
        (
          await applyBookkeepingApproval(
            storage,
            suggestion.approval,
            () => ok(undefined),
            200,
          )
        ).isOk(),
      ).toBe(true);
      const changed = (await loadStory(storage))._unsafeUnwrap();
      const records =
        kind === "actor"
          ? changed.actors
          : kind === "object"
            ? changed.objects
            : changed.entities;
      expect(records.find((r) => r.id === id)).toMatchObject({
        summary: "New concise summary",
        notes,
      });
      const removed = {
        ...changed,
        actors: changed.actors.filter((r) => r.id !== id),
        objects: changed.objects.filter((r) => r.id !== id),
        entities: changed.entities.filter((r) => r.id !== id),
      };
      expect(planStoryCommands(removed, [suggestion.command], {}).isErr()).toBe(
        true,
      );
    });
  }

  test("proxied profile routes through Worker proxy and never sends direct or client API key", async () => {
    const editor = createDocumentEditor([
      {
        type: "p",
        id: "a1",
        children: [
          {
            text: "Mara Vance spent twelve winters tending the outer lens and learned to read fog currents by ear.",
          },
        ],
      },
    ]);
    const snapshot = captureProseSnapshot({ documentId: articleDocId, editor });

    const scripted = createScriptedFetch([
      {
        kind: "tool_calls",
        calls: [
          {
            id: "c1",
            name: "propose_summary",
            args: {
              summary:
                "Veteran lighthouse keeper who tended the outer lens for twelve winters and reads fog currents by ear.",
              rationale: "Reflects article biography.",
            },
          },
        ],
      },
      { kind: "text", text: "Staged updated notes for Mara Vance." },
    ]);

    const result = await runBookkeeping({
      storage,
      profile: proxiedProfile,
      snapshot,
      fallbackTitle: "Mara Vance",
      fetch: scripted.fetch,
    });

    expect(result.isOk()).toBe(true);
    const review = result._unsafeUnwrap();
    expect(review.subject.kind).toBe("article");
    expect(review.suggestions[0]?.command).toEqual({
      type: "setArticleMetadata",
      ref: { kind: "actor", id: "mara" },
      summary:
        "Veteran lighthouse keeper who tended the outer lens for twelve winters and reads fog currents by ear.",
    });

    // Proxied transport assertions:
    expect(scripted.requests.length).toBeGreaterThanOrEqual(1);
    for (const req of scripted.requests) {
      expect(req.url).toBe("/api/llm/chat/completions");
      expect(req.url).not.toContain("openrouter.ai");
      expect(req.headers[UPSTREAM_HEADER.toLowerCase()]).toBe(
        "https://openrouter.ai/api/v1",
      );
      expect(req.headers.authorization).toBeUndefined();
      expect(req.headers["x-title"]).toBe("Demiurge");
    }
  });

  test("enforces turn and tool-call bounds on runaway models", async () => {
    const editor = createDocumentEditor([
      {
        type: "p",
        id: "p1",
        children: [{ text: "Mara stepped onto the pier at dusk." }],
      },
    ]);
    const snapshot = captureProseSnapshot({ documentId: sceneDocId, editor });

    const scripted = createScriptedFetch([
      { kind: "tool_calls", calls: [{ id: "c1", name: "wiki", args: {} }] },
      { kind: "tool_calls", calls: [{ id: "c2", name: "list", args: {} }] },
      { kind: "tool_calls", calls: [{ id: "c3", name: "wiki", args: {} }] },
      { kind: "text", text: "Should never reach turn 4." },
    ]);

    const result = await runBookkeeping({
      storage,
      profile: directProfile,
      snapshot,
      fallbackTitle: "Arrival",
      fetch: scripted.fetch,
      bounds: { maxTurns: 2, maxToolCalls: 2 },
    });

    expect(result.isOk()).toBe(true);
    const review = result._unsafeUnwrap();
    expect(review.reachedLimit).toBe(true);
    expect(review.turns).toBeLessThanOrEqual(2);
    expect(review.toolCalls).toBeLessThanOrEqual(2);
    expect(scripted.requests.length).toBeLessThanOrEqual(2);
  });

  test("default bounds allow more than 8 query calls before staging a discrepancy and describe withheld facts", async () => {
    const storage = createMemoryStorage();
    const story = structuredClone(newStory(""));
    story.actors = [{ id: "mara", name: "Mara", kind: "person", notes: "" }];
    story.facts = [
      {
        id: "seal",
        text: "Mara forged the charter seal.",
        about: [{ kind: "actor", id: "mara" }],
      },
    ];
    story.timeline.events = [{ id: "e1", label: "Inspection", summary: "" }];
    (await saveStory(storage, story, 1))._unsafeUnwrap();
    (
      await addSceneWithDocument(
        storage,
        {
          id: "s-bounds",
          title: "Inspection",
          updatedAt: 2,
          content: [
            {
              type: "p",
              id: "p1",
              children: [{ text: "Mara revealed the forged seal." }],
            },
          ],
        },
        2,
      )
    )._unsafeUnwrap();
    const withScene = (await loadStory(storage))._unsafeUnwrap();
    withScene.scenes = withScene.scenes.map((s) =>
      s.id === "s-bounds"
        ? {
            ...s,
            actors: ["mara"],
            depicts: ["e1"],
            withholds: [{ kind: "fact", id: "seal" }],
          }
        : s,
    );
    (await saveStory(storage, withScene, 3))._unsafeUnwrap();

    const snapshot = captureProseSnapshot({
      documentId: "s-bounds",
      editor: createDocumentEditor([
        {
          type: "p",
          id: "p1",
          children: [{ text: "Mara revealed the forged seal." }],
        },
      ]),
    });

    const nineQueries = Array.from({ length: 9 }, (_, i) => ({
      id: `q${i}`,
      name: "show",
      args: { ref: "actor:mara" },
    }));
    const scripted = createScriptedFetch([
      { kind: "tool_calls", calls: nineQueries },
      {
        kind: "tool_calls",
        calls: [
          {
            id: "d1",
            name: "propose_discrepancy",
            args: {
              description: "The scene reveals the withheld charter seal.",
              subjects: ["actor:mara"],
              rationale: "fact:seal is withheld in this scene.",
            },
          },
        ],
      },
      { kind: "text", text: "Checked scene against withheld facts." },
    ]);

    const result = await runBookkeeping({
      storage,
      profile: directProfile,
      snapshot,
      fallbackTitle: "Inspection",
      fetch: scripted.fetch,
    });
    expect(result.isOk()).toBe(true);
    const review = result._unsafeUnwrap();
    expect(review.reachedLimit).toBe(false);
    expect(review.toolCalls).toBe(10);
    expect(review.suggestions).toHaveLength(1);
    expect(review.suggestions[0]?.kind).toBe("discrepancy");
    const messages = (
      scripted.requests[0]?.body as {
        messages?: { role?: string; content?: string }[];
      }
    )?.messages;
    const firstUser = messages?.find((m) => m.role === "user")?.content ?? "";
    expect(firstUser).toContain('fact:seal ("Mara forged the charter seal.")');
  });

  test("detects stale prose edits and alternative switches via fingerprint", () => {
    const editor = createDocumentEditor([
      {
        type: "p",
        id: "p1",
        children: [{ text: "Draft A: Mara stepped off the ferry." }],
      },
    ]);
    const initial = captureProseSnapshot(
      { documentId: sceneDocId, editor },
      { activeKey: "alt-1" },
    );
    expect(
      isSnapshotStale(initial, { documentId: sceneDocId, editor }, "alt-1"),
    ).toBe(false);

    // Switching active alternative key immediately marks snapshot stale.
    expect(
      isSnapshotStale(initial, { documentId: sceneDocId, editor }, "alt-2"),
    ).toBe(true);

    // Editing prose in the editor marks snapshot stale.
    editor.tf.insertText(" She gripped her lantern.", {
      at: { path: [0, 0], offset: 37 },
    });
    expect(
      isSnapshotStale(initial, { documentId: sceneDocId, editor }, "alt-1"),
    ).toBe(true);
  });
});

test("Bookkeeping queries and typed plans keep the initial active snapshot during inference", async () => {
  const { storage, sceneDocId } = await seedWorld();
  const initial = (await loadStory(storage))._unsafeUnwrap().scenes[0]?.summary;
  const snapshot = captureProseSnapshot({
    documentId: sceneDocId,
    editor: createDocumentEditor([
      {
        type: "p",
        id: "live-p",
        children: [{ text: "Unsaved active prose about Mara Vance." }],
      },
    ]),
  });
  const scripted = createScriptedFetch([
    {
      kind: "tool_calls",
      calls: [
        { id: "q", name: "show", args: { ref: "scene:arrival" } },
        { id: "m", name: "mentions", args: { ref: "actor:mara" } },
        { id: "s-query", name: "scenes", args: { ref: "actor:mara" } },
      ],
    },
    {
      kind: "tool_calls",
      calls: [
        {
          id: "s",
          name: "propose_summary",
          args: { summary: "Suggested", rationale: "Evidence" },
        },
      ],
    },
    { kind: "text", text: "Done" },
  ]);
  let calls = 0;
  const result = await runBookkeeping({
    storage,
    snapshot,
    profile: proxiedProfile,
    fallbackTitle: "Scene",
    fetch: async (...args) => {
      const response = await scripted.fetch(...args);
      if (++calls === 1)
        (
          await executeStoryCommand(storage, {
            type: "updateScene",
            id: "arrival",
            summary: "Saved during inference",
          })
        )._unsafeUnwrap();
      return response;
    },
  });
  const review = result._unsafeUnwrap();
  expect(review.subject).toMatchObject({ currentSummary: initial });
  expect(review.suggestions[0]?.previousText).toBe(initial);
  expect(JSON.stringify(scripted.requests[1]?.body)).not.toContain(
    "Saved during inference",
  );
  const messages = scripted.requests[1]?.body.messages;
  if (!Array.isArray(messages)) throw new Error("Missing messages");
  const toolReplies = messages.filter(
    (message) =>
      message !== null &&
      typeof message === "object" &&
      !Array.isArray(message) &&
      message.role === "tool",
  );
  expect(toolReplies).toHaveLength(3);
  const show = toolReplies.find(
    (message) =>
      message !== null &&
      typeof message === "object" &&
      !Array.isArray(message) &&
      message.tool_call_id === "q",
  );
  expect(JSON.stringify(show)).toContain("(6 words)");
  expect(JSON.stringify(show)).not.toContain("not valid content");
  expect(JSON.stringify(toolReplies)).not.toContain("invalid content");
  const mentions = toolReplies.find(
    (message) =>
      message !== null &&
      typeof message === "object" &&
      !Array.isArray(message) &&
      message.tool_call_id === "m",
  );
  // mentions searches bible text, not manuscript prose. Keep that tool's contract.
  expect(JSON.stringify(mentions)).toContain("No free text mentions it.");
  const approval = review.suggestions[0]?.approval;
  if (!approval) throw new Error("Missing typed plan");
  expect(Object.isFrozen(approval.command)).toBe(true);
  expect(
    (
      await applyBookkeepingApproval(storage, approval, () => ok(undefined))
    ).isErr(),
  ).toBe(true);
});

for (const restore of [false, true])
  test(`Bookkeeping withholds further sends after source removal${restore ? " and restoration" : ""}`, async () => {
    const { storage, sceneDocId } = await seedWorld();
    const snapshot = captureProseSnapshot({
      documentId: sceneDocId,
      editor: createDocumentEditor([
        { type: "p", children: [{ text: "Private source prose" }] },
      ]),
    });
    const scripted = createScriptedFetch([
      {
        kind: "tool_calls",
        calls: [{ id: "q", name: "show", args: { ref: "scene:arrival" } }],
      },
      { kind: "text", text: "Must not send" },
    ]);
    const result = await runBookkeeping({
      storage,
      snapshot,
      profile: proxiedProfile,
      fallbackTitle: "Scene",
      fetch: async (...args) => {
        const response = await scripted.fetch(...args);
        (
          await updateStory(
            storage,
            (story) =>
              okAsync({ ...story, trash: [{ kind: "scene", id: "arrival" }] }),
            2,
          )
        )._unsafeUnwrap();
        if (restore)
          (
            await updateStory(
              storage,
              (story) => okAsync({ ...story, trash: [] }),
              2,
            )
          )._unsafeUnwrap();
        return response;
      },
    });
    expect(result.isErr()).toBe(true);
    expect(scripted.requests).toHaveLength(1);
  });

for (const adapter of ["memory", "indexeddb"] as const)
  for (const subject of ["scene", "actor", "object", "entity"] as const)
    for (const removal of [
      "before",
      "between turns",
      "final response",
    ] as const)
      test(`${adapter}: ${subject} review with unrelated Trash ${removal}`, async () => {
        const storage =
          adapter === "memory"
            ? createMemoryStorage()
            : (
                await openIndexedDbStorage({
                  name: crypto.randomUUID(),
                  factory: new IDBFactory(),
                })
              )._unsafeUnwrap();
        await seedWorld(storage);
        const edit = async (
          command: Parameters<typeof executeStoryCommand>[1],
        ) => (await executeStoryCommand(storage, command))._unsafeUnwrap();
        try {
          await edit({
            type: "addActor",
            id: "hidden-identity",
            name: "Hidden name",
            kind: "person",
            notes: "Hidden notes",
          });
          (
            await addArticleDocument(
              storage,
              { kind: "actor", id: "hidden-identity" },
              {
                id: "hidden-document",
                title: "Hidden title",
                updatedAt: 2,
                content: [
                  {
                    type: "p",
                    id: "hidden-p",
                    children: [{ text: "Hidden manuscript" }],
                  },
                ],
              },
            )
          )._unsafeUnwrap();
          // Trash suspends these canonical links; a summary must not erase them.
          (
            await updateStory(storage, (story) =>
              okAsync({
                ...story,
                scenes: story.scenes.map((scene) => ({
                  ...scene,
                  actors: ["hidden-identity"],
                })),
              }),
            )
          )._unsafeUnwrap();
          await edit({
            type: "addOpenQuestion",
            id: "basis",
            question: "Visible question",
            conflict: false,
            about: [{ kind: "actor", id: "hidden-identity" }],
          });
          await edit({
            type: "addCandidate",
            questionId: "basis",
            id: "answer",
            answer: "Visible answer",
            touches: [{ kind: "actor", id: "hidden-identity" }],
          });
          let documentId = "arrival";
          if (subject !== "scene") {
            const ref = {
              kind: subject,
              id: subject === "actor" ? "mara" : "target",
            };
            if (subject === "object")
              await edit({
                type: "addObject",
                id: "target",
                name: "Target",
                notes: "Keep notes",
              });
            if (subject === "entity")
              await edit({
                type: "addEntity",
                id: "target",
                name: "Target",
                kind: "place",
                notes: "Keep notes",
              });
            documentId = subject === "actor" ? "doc-mara" : `doc-${subject}`;
            if (subject !== "actor")
              (
                await addArticleDocument(storage, ref, {
                  id: documentId,
                  title: "Target",
                  updatedAt: 2,
                  content: [
                    {
                      type: "p",
                      id: "target-p",
                      children: [{ text: "Stored target prose" }],
                    },
                  ],
                })
              )._unsafeUnwrap();
          }
          const remove = () =>
            edit({ type: "removeActor", id: "hidden-identity" });
          if (removal === "before") await remove();
          const scripted = createScriptedFetch([
            {
              kind: "tool_calls",
              calls: [
                { id: "wiki", name: "wiki", args: {} },
                {
                  id: "source",
                  name: "show",
                  args: {
                    ref:
                      subject === "scene"
                        ? "scene:arrival"
                        : `${subject}:${subject === "actor" ? "mara" : "target"}`,
                  },
                },
                {
                  id: "question",
                  name: "show",
                  args: { ref: "openQuestion:basis" },
                },
                {
                  id: "summary",
                  name: "propose_summary",
                  args: {
                    summary: "Suggested summary",
                    rationale: "Live prose",
                  },
                },
              ],
            },
            { kind: "text", text: "Done" },
          ]);
          let sends = 0;
          const result = await runBookkeeping({
            storage,
            profile: proxiedProfile,
            fallbackTitle: "Target",
            snapshot: captureProseSnapshot({
              documentId,
              editor: createDocumentEditor([
                {
                  type: "p",
                  id: "live-p",
                  children: [{ text: "Unsaved target prose" }],
                },
              ]),
            }),
            fetch: async (...args) => {
              const response = await scripted.fetch(...args);
              sends++;
              if (
                (removal === "between turns" && sends === 1) ||
                (removal === "final response" && sends === 2)
              )
                await remove();
              return response;
            },
          });
          if (removal === "before") {
            const review = result._unsafeUnwrap();
            expect(sends).toBe(2);
            const requests = JSON.stringify(scripted.requests);
            for (const hidden of [
              "hidden-identity",
              "hidden-document",
              "Hidden name",
              "Hidden notes",
              "Hidden manuscript",
            ])
              expect(requests).not.toContain(hidden);
            const approval = review.suggestions[0]?.approval;
            if (!approval) throw new Error("Missing approval");
            await edit({ type: "removeEntity", id: "harbor" });
            expect(
              (
                await applyBookkeepingApproval(storage, approval, () =>
                  ok(undefined),
                )
              ).isOk(),
            ).toBe(true);
            expect(
              (await loadStory(storage))._unsafeUnwrap().scenes[0]?.actors,
            ).toEqual(["hidden-identity"]);
          } else {
            expect(result.isErr()).toBe(true);
            if (result.isErr()) {
              expect(result.error.kind).toBe("storage");
              expect(result.error.message).toContain("re-review");
              expect(result.error.message).not.toContain("[object Object]");
            }
            expect(sends).toBe(removal === "between turns" ? 1 : 2);
          }
        } finally {
          storage.close();
        }
      });
