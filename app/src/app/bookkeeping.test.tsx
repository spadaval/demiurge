import { afterEach, describe, expect, test } from "bun:test";
import { okAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { BackendProfile, Fetch, JsonObject } from "~/llm/types";
import { createMemoryStorage } from "~/storage/memory";
import {
  addArticleDocument,
  addSceneWithDocument,
  saveStory,
} from "~/story/store";
import { newStory, type Story } from "~/story/story";
import { runStoryCommand } from "~/story/tools";
import { createStorageConnection } from "~/workspace/connection";
import type { DocumentSession } from "~/workspace/document-session";
import type { KeyValueStore } from "~/workspace/tabs";
import { createWorkspace } from "~/workspace/workspace";
import { Bookkeeping, type BookkeepingProps } from "./bookkeeping";
import type { Environment } from "./environment";
import { AppProviders, type AppServices } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppServices } from "./services";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const encoder = new TextEncoder();

type ScriptedTurn =
  | {
      readonly kind: "tool_calls";
      readonly calls: readonly {
        readonly id: string;
        readonly name: string;
        readonly args: JsonObject;
      }[];
    }
  | { readonly kind: "text"; readonly text: string };

function sse(delta: JsonObject, finishReason: string | null = null): string {
  return `data: ${JSON.stringify({
    id: "chatcmpl-ui-test",
    object: "chat.completion.chunk",
    model: "scripted-ui",
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  })}\n\n`;
}

function scriptedFetch(turns: readonly ScriptedTurn[]): {
  fetch: Fetch;
  calls: number[];
} {
  const queue = [...turns];
  const calls: number[] = [];
  const fetch: Fetch = async () => {
    calls.push(Date.now());
    const turn = queue.shift();
    if (!turn) {
      return Response.json(
        { error: { message: "No scripted turn remaining" } },
        { status: 500 },
      );
    }
    const chunks: string[] = [];
    if (turn.kind === "tool_calls") {
      turn.calls.forEach((call, index) => {
        chunks.push(
          sse({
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
      chunks.push(sse({}, "tool_calls"));
    } else {
      chunks.push(sse({ content: turn.text }));
      chunks.push(sse({}, "stop"));
    }
    chunks.push("data: [DONE]\n\n");
    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
          controller.close();
        },
      }),
      { headers: { "Content-Type": "text/event-stream" } },
    );
  };
  return { fetch, calls };
}

function kvStore(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
  };
}

const WRITER: Environment = {
  role: "writer",
  persistence: "granted",
  storage: "indexeddb",
  worldName: "Harbor",
};

const AGENT_PROFILE: BackendProfile = {
  name: "bookkeeper",
  label: "Bookkeeper",
  kind: "generic",
  baseUrl: "https://agent.example.test/v1",
  apiKey: "test-key",
  model: "bookkeeper-1",
  sampler: {},
};

let root: Root | undefined;
let container: HTMLElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

async function setupWorld(): Promise<{
  services: AppServices;
  sceneSession: DocumentSession;
  articleSession: DocumentSession;
}> {
  const storage = createMemoryStorage();
  const story: Story = {
    ...newStory("A coastal mystery."),
    actors: [
      {
        id: "mara",
        name: "Mara Vance",
        kind: "person",
        notes: "Keeps the beacon lit.",
      },
    ],
    entities: [
      {
        id: "harbor",
        name: "Silt Harbor",
        kind: "place",
        notes: "Fogbound anchorage.",
      },
    ],
  };
  (await saveStory(storage, story, 1000))._unsafeUnwrap();
  (
    await addSceneWithDocument(
      storage,
      {
        id: "dock",
        title: "At the Dock",
        content: [
          {
            type: "p",
            id: "b1",
            children: [
              {
                text: "Mara Vance moored the skiff beside the rusted winch at Silt Harbor and pocketed the iron key.",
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
      { type: "updateScene", id: "dock", summary: "Mara waits." },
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
                text: "Mara Vance grew up on the outer reef and distrusts the harbor council.",
              },
            ],
          },
        ],
        updatedAt: 1002,
      },
      1002,
    )
  )._unsafeUnwrap();

  const keyValue = kvStore();
  const workspace = createWorkspace({
    worldId: "w1",
    connection: createStorageConnection(storage, () => okAsync(storage)),
    tabStore: keyValue,
    readOnly: false,
  });
  await workspace.refreshDocuments();
  const services = await createAppServices({
    workspace,
    keyValue,
    layerSource: createLayerSource(),
    environment: WRITER,
  });

  const sceneSession = (
    await workspace.commands.openDocument("dock")
  )._unsafeUnwrap();
  workspace.commands.keepTab("dock");
  const articleSession = (
    await workspace.commands.openDocument("doc-mara")
  )._unsafeUnwrap();

  return { services, sceneSession, articleSession };
}

