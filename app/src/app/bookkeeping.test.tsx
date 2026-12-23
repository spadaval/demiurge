import { afterEach, describe, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { BackendProfile, Fetch, JsonObject } from "~/llm/types";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { failure } from "~/storage/internal";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import {
  addArticleDocument,
  addSceneWithDocument,
  saveStory,
} from "~/story/store";
import { newStory, type Story } from "~/story/story";
import { runStoryCommand } from "~/story/tools";
import {
  createStorageConnection,
  type StorageConnection,
} from "~/workspace/connection";
import type { DocumentSession } from "~/workspace/document-session";
import type { Store, WritableStore } from "~/workspace/store";
import type { KeyValueStore } from "~/workspace/tabs";
import { createWorkspace } from "~/workspace/workspace";
import { Bookkeeping, type BookkeepingProps } from "./bookkeeping";
import {
  applyBookkeeping,
  bookkeepingSlot,
  collectBookkeeping,
} from "./bookkeeping-work";
import type { Environment } from "./environment";
import { AppProviders, type AppServices } from "./hooks";
import { createLayerSource } from "./layers";
import {
  getPassagesController,
  offerRewriteAlternative,
} from "./passages-controller";
import { branchesAnnotationId, PASSAGE_BRANCHES_KIND } from "./passages-model";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
import {
  inFlightWork,
  preventDeparture,
  protectBrowserUnload,
} from "./work-guards";
import { updateWriting, writingSlot } from "./writing-work";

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

async function setupWorld(
  connect?: (storage: StorageAdapter) => StorageConnection,
  indexeddb = false,
  options: { readOnly?: boolean; worldId?: string } = {},
): Promise<{
  services: AppServices;
  sceneSession: DocumentSession;
  articleSession: DocumentSession;
}> {
  const storage = indexeddb
    ? (
        await openIndexedDbStorage({
          factory: new IDBFactory(),
          name: crypto.randomUUID(),
        })
      )._unsafeUnwrap()
    : createMemoryStorage();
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
  keyValue.setItem(
    `worldcrafter:${options.worldId ?? "w1"}:backend-profile`,
    JSON.stringify(AGENT_PROFILE),
  );
  const workspace = createWorkspace({
    worldId: options.worldId ?? "w1",
    connection:
      connect?.(storage) ??
      createStorageConnection(storage, () => okAsync(storage)),
    tabStore: keyValue,
    readOnly: options.readOnly ?? false,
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
  await Promise.all([
    getPassagesController(sceneSession).ready(),
    getPassagesController(articleSession).ready(),
  ]);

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
    rerender: async (nextProps: BookkeepingProps | null) => {
      await act(async () => {
        target.render(
          <AppProviders services={services}>
            {nextProps && <Bookkeeping {...nextProps} />}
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
            args: { summary: "New  summary", rationale: "From prose" },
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
    expect(
      el.querySelector('.comparison-text[aria-label="Current at review"]')
        ?.textContent,
    ).toBe("Earlier summary");
    expect(
      el.querySelector('.comparison-text[aria-label="Suggested summary"]')
        ?.textContent,
    ).toBe("New  summary");
    const whitespace = el.querySelector<HTMLInputElement>(
      ".text-comparison input",
    );
    await act(() => whitespace?.click());
    expect(
      el.querySelector('.comparison-text[aria-label="Suggested summary"]')
        ?.textContent,
    ).toBe("New··summary");
    await act(() => whitespace?.click());
    await act(async () => {
      [...el.querySelectorAll<HTMLButtonElement>(".bookkeeping-row button")]
        .find((b) => b.textContent?.trim() === "Apply")
        ?.click();
    });
    await waitFor(() => {
      const current = services.bible.state.get();
      return (
        current.kind === "ready" &&
        current.story.actors[0]?.summary === "New  summary"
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

for (const change of [
  "summary draft",
  "prose edit",
  "equal-text alternative",
  "closed review",
  "page restore",
  "page restore and draft",
] as const) {
  test(`Apply refuses a ${change} introduced while storage reopens`, async () => {
    const entered = Promise.withResolvers<void>(),
      resume = Promise.withResolvers<void>();
    let injected = false;
    const { services, articleSession } = await setupWorld((storage) =>
      createStorageConnection(
        {
          ...storage,
          close: () => {},
          batch: (writes) => {
            if (
              !injected &&
              writes.some(
                (w) =>
                  w.kind === "saveAgentRecord" &&
                  w.record.kind === "bookkeeping-application",
              )
            ) {
              injected = true;
              return errAsync(
                failure({ operation: "save" }, "disconnected before commit"),
              );
            }
            return storage.batch(writes);
          },
        },
        () => {
          entered.resolve();
          return ResultAsync.fromSafePromise(resume.promise).map(() => storage);
        },
      ),
    );
    const scripted = scriptedFetch([
      ...summaryReview("Suggested"),
      ...(change === "page restore" || change === "page restore and draft"
        ? summaryReview("Fresh suggestion")
        : []),
    ]);
    const props = {
      session: articleSession,
      profile: AGENT_PROFILE,
      fetch: scripted.fetch,
      activeKey: "a",
    };
    const { container: el, rerender } = await mount(services, props);
    await act(async () => {
      [...el.querySelectorAll("button")]
        .find((b) => b.textContent?.trim() === "Review")
        ?.click();
    });
    await waitFor(() => el.querySelectorAll(".bookkeeping-row").length === 1);
    await act(async () => {
      [...el.querySelectorAll("button")]
        .find((b) => b.textContent?.trim() === "Apply")
        ?.click();
      await entered.promise;
    });
    expect(services.reviewWork.operations.pending()).toBe(true);
    if (change === "summary draft")
      await act(async () =>
        services.articles
          .summary({ kind: "actor", id: "mara" })
          .type("Unfinished newer summary"),
      );
    if (change === "prose edit")
      await act(async () => {
        articleSession.editor.tf.insertText("New ", {
          at: { path: [0, 0], offset: 0 },
        });
      });
    if (change === "equal-text alternative")
      await rerender({ ...props, activeKey: "b" });
    if (change === "page restore" || change === "page restore and draft") {
      await act(async () => {
        pageTransition("pagehide");
        pageTransition("pageshow");
        if (change === "page restore and draft")
          services.articles
            .summary({ kind: "actor", id: "mara" })
            .type("Newer live summary");
      });
    }
    if (change === "closed review")
      await act(async () => {
        root?.unmount();
        root = undefined;
      });
    await act(async () => {
      resume.resolve();
    });
    await waitFor(() => !services.reviewWork.operations.pending());
    const current = services.bible.state.get();
    if (current.kind !== "ready") throw new Error("Expected ready Bible");
    expect(current.story.actors[0]?.summary).not.toBe("Suggested");
    expect(current.story.actors[0]?.notes).toBe("Keeps the beacon lit.");
    if (change === "summary draft") {
      expect(el.textContent).toContain("unfinished article summary");
      expect(
        services.articles.summary({ kind: "actor", id: "mara" }).state.get()
          .text,
      ).toBe("Unfinished newer summary");
    }
    if (change === "prose edit")
      expect(el.textContent).toContain("Prose changed");
    if (change === "page restore" || change === "page restore and draft") {
      expect(el.querySelector(".bookkeeping-notice")?.textContent).toContain(
        "page returned from the browser cache",
      );
      expect(
        el.querySelector(".bookkeeping-notice")?.textContent,
      ).not.toContain("Prose changed");
      expect(el.textContent).toContain("Re-review before applying");
      expect(el.querySelector(".bookkeeping")?.getAttribute("data-stale")).toBe(
        "true",
      );
      if (change === "page restore and draft")
        expect(
          services.articles.summary({ kind: "actor", id: "mara" }).state.get()
            .text,
        ).toBe("Newer live summary");
      await act(async () => {
        [...el.querySelectorAll("button")]
          .find((b) => b.textContent?.trim() === "Re-review")
          ?.click();
      });
      await waitFor(
        () =>
          el.textContent?.includes("Fresh suggestion") === true &&
          !services.reviewWork.operations.pending(),
      );
      expect(scripted.calls).toHaveLength(4);
      expect(
        el.querySelector(".bookkeeping")?.getAttribute("data-stale"),
      ).toBeNull();
      await act(async () => {
        [...el.querySelectorAll("button")]
          .find((b) => b.textContent?.trim() === "Apply")
          ?.click();
      });
      await waitFor(() => !services.reviewWork.operations.pending());
      if (change === "page restore")
        expect(el.querySelector('[data-state="applied"]')).not.toBeNull();
      else {
        expect(el.textContent).toContain("unfinished article summary");
        expect(
          services.articles.summary({ kind: "actor", id: "mara" }).state.get()
            .text,
        ).toBe("Newer live summary");
      }
    } else expect(scripted.calls).toHaveLength(2);
  });
}

test("A newer saved article summary refuses only its suggestion; another fact still applies", async () => {
  const { services, articleSession } = await setupWorld();
  const scripted = scriptedFetch([
    {
      kind: "tool_calls",
      calls: [
        {
          id: "summary",
          name: "propose_summary",
          args: { summary: "Suggested", rationale: "From prose" },
        },
        {
          id: "fact",
          name: "propose_fact",
          args: {
            id: "rain",
            text: "Rain falls",
            subjects: ["actor:mara"],
            rationale: "From prose",
          },
        },
      ],
    },
    { kind: "text", text: "Done" },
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
  await waitFor(() => el.querySelectorAll(".bookkeeping-row").length === 2);
  await act(async () => {
    await services.bible.edit({
      type: "setArticleMetadata",
      ref: { kind: "actor", id: "mara" },
      summary: "Writer's newer summary",
    });
  });
  const rows = [...el.querySelectorAll(".bookkeeping-row")];
  const apply = (index: number) =>
    [...(rows[index]?.querySelectorAll("button") ?? [])].find(
      (b) => b.textContent?.trim() === "Apply",
    );
  await act(async () => {
    apply(0)?.click();
  });
  await waitFor(() => !!rows[0]?.textContent?.includes("changed since review"));
  await act(async () => {
    apply(1)?.click();
    apply(1)?.click();
  });
  await waitFor(() => !!rows[1]?.textContent?.includes("Applied"));
  const state = services.bible.state.get();
  if (state.kind !== "ready") throw new Error("Expected ready Bible");
  expect(state.story.actors[0]?.summary).toBe("Writer's newer summary");
  expect(state.story.facts.filter((f) => f.id.startsWith("rain"))).toHaveLength(
    1,
  );
});

for (const change of ["summary draft", "prose edit"] as const)
  test(`Apply checks a ${change} again after asynchronous write preparation`, async () => {
    const entered = Promise.withResolvers<void>(),
      resume = Promise.withResolvers<void>();
    let armed = false,
      reads = 0;
    const { services, articleSession } = await setupWorld((storage) =>
      createStorageConnection(
        {
          ...storage,
          storyRecords: {
            ...storage.storyRecords,
            list: () => {
              if (armed && ++reads === 2) {
                entered.resolve();
                return ResultAsync.fromSafePromise(resume.promise).andThen(() =>
                  storage.storyRecords.list(),
                );
              }
              return storage.storyRecords.list();
            },
          },
        },
        () => okAsync(storage),
      ),
    );
    const scripted = scriptedFetch([
      {
        kind: "tool_calls",
        calls: [
          {
            id: "s",
            name: "propose_summary",
            args: { summary: "Suggestion", rationale: "Source" },
          },
        ],
      },
      { kind: "text", text: "Done" },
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
    armed = true;
    await act(async () => {
      [...el.querySelectorAll("button")]
        .find((b) => b.textContent?.trim() === "Apply")
        ?.click();
      await entered.promise;
    });
    await act(async () => {
      if (change === "summary draft")
        services.articles
          .summary({ kind: "actor", id: "mara" })
          .type("Still typing");
      else
        articleSession.editor.tf.insertText("New ", {
          at: { path: [0, 0], offset: 0 },
        });
      resume.resolve();
    });
    await waitFor(() => !!el.querySelector('[data-state="error"]'));
    const story = services.bible.state.get();
    if (story.kind !== "ready") throw new Error("Expected ready Bible");
    expect(story.story.actors[0]?.summary).not.toBe("Suggestion");
    expect(el.textContent).toContain(
      change === "summary draft"
        ? "unfinished article summary"
        : "Prose changed",
    );
  });

for (const kind of ["summary", "fact", "discrepancy"] as const)
  test(`${kind}: visible retry after two failures reconciles its own commit and preserves later writing`, async () => {
    let failRecovery = true,
      interrupted = false,
      effects = 0;
    const { services, articleSession } = await setupWorld((storage) => {
      const reopened: StorageAdapter = {
        ...storage,
        close: () => {},
        agentRecords: {
          ...storage.agentRecords,
          load: (id) =>
            failRecovery && id.endsWith("/applied")
              ? errAsync(failure({ operation: "load" }, "second failure"))
              : storage.agentRecords.load(id),
        },
      };
      return createStorageConnection(
        {
          ...storage,
          close: () => {},
          batch: (writes) => {
            if (
              !interrupted &&
              writes.some(
                (w) =>
                  w.kind === "saveAgentRecord" &&
                  w.record.kind === "bookkeeping-application",
              )
            ) {
              interrupted = true;
              effects++;
              return storage
                .batch(writes)
                .andThen(() =>
                  errAsync(
                    failure({ operation: "save" }, "lost acknowledgement"),
                  ),
                );
            }
            return storage.batch(writes);
          },
        },
        () => okAsync(reopened),
      );
    });
    const call =
      kind === "summary"
        ? {
            id: "p",
            name: "propose_summary",
            args: { summary: "Suggested", rationale: "Evidence" },
          }
        : kind === "fact"
          ? {
              id: "p",
              name: "propose_fact",
              args: {
                id: "rain",
                text: "Rain falls",
                subjects: ["actor:mara"],
                rationale: "Evidence",
              },
            }
          : {
              id: "p",
              name: "propose_discrepancy",
              args: {
                id: "rain",
                description: "Rain?",
                subjects: ["actor:mara"],
                rationale: "Evidence",
              },
            };
    const scripted = scriptedFetch([
      { kind: "tool_calls", calls: [call] },
      { kind: "text", text: "Done" },
    ]);
    const { container: el } = await mount(services, {
      session: articleSession,
      profile: AGENT_PROFILE,
      fetch: scripted.fetch,
    });
    const button = (label: string) =>
      [...el.querySelectorAll("button")].find(
        (b) => b.textContent?.trim() === label,
      );
    await act(async () => {
      button("Review")?.click();
    });
    await waitFor(() => el.querySelectorAll(".bookkeeping-row").length === 1);
    await act(async () => {
      button("Apply")?.click();
    });
    await waitFor(() => !!el.querySelector('[data-state="error"]'));
    expect(el.textContent).toContain("Check the saved story, then retry");
    expect(services.reviewWork.operations.pending()).toBe(false);
    failRecovery = false;
    await act(async () => {
      await services.bible.edit({
        type: "setArticleMetadata",
        ref: { kind: "actor", id: "mara" },
        summary: "Later human summary",
      });
    });
    await act(async () => {
      button("Apply")?.click();
    });
    await waitFor(() => !!el.querySelector('[data-state="applied"]'));
    const state = services.bible.state.get();
    if (state.kind !== "ready") throw new Error("Expected ready Bible");
    expect(state.story.actors[0]?.summary).toBe("Later human summary");
    if (kind !== "summary")
      expect(
        (kind === "fact" ? state.story.facts : state.story.openQuestions).map(
          (r) => r.id,
        ),
      ).toEqual(["rain"]);
    expect(services.bible.error.get()).toBeNull();
    expect(effects).toBe(1);
    expect(scripted.calls).toHaveLength(2);
  });

test("A saved suggestion offers visible refresh recovery without another effect", async () => {
  let failRead = false,
    effects = 0;
  const { services, articleSession } = await setupWorld((storage) => {
    const connected: StorageAdapter = {
      ...storage,
      close: () => {},
      storyRecords: {
        ...storage.storyRecords,
        list: () =>
          failRead
            ? errAsync(failure({ operation: "list" }, "view unavailable"))
            : storage.storyRecords.list(),
      },
      batch: (writes) =>
        storage.batch(writes).map((saved) => {
          if (
            writes.some(
              (w) =>
                w.kind === "saveAgentRecord" &&
                w.record.kind === "bookkeeping-application",
            )
          ) {
            effects++;
            failRead = true;
          }
          return saved;
        }),
    };
    return createStorageConnection(connected, () => okAsync(connected));
  });
  const scripted = scriptedFetch([
    {
      kind: "tool_calls",
      calls: [
        {
          id: "s",
          name: "propose_summary",
          args: { summary: "Saved suggestion", rationale: "Source" },
        },
      ],
    },
    { kind: "text", text: "Done" },
  ]);
  const { container: el } = await mount(services, {
    session: articleSession,
    profile: AGENT_PROFILE,
    fetch: scripted.fetch,
  });
  const button = (label: string) =>
    [...el.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === label,
    );
  await act(async () => {
    button("Review")?.click();
  });
  await waitFor(() => el.querySelectorAll(".bookkeeping-row").length === 1);
  await act(async () => {
    button("Apply")?.click();
  });
  await waitFor(() => !!el.querySelector('[data-state="error"]'));
  expect(el.textContent).toContain(
    "The change was saved, but the story view could not be refreshed",
  );
  expect(services.bible.error.get()).not.toBeNull();
  failRead = false;
  await act(async () => {
    button("Apply")?.click();
  });
  await waitFor(() => !!el.querySelector('[data-state="applied"]'));
  expect(services.bible.error.get()).toBeNull();
  const state = services.bible.state.get();
  if (state.kind !== "ready") throw new Error("Expected ready Bible");
  expect(state.story.actors[0]?.summary).toBe("Saved suggestion");
  expect(effects).toBe(1);
});

function pageTransition(type: "pagehide" | "pageshow") {
  const event = new Event(type);
  Object.defineProperty(event, "persisted", { value: true });
  window.dispatchEvent(event);
}

const summaryReview = (summary: string): ScriptedTurn[] => [
  {
    kind: "tool_calls",
    calls: [
      {
        id: "summary",
        name: "propose_summary",
        args: { summary, rationale: "Source" },
      },
    ],
  },
  { kind: "text", text: "Done" },
];

test("A manual inference finishing after an equal-text alternative switch stays visibly stale", async () => {
  const { services, sceneSession } = await setupWorld();
  const entered = Promise.withResolvers<void>(),
    resume = Promise.withResolvers<void>();
  const scripted = scriptedFetch(summaryReview("Suggested"));
  let first = true;
  const props = {
    session: sceneSession,
    profile: AGENT_PROFILE,
    activeKey: "a",
    fetch: async (...args: Parameters<Fetch>) => {
      const response = await scripted.fetch(...args);
      if (first) {
        first = false;
        entered.resolve();
        await resume.promise;
      }
      return response;
    },
  };
  const { container: el, rerender } = await mount(services, props);
  await act(async () => {
    [...el.querySelectorAll("button")]
      .find((b) => b.textContent?.trim() === "Review")
      ?.click();
    await entered.promise;
  });
  await rerender({ ...props, activeKey: "b" });
  await act(async () => {
    resume.resolve();
  });
  await waitFor(() => el.querySelectorAll(".bookkeeping-row").length === 1);
  expect(el.querySelector(".bookkeeping")?.getAttribute("data-stale")).toBe(
    "true",
  );
  expect(
    [...el.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Apply",
    )?.disabled,
  ).toBe(true);
  expect(services.reviewWork.operations.pending()).toBe(false);
});

test("Restored pages accept a fresh run and permanently discard the old in-flight callback", async () => {
  const { services, sceneSession } = await setupWorld();
  const entered = Promise.withResolvers<void>(),
    resume = Promise.withResolvers<void>();
  const old = scriptedFetch(summaryReview("Obsolete suggestion"));
  const fresh = scriptedFetch(summaryReview("Fresh suggestion"));
  let first = true;
  const { container: el } = await mount(services, {
    session: sceneSession,
    profile: AGENT_PROFILE,
    fetch: async (...args) => {
      if (!first) return fresh.fetch(...args);
      first = false;
      const response = await old.fetch(...args);
      entered.resolve();
      await resume.promise;
      return response;
    },
  });
  const button = (label: string) =>
    [...el.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === label,
    );
  await act(async () => {
    button("Review")?.click();
    await entered.promise;
  });
  await act(async () => {
    pageTransition("pagehide");
    pageTransition("pageshow");
  });
  await act(async () => {
    button("Review")?.click();
  });
  await waitFor(() => el.textContent?.includes("Fresh suggestion") === true);
  await act(async () => {
    resume.resolve();
  });
  await waitFor(() => !services.reviewWork.operations.pending());
  expect(el.textContent).not.toContain("Obsolete suggestion");
  expect(el.textContent).toContain("Fresh suggestion");
  expect(fresh.calls).toHaveLength(2);
  await act(async () => {
    button("Apply")?.click();
  });
  await waitFor(() => !!el.querySelector('[data-state="applied"]'));
});

for (const failureKind of ["unexpected read", "unrelated Trash"] as const)
  test(`${failureKind} during final response releases the running UI and offers another review`, async () => {
    let failRead = false;
    const { services, sceneSession } = await setupWorld((storage) =>
      createStorageConnection(
        {
          ...storage,
          documents: {
            ...storage.documents,
            load: (id) => {
              if (failRead) throw new Error("Snapshot read failed");
              return storage.documents.load(id);
            },
          },
        },
        () => okAsync(storage),
      ),
    );
    const scripted = scriptedFetch([
      ...summaryReview("First"),
      ...summaryReview("Recovered"),
    ]);
    const { container: el } = await mount(services, {
      session: sceneSession,
      profile: AGENT_PROFILE,
      fetch: async (...args) => {
        const response = await scripted.fetch(...args);
        if (scripted.calls.length === 2) {
          if (failureKind === "unexpected read") failRead = true;
          else
            (
              await runStoryCommand(services.bible.storage, {
                type: "removeEntity",
                id: "harbor",
              })
            )._unsafeUnwrap();
        }
        return response;
      },
    });
    const button = () =>
      [...el.querySelectorAll("button")].find(
        (b) => b.textContent?.trim() === "Review",
      );
    await act(async () => {
      button()?.click();
    });
    await waitFor(
      () =>
        el.textContent?.includes(
          failureKind === "unexpected read"
            ? "Could not complete the review"
            : "removed or replaced",
        ) === true,
    );
    expect(services.reviewWork.operations.pending()).toBe(false);
    expect(button()?.disabled).toBe(false);
    failRead = false;
    await act(async () => {
      button()?.click();
    });
    await waitFor(() => el.textContent?.includes("Recovered") === true);
    expect(services.reviewWork.operations.pending()).toBe(false);
  });

function clickReview(el: HTMLElement, label: string) {
  const button = [...el.querySelectorAll("button")].find(
    (b) =>
      b.textContent?.trim() === label || b.getAttribute("aria-label") === label,
  );
  if (!button) throw Error(`Missing ${label}: ${el.textContent}`);
  button.click();
}
function departureBlocked(services: AppServices) {
  const event = new Event("beforeunload", { cancelable: true });
  const stop = protectBrowserUnload(services);
  window.dispatchEvent(event);
  stop();
  return event.defaultPrevented;
}

for (const indexeddb of [false, true]) {
  for (const article of [false, true]) {
    const name = `${indexeddb ? "IndexedDB" : "memory"} ${article ? "article" : "scene"}`;
    test(`${name}: a collected review survives the last tab and a replacement session, without resending`, async () => {
      const f = await setupWorld(undefined, indexeddb);
      const session = article ? f.articleSession : f.sceneSession;
      const scripted = scriptedFetch(summaryReview("Retained suggestion"));
      const props = { session, profile: AGENT_PROFILE, fetch: scripted.fetch };
      const view = await mount(f.services, props);
      await act(() => clickReview(view.container, "Review"));
      await waitFor(
        () =>
          view.container.textContent?.includes("Retained suggestion") === true,
      );
      const slot = bookkeepingSlot(f.services.documentWork, session.documentId);
      const review = slot.state.get().review;
      expect(departureBlocked(f.services)).toBe(true);
      expect(inFlightWork(f.services)).toBeNull();
      await view.rerender(null);
      await act(async () => {
        (
          await f.services.workspace.commands.closeTab(session.documentId)
        )._unsafeUnwrap();
      });
      expect(f.services.workspace.session(session.documentId)).toBeUndefined();
      expect(slot.pending()).toBe(true);
      const reopened = (
        await f.services.workspace.commands.openDocument(session.documentId)
      )._unsafeUnwrap();
      expect(reopened).not.toBe(session);
      await view.rerender({ ...props, session: reopened });
      expect(slot.state.get().review).toBe(review);
      expect(view.container.querySelector('[data-stale="true"]')).toBeNull();
      expect(scripted.calls).toHaveLength(2);
      await act(async () => {
        await getPassagesController(reopened).ready();
      });
      await act(() => clickReview(view.container, "Apply"));
      await waitFor(
        () => !!view.container.querySelector('[data-state="applied"]'),
      );
      expect(departureBlocked(f.services)).toBe(false);
      expect(slot.busy()).toBe(false);
      expect(scripted.calls).toHaveLength(2);
    });

    for (const stop of [false, true])
      test(`${name}: held collection remains recoverable and guarded offscreen (${stop ? "Stop" : "finish"})`, async () => {
        const f = await setupWorld(undefined, indexeddb);
        const session = article ? f.articleSession : f.sceneSession;
        const entered = Promise.withResolvers<void>();
        const resume = Promise.withResolvers<void>();
        const scripted = scriptedFetch(summaryReview("Held review"));
        let aborted = false;
        const props = {
          session,
          profile: AGENT_PROFILE,
          fetch: async (...args: Parameters<Fetch>) => {
            const response = await scripted.fetch(...args);
            if (scripted.calls.length === 1) {
              entered.resolve();
              args[1]?.signal?.addEventListener("abort", () => {
                aborted = true;
                resume.resolve();
              });
              await resume.promise;
            }
            return response;
          },
        };
        const view = await mount(f.services, props);
        await act(async () => {
          clickReview(view.container, "Review");
          await entered.promise;
        });
        const slot = bookkeepingSlot(
          f.services.documentWork,
          session.documentId,
        );
        await view.rerender(null);
        await act(async () => {
          (
            await f.services.workspace.commands.closeTab(session.documentId)
          )._unsafeUnwrap();
        });
        expect(f.services.workspace.session(session.documentId)).toBe(session);
        expect(slot.busy()).toBe(true);
        expect(departureBlocked(f.services)).toBe(true);
        expect(inFlightWork(f.services)).toContain("pending document work");
        const refused = await f.services.trash.remove(
          article
            ? { kind: "actor", id: "mara" }
            : { kind: "scene", id: "dock" },
          "Source",
        );
        expect(refused.ok).toBe(false);
        const direct = await f.services.bible.execute(
          article
            ? { type: "removeActor", id: "mara" }
            : { type: "removeScene", id: "dock" },
        );
        expect(direct.isErr()).toBe(true);
        // Another document can be removed during this review.
        const unrelated = stop
          ? await f.services.trash.remove(
              article
                ? { kind: "scene", id: "dock" }
                : { kind: "actor", id: "mara" },
              "Other",
            )
          : { ok: true };
        expect(unrelated.ok).toBe(true);
        if (stop) {
          await act(async () => {
            await f.services.workspace.commands.openDocument(
              session.documentId,
            );
          });
          await view.rerender(props);
          expect(view.container.textContent).toContain("Stop");
          expect(scripted.calls).toHaveLength(1);
          await act(() => clickReview(view.container, "Stop"));
        } else {
          await act(() => resume.resolve());
          await waitFor(
            () =>
              !slot.busy() && !f.services.workspace.session(session.documentId),
          );
          const reopened = (
            await f.services.workspace.commands.openDocument(session.documentId)
          )._unsafeUnwrap();
          expect(reopened).not.toBe(session);
          await view.rerender({ ...props, session: reopened });
        }
        await waitFor(() => !slot.busy());
        expect(aborted).toBe(stop);
        if (stop) {
          expect(view.container.textContent).not.toContain("Held review");
          expect(departureBlocked(f.services)).toBe(false);
        } else {
          expect(view.container.textContent).toContain("Held review");
          expect(slot.pending()).toBe(true);
          await act(() => slot.discard());
          expect(departureBlocked(f.services)).toBe(false);
        }
      });

    test(`${name}: held Apply retains its status and rejects an affected queued removal at request time`, async () => {
      const entered = Promise.withResolvers<void>();
      const resume = Promise.withResolvers<void>();
      let writes = 0;
      const f = await setupWorld(
        (storage) =>
          createStorageConnection(
            {
              ...storage,
              batch: (batch) => {
                const applying = batch.some(
                  (w) =>
                    w.kind === "saveAgentRecord" &&
                    w.record.kind === "bookkeeping-application",
                );
                const result = storage.batch(batch);
                if (!applying) return result;
                writes++;
                entered.resolve();
                return result.andThen((value) =>
                  ResultAsync.fromSafePromise(resume.promise).map(() => value),
                );
              },
            },
            () => okAsync(storage),
          ),
        indexeddb,
      );
      const session = article ? f.articleSession : f.sceneSession;
      const scripted = scriptedFetch(summaryReview("Applied exactly once"));
      const props = { session, profile: AGENT_PROFILE, fetch: scripted.fetch };
      const view = await mount(f.services, props);
      await act(() => clickReview(view.container, "Review"));
      await waitFor(
        () =>
          view.container.textContent?.includes("Applied exactly once") === true,
      );
      await act(async () => {
        clickReview(view.container, "Apply");
        await entered.promise;
      });
      await view.rerender(null);
      await act(async () => {
        await f.services.workspace.commands.closeTab(session.documentId);
      });
      const slot = bookkeepingSlot(f.services.documentWork, session.documentId);
      expect(slot.busy()).toBe(true);
      expect(departureBlocked(f.services)).toBe(true);
      let refused = false;
      let directRefused = false;
      const remove = f.services.trash
        .remove(
          article
            ? { kind: "actor", id: "mara" }
            : { kind: "scene", id: "dock" },
          "Source",
        )
        .then((r) => {
          refused = !r.ok;
        });
      const direct = f.services.bible
        .execute(
          article
            ? { type: "removeActor", id: "mara" }
            : { type: "removeScene", id: "dock" },
        )
        .then((r) => {
          directRefused = r.isErr();
        });
      await waitFor(() => refused && directRefused);
      expect(writes).toBe(1);
      await act(async () => {
        await f.services.workspace.commands.openDocument(session.documentId);
      });
      await view.rerender(props);
      expect(view.container.textContent).toContain("Applying…");
      await act(() => resume.resolve());
      await Promise.all([remove, direct]);
      await waitFor(
        () => !!view.container.querySelector('[data-state="applied"]'),
      );
      expect(writes).toBe(1);
      expect(scripted.calls).toHaveLength(2);
      expect(departureBlocked(f.services)).toBe(false);
      expect(inFlightWork(f.services)).toBeNull();
    });

    test(`${name}: idle Trash withholds the review, restoration refuses old Apply, and discard is independent`, async () => {
      const f = await setupWorld(undefined, indexeddb);
      const session = article ? f.articleSession : f.sceneSession;
      const scripted = scriptedFetch([
        ...summaryReview("Old suggestion"),
        ...summaryReview("Fresh review"),
      ]);
      const props = { session, profile: AGENT_PROFILE, fetch: scripted.fetch };
      const view = await mount(f.services, props);
      await act(() => clickReview(view.container, "Review"));
      await waitFor(
        () => view.container.textContent?.includes("Old suggestion") === true,
      );
      const slot = bookkeepingSlot(f.services.documentWork, session.documentId);
      const writing = writingSlot(f.services.documentWork, session.documentId);
      await act(() =>
        updateWriting(writing, { direction: "Keep this direction" }),
      );
      const target = article
        ? { kind: "actor" as const, id: "mara" }
        : { kind: "scene" as const, id: "dock" };
      await act(async () => {
        expect((await f.services.trash.remove(target, "Source")).ok).toBe(true);
      });
      expect(view.container.textContent).toContain("Restore the source");
      expect(view.container.textContent).not.toContain("Old suggestion");
      await act(async () => {
        expect((await f.services.trash.restore(target)).ok).toBe(true);
      });
      await act(async () => {
        const reopened = (
          await f.services.workspace.commands.openDocument(session.documentId)
        )._unsafeUnwrap();
        await view.rerender({ ...props, session: reopened });
      });
      expect(view.container.textContent).toContain("removed or restored");
      expect(
        [...view.container.querySelectorAll("button")].find(
          (b) => b.textContent === "Apply",
        )?.disabled,
      ).toBe(true);
      expect(scripted.calls).toHaveLength(2);
      await act(() => slot.discard());
      expect(writing.state.get().direction).toBe("Keep this direction");
      expect(departureBlocked(f.services)).toBe(true);
      await act(() => clickReview(view.container, "Review"));
      await waitFor(
        () => view.container.textContent?.includes("Fresh review") === true,
      );
      expect(slot.invalidated.get()).toBe(false);
      expect(view.container.querySelector('[data-stale="true"]')).toBeNull();
      await act(() => writing.discard());
      expect(slot.pending()).toBe(true);
      await act(() => slot.discard());
      expect(departureBlocked(f.services)).toBe(false);
    });
  }
}

for (const article of [false, true]) {
  test(`${article ? "article" : "scene"}: Home returns to the correct retained tool and owner, with independent discard`, async () => {
    const f = await setupWorld();
    const session = article ? f.articleSession : f.sceneSession;
    const scripted = scriptedFetch(summaryReview("Home retained review"));
    const review = bookkeepingSlot(f.services.documentWork, session.documentId);
    await collectBookkeeping(
      f.services,
      review,
      { session, activeKey: "", profile: AGENT_PROFILE, fetch: scripted.fetch },
      "manual",
    );
    const writing = writingSlot(f.services.documentWork, session.documentId);
    updateWriting(writing, { direction: "Independent direction" });
    await f.services.workspace.commands.closeTab(session.documentId);
    expect(f.services.workspace.session(session.documentId)).toBeUndefined();
    container = document.createElement("div");
    document.body.append(container);
    const el = container;
    root = createRoot(el);
    const router = createAppRouter(
      f.services.workspace,
      createMemoryHistory({ initialEntries: ["/overview"] }),
    );
    await act(() =>
      root?.render(
        <AppProviders services={f.services}>
          <RouterProvider router={router} />
        </AppProviders>,
      ),
    );
    await waitFor(() => !!el.querySelector('[aria-label="Unfinished"]'));
    expect(el.textContent).toContain(article ? "Mara Vance" : "At the Dock");
    await act(() => clickReview(el, "Return to Bookkeeping"));
    await waitFor(() => !!el.querySelector(".bookkeeping-list"));
    expect(
      el.querySelector('.document-toolbar [aria-expanded="true"]')?.textContent,
    ).toContain("Bookkeeping");
    expect(el.textContent).toContain("Home retained review");
    expect(scripted.calls).toHaveLength(2);
    if (article) {
      expect(router.state.location.pathname).toBe("/world");
      expect(router.state.location.search).toEqual({ at: "actor:mara" });
    }
    await act(() => clickReview(el, "Bookkeeping · Pending"));
    expect(el.querySelector(".bookkeeping")?.parentElement?.hidden).toBe(true);
    expect(departureBlocked(f.services)).toBe(true);
    await act(() => router.navigate({ to: "/overview" }));
    await waitFor(() => !!el.querySelector('[aria-label="Unfinished"]'));
    await act(() => clickReview(el, "Discard Bookkeeping"));
    expect(review.pending()).toBe(false);
    expect(writing.pending()).toBe(true);
    expect(preventDeparture(f.services, "switching versions")).not.toBeNull();
    await act(() => clickReview(el, "Return to Write & revise"));
    await waitFor(() => !!el.querySelector(".writing-body"));
    expect(el.querySelector(".writing-body textarea")?.textContent).toBe(
      "Independent direction",
    );
    expect(scripted.calls).toHaveLength(2);
    await act(() => writing.discard());
    expect(departureBlocked(f.services)).toBe(false);
  });
}

test("Home returns to the same Stop control after closing the last tab during collection", async () => {
  const f = await setupWorld();
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  let calls = 0;
  const slot = bookkeepingSlot(f.services.documentWork, "dock");
  const run = collectBookkeeping(
    f.services,
    slot,
    {
      session: f.sceneSession,
      activeKey: "",
      profile: AGENT_PROFILE,
      fetch: async (_url, init) => {
        calls++;
        entered.resolve();
        init?.signal?.addEventListener("abort", () => resume.resolve());
        await resume.promise;
        return Response.json({}, { status: 500 });
      },
    },
    "manual",
  );
  await entered.promise;
  await f.services.workspace.commands.closeTab("dock");
  container = document.createElement("div");
  document.body.append(container);
  const el = container;
  root = createRoot(el);
  const router = createAppRouter(
    f.services.workspace,
    createMemoryHistory({ initialEntries: ["/overview"] }),
  );
  await act(() =>
    root?.render(
      <AppProviders services={f.services}>
        <RouterProvider router={router} />
      </AppProviders>,
    ),
  );
  await waitFor(
    () => !!el.querySelector('[aria-label="Return to Bookkeeping, running"]'),
  );
  await act(() => clickReview(el, "Return to Bookkeeping, running"));
  await waitFor(() => !!el.querySelector(".bookkeeping"));
  await act(() => clickReview(el, "Stop"));
  await run;
  expect(calls).toBe(1);
  expect(inFlightWork(f.services)).toBeNull();
  expect(departureBlocked(f.services)).toBe(false);
});

test("Auto remains opt-in and keeps its 60 second cooldown and three-run allowance across remounts and discards", async () => {
  const f = await setupWorld();
  const scripted = scriptedFetch(
    Array.from({ length: 4 }, (_, i) => summaryReview(`Auto ${i + 1}`)).flat(),
  );
  let time = 0;
  const props = {
    session: f.sceneSession,
    profile: AGENT_PROFILE,
    fetch: scripted.fetch,
    now: () => time,
  };
  const view = await mount(f.services, props);
  const slot = bookkeepingSlot(f.services.documentWork, "dock");
  await act(async () => {
    await collectBookkeeping(f.services, slot, props, "auto");
  });
  expect(scripted.calls).toHaveLength(0);
  await act(() =>
    view.container.querySelector<HTMLInputElement>("input")?.click(),
  );
  for (let i = 0; i < 4; i++) {
    if (i > 0) {
      await view.rerender(null);
      await view.rerender(props);
      expect(
        view.container.querySelector<HTMLInputElement>("input")?.checked,
      ).toBe(true);
      // Turn it off and on as in the tab-trip regression, then discard.
      await act(() => {
        view.container.querySelector<HTMLInputElement>("input")?.click();
      });
      await act(() => {
        view.container.querySelector<HTMLInputElement>("input")?.click();
        slot.discard();
      });
    }
    await act(async () => {
      f.sceneSession.editor.tf.insertText("More ", {
        at: { path: [0, 0], offset: 0 },
      });
      await f.sceneSession.flush();
    });
    if (i > 0) {
      time = (i - 1) * 60_000 + 12_000;
      await act(async () => {
        await collectBookkeeping(f.services, slot, props, "auto");
      });
      expect(scripted.calls).toHaveLength(Math.min(i, 3) * 2);
    }
    time = i * 60_000;
    await act(async () => {
      await collectBookkeeping(f.services, slot, props, "auto");
    });
    expect(scripted.calls).toHaveLength(Math.min(i + 1, 3) * 2);
    expect(slot.state.get().autoRunsUsed).toBe(Math.min(i + 1, 3));
  }
  expect(view.container.textContent).toContain("3/3");
  const calls = scripted.calls.length;
  await view.rerender(null);
  await view.rerender(props);
  expect(scripted.calls).toHaveLength(calls);
});

test("Equal document IDs in separate worlds have independent review slots, and readers cannot send or apply", async () => {
  const one = await setupWorld(undefined, false, { worldId: "one" });
  const two = await setupWorld(undefined, false, { worldId: "two" });
  const reader = await setupWorld(undefined, false, {
    worldId: "reader",
    readOnly: true,
  });
  const scripted = scriptedFetch(summaryReview("Only world one"));
  const slot = bookkeepingSlot(one.services.documentWork, "dock");
  await collectBookkeeping(
    one.services,
    slot,
    {
      session: one.sceneSession,
      profile: AGENT_PROFILE,
      fetch: scripted.fetch,
    },
    "manual",
  );
  expect(bookkeepingSlot(two.services.documentWork, "dock").pending()).toBe(
    false,
  );
  const readSlot = bookkeepingSlot(reader.services.documentWork, "dock");
  await collectBookkeeping(
    reader.services,
    readSlot,
    {
      session: reader.sceneSession,
      profile: AGENT_PROFILE,
      fetch: scripted.fetch,
    },
    "manual",
  );
  expect(readSlot.pending()).toBe(false);
  expect(scripted.calls).toHaveLength(2);
});

for (const indexeddb of [false, true]) {
  test(`${indexeddb ? "IndexedDB" : "memory"}: a failed removal keeps the original review valid`, async () => {
    let failMarker = true;
    const f = await setupWorld((storage) => {
      const guarded: StorageAdapter = {
        ...storage,
        close() {},
        batch: (writes) =>
          failMarker &&
          writes.some(
            (w) => w.kind === "saveStoryRecord" && w.record.kind === "trash",
          )
            ? errAsync(failure({ operation: "save" }, "marker refused"))
            : storage.batch(writes),
      };
      return createStorageConnection(guarded, () => okAsync(guarded));
    }, indexeddb);
    const scripted = scriptedFetch(summaryReview("Original approval"));
    const props = {
      session: f.articleSession,
      profile: AGENT_PROFILE,
      fetch: scripted.fetch,
    };
    const view = await mount(f.services, props);
    await act(() => clickReview(view.container, "Review"));
    await waitFor(
      () => view.container.textContent?.includes("Original approval") === true,
    );
    const slot = bookkeepingSlot(f.services.documentWork, "doc-mara");
    const review = slot.state.get().review;
    await act(async () => {
      expect(
        (await f.services.trash.remove({ kind: "actor", id: "mara" }, "Mara"))
          .ok,
      ).toBe(false);
    });
    expect(slot.availability.get()).toBe("available");
    expect(slot.revision.get()).toBe(0);
    expect(slot.state.get().review).toBe(review);
    expect(f.services.trash.suspended.get().size).toBe(0);
    expect(view.container.querySelector('[data-stale="true"]')).toBeNull();
    failMarker = false;
    await act(() => clickReview(view.container, "Apply"));
    await waitFor(
      () => !!view.container.querySelector('[data-state="applied"]'),
    );
    expect(scripted.calls).toHaveLength(2);
    expect(departureBlocked(f.services)).toBe(false);
  });

  test(`${indexeddb ? "IndexedDB" : "memory"}: superseding a review refuses its old callback even on identical prose`, async () => {
    const f = await setupWorld(undefined, indexeddb);
    const scripted = scriptedFetch([
      ...summaryReview("Superseded"),
      ...summaryReview("Current suggestion"),
    ]);
    const view = await mount(f.services, {
      session: f.sceneSession,
      profile: AGENT_PROFILE,
      fetch: scripted.fetch,
    });
    await act(() => clickReview(view.container, "Review"));
    await waitFor(
      () => view.container.textContent?.includes("Superseded") === true,
    );
    const slot = bookkeepingSlot(f.services.documentWork, "dock");
    const old = slot.state.get().review?.suggestions[0];
    if (!old) throw Error("Missing old suggestion");
    await act(() => clickReview(view.container, "Re-review"));
    await waitFor(
      () => view.container.textContent?.includes("Current suggestion") === true,
    );
    await act(async () => {
      await applyBookkeeping(f.services, slot, old);
    });
    const state = f.services.bible.state.get();
    if (state.kind !== "ready") throw Error("Missing story");
    expect(state.story.scenes[0]?.summary).toBe("Mara waits.");
    expect(view.container.textContent).toContain("Current suggestion");
    await act(() => clickReview(view.container, "Apply"));
    await waitFor(
      () => !!view.container.querySelector('[data-state="applied"]'),
    );
    expect(scripted.calls).toHaveLength(4);
    expect(departureBlocked(f.services)).toBe(false);
  });
}

test("An offscreen review refuses browser-restored Apply without claiming the prose changed, and a fresh review works", async () => {
  const f = await setupWorld();
  const scripted = scriptedFetch([
    ...summaryReview("Before restoration"),
    ...summaryReview("After restoration"),
  ]);
  const props = {
    session: f.sceneSession,
    profile: AGENT_PROFILE,
    fetch: scripted.fetch,
  };
  const view = await mount(f.services, props);
  await act(() => clickReview(view.container, "Review"));
  await waitFor(
    () => view.container.textContent?.includes("Before restoration") === true,
  );
  await view.rerender(null);
  await act(() => {
    pageTransition("pagehide");
    pageTransition("pageshow");
  });
  await view.rerender(props);
  expect(
    view.container.querySelector(".bookkeeping-notice")?.textContent,
  ).toContain("page returned from the browser cache");
  expect(
    view.container.querySelector(".bookkeeping-notice")?.textContent,
  ).not.toContain("Prose changed");
  expect(
    [...view.container.querySelectorAll("button")].find(
      (b) => b.textContent === "Apply",
    )?.disabled,
  ).toBe(true);
  expect(scripted.calls).toHaveLength(2);
  await act(() => clickReview(view.container, "Re-review"));
  await waitFor(
    () => view.container.textContent?.includes("After restoration") === true,
  );
  await act(() => clickReview(view.container, "Apply"));
  await waitFor(() => !!view.container.querySelector('[data-state="applied"]'));
  expect(departureBlocked(f.services)).toBe(false);
});

test("Dismissing the last suggestion releases departure guards while retaining the completed result", async () => {
  const f = await setupWorld();
  const scripted = scriptedFetch(summaryReview("Dismiss me"));
  const view = await mount(f.services, {
    session: f.sceneSession,
    profile: AGENT_PROFILE,
    fetch: scripted.fetch,
  });
  await act(() => clickReview(view.container, "Review"));
  await waitFor(
    () => view.container.textContent?.includes("Dismiss me") === true,
  );
  expect(departureBlocked(f.services)).toBe(true);
  await act(() => clickReview(view.container, "Dismiss"));
  expect(view.container.textContent).toContain("All suggestions handled");
  expect(departureBlocked(f.services)).toBe(false);
});

test("An offscreen automatic review stops on an edit and keeps its consumed allowance", async () => {
  const f = await setupWorld();
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  let aborted = false;
  const props = {
    session: f.sceneSession,
    profile: AGENT_PROFILE,
    fetch: async (_url: string, init?: RequestInit) => {
      entered.resolve();
      init?.signal?.addEventListener("abort", () => {
        aborted = true;
        resume.resolve();
      });
      await resume.promise;
      return Response.json({}, { status: 500 });
    },
  };
  const view = await mount(f.services, props);
  await act(() =>
    view.container.querySelector<HTMLInputElement>("input")?.click(),
  );
  const slot = bookkeepingSlot(f.services.documentWork, "dock");
  let run: Promise<void> | undefined;
  await act(async () => {
    run = collectBookkeeping(f.services, slot, props, "auto");
    await entered.promise;
  });
  await view.rerender(null);
  await act(async () => {
    f.sceneSession.editor.tf.insertText("Changed ", {
      at: { path: [0, 0], offset: 0 },
    });
    await f.sceneSession.flush();
    await run;
  });
  expect(aborted).toBe(true);
  expect(slot.state.get().autoRunsUsed).toBe(1);
  expect(slot.busy()).toBe(false);
  expect(slot.pending()).toBe(false);
  await view.rerender(props);
  expect(view.container.textContent).toContain("1/3");
  expect(departureBlocked(f.services)).toBe(false);
});

// Simulate publication lag between a saved first document and the bible view.
function publishTestState<T>(store: Store<T>, value: T) {
  (store as WritableStore<T>).set(value);
}
function reviewButton(el: HTMLElement, label: string) {
  const button = [...el.querySelectorAll("button")].find(
    (b) =>
      b.textContent?.trim() === label || b.getAttribute("aria-label") === label,
  );
  if (!button) throw Error(`Missing ${label}: ${el.textContent}`);
  return button;
}
async function applicationCount(services: AppServices) {
  return (await services.bible.storage.agentRecords.list())
    ._unsafeUnwrap()
    .filter((r) => r.kind === "bookkeeping-application").length;
}
for (const indexeddb of [false, true]) {
  for (const article of [false, true]) {
    const name = `${indexeddb ? "IndexedDB" : "memory"} ${article ? "article" : "scene"}`;
    for (const outcome of [
      "same",
      "changed",
      "failed",
      "unreadable",
    ] as const) {
      test(`${name}: replacement passage reads fail closed (${outcome}) and usable reviews recover`, async () => {
        let gate: Promise<void> | undefined;
        let failureMode: "failed" | "unreadable" | undefined;
        const f = await setupWorld((storage) => {
          const wrapped: StorageAdapter = {
            ...storage,
            // Reconnection replaces the simulated transport, not the fixture database.
            close() {},
            annotations: {
              ...storage.annotations,
              listForDocument: (id) =>
                ResultAsync.fromSafePromise(gate ?? Promise.resolve()).andThen(
                  () => {
                    if (failureMode === "failed")
                      return errAsync(
                        failure(
                          { operation: "load" },
                          new Error("Injected read failure"),
                        ),
                      );
                    if (failureMode === "unreadable")
                      return okAsync([
                        {
                          id: branchesAnnotationId(id),
                          documentId: id,
                          kind: PASSAGE_BRANCHES_KIND,
                          data: { version: 1, branches: "not-an-array" },
                          updatedAt: 2000,
                        },
                      ]);
                    return storage.annotations.listForDocument(id);
                  },
                ),
            },
          };
          return createStorageConnection(wrapped, () => okAsync(wrapped));
        }, indexeddb);
        const session = article ? f.articleSession : f.sceneSession;
        const scripted = scriptedFetch(summaryReview("Readiness protected"));
        const props = {
          session,
          profile: AGENT_PROFILE,
          fetch: scripted.fetch,
        };
        const view = await mount(f.services, props);
        await act(() => clickReview(view.container, "Review"));
        await waitFor(
          () =>
            view.container.textContent?.includes("Readiness protected") ===
            true,
        );
        const slot = bookkeepingSlot(
          f.services.documentWork,
          session.documentId,
        );
        const original = slot.state.get().review;
        const suggestion = original?.suggestions[0];
        if (!suggestion || !original) throw Error("Missing suggestion");
        if (outcome === "changed") {
          await act(async () => {
            (
              await offerRewriteAlternative(session, {
                target: { kind: "blocks", blockIds: [article ? "a1" : "b1"] },
                text: original.snapshot.prose,
                activate: true,
              })
            )._unsafeUnwrap();
            await getPassagesController(session).flush();
          });
          expect(reviewButton(view.container, "Apply").disabled).toBe(true);
        }
        await view.rerender(null);
        (
          await f.services.workspace.commands.closeTab(session.documentId)
        )._unsafeUnwrap();
        const resume = Promise.withResolvers<void>();
        gate = resume.promise;
        failureMode =
          outcome === "failed" || outcome === "unreadable"
            ? outcome
            : undefined;
        const reopened = (
          await f.services.workspace.commands.openDocument(session.documentId)
        )._unsafeUnwrap();
        expect(reopened).not.toBe(session);
        await view.rerender({ ...props, session: reopened });
        expect(getPassagesController(reopened).state.get().status).toBe(
          "loading",
        );
        expect(reviewButton(view.container, "Apply").disabled).toBe(true);
        expect(reviewButton(view.container, "Re-review").disabled).toBe(true);
        expect(view.container.textContent).toContain(
          "Passage alternatives are loading",
        );
        expect(view.container.textContent).not.toContain("Prose changed");
        await act(async () => {
          await collectBookkeeping(
            f.services,
            slot,
            { ...props, session: reopened },
            "manual",
          );
          await applyBookkeeping(f.services, slot, suggestion);
        });
        expect(slot.state.get().review).toBe(original);
        expect(slot.state.get().states.get(suggestion.id)?.kind).toBe("error");
        expect(scripted.calls).toHaveLength(2);
        expect(slot.busy()).toBe(false);
        expect(await applicationCount(f.services)).toBe(0);
        await act(async () => {
          resume.resolve();
          await getPassagesController(reopened).ready();
        });
        gate = undefined;
        if (outcome === "failed" || outcome === "unreadable") {
          expect(reviewButton(view.container, "Apply").disabled).toBe(true);
          expect(reviewButton(view.container, "Re-review").disabled).toBe(true);
          expect(view.container.textContent).toContain("Outline & versions");
          await act(async () => {
            await collectBookkeeping(
              f.services,
              slot,
              { ...props, session: reopened },
              "manual",
            );
            await applyBookkeeping(f.services, slot, suggestion);
          });
          expect(scripted.calls).toHaveLength(2);
          expect(slot.state.get().states.get(suggestion.id)?.kind).toBe(
            "error",
          );
          expect(await applicationCount(f.services)).toBe(0);
          failureMode = undefined;
          await view.rerender(null);
          (
            await f.services.workspace.commands.closeTab(session.documentId)
          )._unsafeUnwrap();
          const recovered = (
            await f.services.workspace.commands.openDocument(session.documentId)
          )._unsafeUnwrap();
          await getPassagesController(recovered).ready();
          await view.rerender({ ...props, session: recovered });
        }
        if (outcome === "changed") {
          expect(reviewButton(view.container, "Apply").disabled).toBe(true);
          await act(async () => {
            await applyBookkeeping(f.services, slot, suggestion);
          });
          expect(view.container.textContent).toContain(
            "Re-review before applying",
          );
          expect(slot.state.get().states.get(suggestion.id)?.kind).toBe(
            "error",
          );
        } else {
          expect(reviewButton(view.container, "Apply").disabled).toBe(false);
          await act(() => clickReview(view.container, "Apply"));
          await waitFor(
            () =>
              slot.state.get().states.get(suggestion.id)?.kind === "applied",
          );
        }
        expect(await applicationCount(f.services)).toBe(
          outcome === "changed" ? 0 : 1,
        );
        expect(scripted.calls).toHaveLength(2);
      });
    }
    test(`${name}: same-tick Dismiss then old Apply cannot write or change terminal state`, async () => {
      const f = await setupWorld(undefined, indexeddb);
      const session = article ? f.articleSession : f.sceneSession;
      const scripted = scriptedFetch(summaryReview("Dismissed suggestion"));
      const view = await mount(f.services, {
        session,
        profile: AGENT_PROFILE,
        fetch: scripted.fetch,
      });
      await act(() => clickReview(view.container, "Review"));
      await waitFor(
        () =>
          view.container.textContent?.includes("Dismissed suggestion") === true,
      );
      const slot = bookkeepingSlot(f.services.documentWork, session.documentId);
      const suggestion = slot.state.get().review?.suggestions[0];
      if (!suggestion) throw Error("Missing suggestion");
      const apply = reviewButton(view.container, "Apply");
      await act(() => {
        clickReview(view.container, "Dismiss");
        apply.click();
      });
      await act(async () => {
        await applyBookkeeping(f.services, slot, suggestion);
      });
      expect(slot.state.get().states.get(suggestion.id)?.kind).toBe(
        "dismissed",
      );
      expect(await applicationCount(f.services)).toBe(0);
      expect(departureBlocked(f.services)).toBe(false);
      expect(slot.busy()).toBe(false);
    });
    test(`${name}: applied suggestions ignore old Apply and Dismiss after page invalidation`, async () => {
      const f = await setupWorld(undefined, indexeddb);
      const session = article ? f.articleSession : f.sceneSession;
      const scripted = scriptedFetch(summaryReview("Handled suggestion"));
      const view = await mount(f.services, {
        session,
        profile: AGENT_PROFILE,
        fetch: scripted.fetch,
      });
      await act(() => clickReview(view.container, "Review"));
      await waitFor(
        () =>
          view.container.textContent?.includes("Handled suggestion") === true,
      );
      const slot = bookkeepingSlot(f.services.documentWork, session.documentId);
      const suggestion = slot.state.get().review?.suggestions[0];
      if (!suggestion) throw Error("Missing suggestion");
      const dismiss = reviewButton(view.container, "Dismiss");
      await act(async () => {
        await applyBookkeeping(f.services, slot, suggestion);
      });
      const terminal = slot.state.get().states.get(suggestion.id);
      expect(terminal?.kind).toBe("applied");
      await act(async () => {
        pageTransition("pagehide");
        pageTransition("pageshow");
        dismiss.click();
        await applyBookkeeping(f.services, slot, suggestion);
      });
      expect(slot.state.get().states.get(suggestion.id)).toBe(terminal);
      expect(slot.busy()).toBe(false);
      expect(departureBlocked(f.services)).toBe(false);
      expect(await applicationCount(f.services)).toBe(1);
    });
    for (const action of ["Dismiss", "Apply", "Clear review"] as const) {
      test(`${name}: an old rendered ${action} cannot act on a superseding review with the same ID`, async () => {
        const f = await setupWorld(undefined, indexeddb);
        const session = article ? f.articleSession : f.sceneSession;
        const scripted = scriptedFetch([
          ...summaryReview("First review"),
          ...summaryReview("Second review"),
        ]);
        const view = await mount(f.services, {
          session,
          profile: AGENT_PROFILE,
          fetch: scripted.fetch,
        });
        await act(() => clickReview(view.container, "Review"));
        await waitFor(
          () => view.container.textContent?.includes("First review") === true,
        );
        const slot = bookkeepingSlot(
          f.services.documentWork,
          session.documentId,
        );
        const old = slot.state.get().review;
        const stop = slot.state.subscribe(() => {
          if (!slot.state.get().review || slot.state.get().review === old)
            return;
          stop();
          // The store publishes before React replaces the old visible row.
          expect(
            view.container.querySelector(
              '.comparison-text[aria-label="Suggested summary"]',
            )?.textContent,
          ).toBe("First review");
          clickReview(view.container, action);
        });
        await act(() => clickReview(view.container, "Re-review"));
        await waitFor(() => !slot.busy());
        expect(slot.state.get().review?.suggestions[0]?.id).toBe(
          old?.suggestions[0]?.id,
        );
        expect(
          slot.state.get().states.get(old?.suggestions[0]?.id ?? "")?.kind,
        ).toBe("pending");
        expect(view.container.textContent).toContain("Second review");
        expect(slot.pending()).toBe(true);
        expect(await applicationCount(f.services)).toBe(0);
      });
    }
  }
  for (const direct of [false, true]) {
    test(`${indexeddb ? "IndexedDB" : "memory"}: pending first article link refuses affected Trash synchronously (${direct ? "direct" : "writer"})`, async () => {
      const entered = Promise.withResolvers<void>();
      const resume = Promise.withResolvers<void>();
      const f = await setupWorld(
        (storage) =>
          createStorageConnection(
            {
              ...storage,
              batch: (writes) => {
                const result = storage.batch(writes);
                if (
                  !writes.some(
                    (w) =>
                      w.kind === "saveAgentRecord" &&
                      w.record.kind === "bookkeeping-application",
                  )
                )
                  return result;
                entered.resolve();
                return result.andThen((value) =>
                  ResultAsync.fromSafePromise(resume.promise).map(() => value),
                );
              },
            },
            () => okAsync(storage),
          ),
        indexeddb,
      );
      const scripted = scriptedFetch(summaryReview("First link protected"));
      const view = await mount(f.services, {
        session: f.articleSession,
        profile: AGENT_PROFILE,
        fetch: scripted.fetch,
      });
      await act(() => clickReview(view.container, "Review"));
      await waitFor(
        () =>
          view.container.textContent?.includes("First link protected") === true,
      );
      await act(async () => {
        clickReview(view.container, "Apply");
        await entered.promise;
      });
      const state = f.services.bible.state.get();
      if (state.kind !== "ready") throw Error("Story not ready");
      await act(() => {
        publishTestState(f.services.bible.state, {
          ...state,
          story: {
            ...state.story,
            actors: state.story.actors.map(({ documentId, ...owner }) => owner),
          },
        });
        publishTestState(
          f.services.articleDrafts.links,
          new Map([["doc-mara", { kind: "actor", id: "mara" }]]),
        );
      });
      let refused = false;
      let unrelatedRefused = false;
      const removing = direct
        ? f.services.bible
            .execute({ type: "removeActor", id: "mara" })
            .then((r) => {
              refused = r.isErr();
            })
        : f.services.trash
            .remove({ kind: "actor", id: "mara" }, "Mara")
            .then((r) => {
              refused = !r.ok;
            });
      const unrelated = direct
        ? f.services.bible
            .execute({ type: "removeEntity", id: "harbor" })
            .then((r) => {
              unrelatedRefused = r.isErr();
            })
        : f.services.trash
            .remove({ kind: "entity", id: "harbor" }, "Harbor")
            .then((r) => {
              unrelatedRefused = !r.ok;
            });
      await new Promise<void>((resolve) => setImmediate(resolve));
      const immediate = refused;
      await act(async () => {
        resume.resolve();
        await Promise.all([removing, unrelated]);
      });
      expect(immediate).toBe(true);
      expect(refused).toBe(true);
      expect(unrelatedRefused).toBe(false);
      const slot = bookkeepingSlot(f.services.documentWork, "doc-mara");
      await waitFor(() => !slot.busy());
      expect([...slot.state.get().states.values()][0]?.kind).toBe("applied");
    });
  }
}

for (const boundary of ["preparation", "reconnect"] as const) {
  for (const unavailable of ["loading", "error", "unreadable"] as const) {
    test(`Apply rechecks ${unavailable} passage state after ${boundary}, and the same approval can retry when ready`, async () => {
      const entered = Promise.withResolvers<void>();
      const resume = Promise.withResolvers<void>();
      let armed = false;
      let reads = 0;
      let injected = false;
      const f = await setupWorld((storage) =>
        createStorageConnection(
          {
            ...storage,
            close() {},
            storyRecords: {
              ...storage.storyRecords,
              list: () => {
                if (armed && boundary === "preparation" && ++reads === 2) {
                  entered.resolve();
                  return ResultAsync.fromSafePromise(resume.promise).andThen(
                    () => storage.storyRecords.list(),
                  );
                }
                return storage.storyRecords.list();
              },
            },
            batch: (writes) => {
              if (
                armed &&
                boundary === "reconnect" &&
                !injected &&
                writes.some(
                  (w) =>
                    w.kind === "saveAgentRecord" &&
                    w.record.kind === "bookkeeping-application",
                )
              ) {
                injected = true;
                return errAsync(
                  failure({ operation: "save" }, "Disconnected before commit"),
                );
              }
              return storage.batch(writes);
            },
          },
          () => {
            entered.resolve();
            return ResultAsync.fromSafePromise(resume.promise).map(
              () => storage,
            );
          },
        ),
      );
      const session = f.articleSession;
      const scripted = scriptedFetch(summaryReview("Guarded readiness"));
      const view = await mount(f.services, {
        session,
        profile: AGENT_PROFILE,
        fetch: scripted.fetch,
      });
      await act(() => clickReview(view.container, "Review"));
      await waitFor(
        () =>
          view.container.textContent?.includes("Guarded readiness") === true,
      );
      const passages = getPassagesController(session).state;
      const ready = passages.get();
      const slot = bookkeepingSlot(f.services.documentWork, session.documentId);
      armed = true;
      await act(async () => {
        clickReview(view.container, "Apply");
        await entered.promise;
      });
      await act(() => {
        // Exercise the passage-state check at the write boundary, after the first check passed.
        publishTestState(passages, {
          ...ready,
          status: unavailable === "unreadable" ? "ready" : unavailable,
          unreadable:
            unavailable === "unreadable"
              ? { branches: "Cannot read alternatives" }
              : null,
        });
        resume.resolve();
      });
      await waitFor(
        () => view.container.querySelector('[data-state="error"]') !== null,
      );
      expect(await applicationCount(f.services)).toBe(0);
      expect(reviewButton(view.container, "Apply").disabled).toBe(true);
      expect(view.container.textContent).toContain(
        unavailable === "loading"
          ? "Passage alternatives are loading"
          : "Outline & versions",
      );
      await act(() => publishTestState(passages, ready));
      await act(() => clickReview(view.container, "Apply"));
      await waitFor(
        () => view.container.querySelector('[data-state="applied"]') !== null,
      );
      expect(await applicationCount(f.services)).toBe(1);
      expect(scripted.calls).toHaveLength(2);
      expect(slot.busy()).toBe(false);
    });
  }
}