async function mount(services: AppServices, props: BookkeepingProps) {
  container = document.createElement("div");
  document.body.append(container);
  const target = createRoot(container);
  root = target;
  await act(async () => {
    target.render(
      <AppProviders services={services}>
        <Bookkeeping {...props} />
      </AppProviders>,
    );
  });
  return {
    container,
    rerender: async (nextProps: BookkeepingProps) => {
      await act(async () => {
        target.render(
          <AppProviders services={services}>
            <Bookkeeping {...nextProps} />
          </AppProviders>,
        );
      });
    },
  };
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("Timed out waiting for condition");
    }
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 15));
    });
  }
}

describe("<Bookkeeping />", () => {
  test("does no inference by default, reviews on demand with tool turn, and applies only approved suggestions", async () => {
    const { services, sceneSession } = await setupWorld();
    const scripted = scriptedFetch([
      {
        kind: "tool_calls",
        calls: [
          { id: "q1", name: "show", args: { ref: "scene:dock" } },
          { id: "q2", name: "wiki", args: {} },
        ],
      },
      {
        kind: "tool_calls",
        calls: [
          {
            id: "p1",
            name: "propose_summary",
            args: {
              summary:
                "Mara moors her skiff by the rusted winch at Silt Harbor and pockets the iron key.",
              rationale: "Updates the summary with the moored skiff and key.",
            },
          },
          {
            id: "p2",
            name: "propose_fact",
            args: {
              id: "iron-key-in-pocket",
              text: "Mara carries an iron key from Silt Harbor.",
              subjects: ["actor:mara"],
              rationale: "Stated in the dock scene.",
            },
          },
          {
            id: "p3",
            name: "propose_discrepancy",
            args: {
              id: "winch-rust-conflict",
              description: "Does Silt Harbor still have a working winch?",
              subjects: ["entity:harbor", "scene:dock"],
              rationale: "Needs confirmation against harbor records.",
            },
          },
        ],
      },
      { kind: "text", text: "Staged 3 suggestions." },
    ]);

    const { container: el } = await mount(services, {
      session: sceneSession,
      profile: AGENT_PROFILE,
      fetch: scripted.fetch,
    });

    // No inference on mount!
    expect(scripted.calls).toHaveLength(0);

    // Click manual Review button.
    const reviewBtn = [...el.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Review",
    );
    expect(reviewBtn).toBeDefined();
    await act(async () => {
      reviewBtn?.click();
    });

    await waitFor(() => el.querySelectorAll(".bookkeeping-row").length === 3);

    // Nothing written to bible before writer clicks Apply!
    const bibleBefore = services.bible.state.get();
    expect(bibleBefore.kind).toBe("ready");
    if (bibleBefore.kind === "ready") {
      expect(bibleBefore.story.scenes[0]?.summary).toBe("Mara waits.");
      expect(bibleBefore.story.facts).toHaveLength(0);
      expect(bibleBefore.story.openQuestions).toHaveLength(0);
    }

    // Apply the summary and fact; dismiss the discrepancy.
    const rows = [...el.querySelectorAll(".bookkeeping-row")];
    const applySummary = [...(rows[0]?.querySelectorAll("button") ?? [])].find(
      (b) => b.textContent?.trim() === "Apply",
    );
    const applyFact = [...(rows[1]?.querySelectorAll("button") ?? [])].find(
      (b) => b.textContent?.trim() === "Apply",
    );
    const dismissConflict = [
      ...(rows[2]?.querySelectorAll("button") ?? []),
    ].find((b) => b.textContent?.trim() === "Dismiss");

    await act(async () => {
      applySummary?.click();
      applyFact?.click();
      dismissConflict?.click();
    });

    await waitFor(() => {
      const state = services.bible.state.get();
      return (
        state.kind === "ready" &&
        state.story.facts.some((f) => f.id === "iron-key-in-pocket") &&
        (state.story.scenes[0]?.summary.includes("iron key") ?? false)
      );
    });

    const bibleAfter = services.bible.state.get();
    expect(bibleAfter.kind).toBe("ready");
    if (bibleAfter.kind === "ready") {
      expect(bibleAfter.story.scenes[0]?.summary).toContain("iron key");
      expect(
        bibleAfter.story.facts.some((f) => f.id === "iron-key-in-pocket"),
      ).toBe(true);
      // Dismissed discrepancy was never written!
      expect(bibleAfter.story.openQuestions).toHaveLength(0);
    }
  });

  test("article Apply changes the reviewed summary and keeps author notes", async () => {
    const { services, articleSession } = await setupWorld();
    const state = services.bible.state.get();
    if (state.kind !== "ready") throw new Error("Bible did not load");
    const actor = state.story.actors[0];
    if (!actor) throw new Error("Missing actor");
    await act(async () => {
      (
        await services.bible.execute(
          {
            type: "setArticleMetadata",
            ref: { kind: "actor", id: actor.id },
            summary: "Earlier summary",
          },
          15,
        )
      )._unsafeUnwrap();
    });
    const scripted = scriptedFetch([
      {
        kind: "tool_calls",
        calls: [
          {
            id: "summary",
            name: "propose_summary",
            args: { summary: "New summary", rationale: "From prose" },
          },
        ],
      },
      { kind: "text", text: "Checked article." },
    ]);
    const { container: el } = await mount(services, {
      session: articleSession,
      profile: AGENT_PROFILE,
      fetch: scripted.fetch,
    });
    await act(async () => {
      [...el.querySelectorAll("button")]
        .find((b) => b.textContent?.trim() === "Review")
        ?.click();
    });
    await waitFor(() => el.querySelectorAll(".bookkeeping-row").length === 1);
    expect(el.textContent).toContain("Article summary");
    expect(el.textContent).toContain("Current: Earlier summary");
    await act(async () => {
      [...el.querySelectorAll<HTMLButtonElement>(".bookkeeping-row button")]
        .find((b) => b.textContent?.trim() === "Apply")
        ?.click();
    });
    await waitFor(() => {
      const current = services.bible.state.get();
      return (
        current.kind === "ready" &&
        current.story.actors[0]?.summary === "New summary"
      );
    });
    const after = services.bible.state.get();
    if (after.kind !== "ready") throw new Error("Bible did not load");
    expect(after.story.actors[0]?.notes).toBe(actor.notes);
  });

  test("protects against stale prose edits and alternative switches before applying", async () => {
    const { services, sceneSession } = await setupWorld();
    const scripted = scriptedFetch([
      {
        kind: "tool_calls",
        calls: [
          {
            id: "p1",
            name: "propose_summary",
            args: {
              summary: "Draft A summary.",
              rationale: "From Draft A.",
            },
          },
        ],
      },
      { kind: "text", text: "Done." },
    ]);

    const { container: el, rerender } = await mount(services, {
      session: sceneSession,
      profile: AGENT_PROFILE,
      activeKey: "alt-a",
      fetch: scripted.fetch,
    });

    const reviewBtn = [...el.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Review",
    );
    await act(async () => {
      reviewBtn?.click();
    });
    await waitFor(() => el.querySelectorAll(".bookkeeping-row").length === 1);

    // Switch active alternative key -> immediately marks review stale and disables Apply.
    await rerender({
      session: sceneSession,
      profile: AGENT_PROFILE,
      activeKey: "alt-b",
      fetch: scripted.fetch,
    });

    expect(el.textContent).toContain("Prose changed since this review");
    const applyBtn = [
      ...(el.querySelector(".bookkeeping-row")?.querySelectorAll("button") ??
        []),
    ].find((b) => b.textContent?.trim() === "Apply") as
      | HTMLButtonElement
      | undefined;
    expect(applyBtn?.disabled).toBe(true);

    // Switching back restores matching fingerprint, then editing prose marks stale again.
    await rerender({
      session: sceneSession,
      profile: AGENT_PROFILE,
      activeKey: "alt-a",
      fetch: scripted.fetch,
    });
    expect(applyBtn?.disabled).toBe(false);

    await act(async () => {
      sceneSession.editor.tf.insertText(" Rain began to fall.", {
        at: { path: [0, 0], offset: 93 },
      });
    });

    await waitFor(
      () =>
        el.textContent?.includes("Prose changed since this review") ?? false,
    );
    const applyAfterEdit = [
      ...(el.querySelector(".bookkeeping-row")?.querySelectorAll("button") ??
        []),
    ].find((b) => b.textContent?.trim() === "Apply") as
      | HTMLButtonElement
      | undefined;
    expect(applyAfterEdit?.disabled).toBe(true);
  });

  test("opt-in automatic review runs on idle after writing and respects usage limits", async () => {
    const { services, articleSession } = await setupWorld();
    const scripted = scriptedFetch([
      {
        kind: "tool_calls",
        calls: [
          {
            id: "p1",
            name: "propose_summary",
            args: {
              summary:
                "Raised on the outer reef; distrusts the harbor council.",
              rationale: "From updated article prose.",
            },
          },
        ],
      },
      { kind: "text", text: "Auto-reviewed article." },
    ]);

    const { container: el } = await mount(services, {
      session: articleSession,
      profile: AGENT_PROFILE,
      fetch: scripted.fetch,
      idleDelayMs: 40,
      minAutoIntervalMs: 10,
      maxAutoRuns: 1,
      minAutoWords: 3,
    });

    const toggle = el.querySelector(
      'input[type="checkbox"]',
    ) as HTMLInputElement | null;
    expect(toggle?.checked).toBe(false);

    // Editing while Auto on idle is OFF does NOT trigger inference.
    await act(async () => {
      articleSession.editor.tf.insertText(" She keeps old charts.", {
        at: { path: [0, 0], offset: 70 },
      });
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 90));
    });
    expect(scripted.calls).toHaveLength(0);

    // Opt in to Auto on idle: toggling alone does not fire immediately.
    await act(async () => {
      toggle?.click();
    });
    expect(toggle?.checked).toBe(true);
    expect(scripted.calls).toHaveLength(0);

    // Write again and wait for idle -> fires 1 bounded automatic review.
    await act(async () => {
      articleSession.editor.tf.insertText(" Her lantern never goes out.", {
        at: { path: [0, 0], offset: 92 },
      });
    });

    await waitFor(() => el.querySelectorAll(".bookkeeping-row").length === 1);
    const callsAfterFirstAuto = scripted.calls.length;
    expect(callsAfterFirstAuto).toBe(2);
    expect(el.textContent).toContain("Auto on idle (1/1)");
    expect(el.textContent).toContain("setArticleMetadata");

    // Further writing respects maxAutoRuns=1 and makes zero additional auto calls.
    await act(async () => {
      articleSession.editor.tf.insertText(" Even in winter.", {
        at: { path: [0, 0], offset: 119 },
      });
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 90));
    });
    expect(scripted.calls).toHaveLength(callsAfterFirstAuto);
  });
});
