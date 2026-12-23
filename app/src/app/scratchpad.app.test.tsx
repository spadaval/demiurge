import { afterEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { okAsync } from "neverthrow";
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Fetch } from "~/llm/types";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { SCRATCHPAD_ID } from "~/story/scratchpad-id";
import { addScratchpadDocument, loadScratchpad } from "~/story/store";
import { createTalk } from "~/talk/talk";
import { createStorageConnection } from "~/workspace/connection";
import { SCRATCHPAD_TAB } from "~/workspace/tabs";
import { createWorkspace } from "~/workspace/workspace";
import { preventSwitch } from "./history-control";
import { AppProviders } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
import { topicTab } from "./tab-routes";
import { preventDeparture } from "./work-guards";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const viewport = (width: number) =>
  (
    window as unknown as {
      happyDOM: { setViewport(size: { width: number; height: number }): void };
    }
  ).happyDOM.setViewport({ width, height: 900 });
let root: Root | undefined;
let container: HTMLElement | undefined;
const originalRect = HTMLElement.prototype.getBoundingClientRect;
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  HTMLElement.prototype.getBoundingClientRect = originalRect;
  viewport(1024);
});

async function render(
  initial = "/scratchpad",
  content?: "owned" | "collision",
  width = 1600,
  options: { fetch?: Fetch; reader?: boolean; storage?: StorageAdapter } = {},
) {
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const rect = originalRect.call(this);
    return this.classList.contains("panes")
      ? ({ ...rect.toJSON(), width, right: width } as DOMRect)
      : rect;
  };
  viewport(width);
  const storage = options.storage ?? createMemoryStorage();
  const doc = {
    id: SCRATCHPAD_ID,
    purpose: "world-scratchpad" as const,
    title: "World Scratchpad",
    content: [{ id: "p", type: "p", children: [{ text: "Private idea" }] }],
    updatedAt: 1,
  };
  if (content === "owned")
    (await addScratchpadDocument(storage, doc))._unsafeUnwrap();
  if (content === "collision") {
    const { purpose: _, ...ordinary } = doc;
    (await storage.documents.save(ordinary))._unsafeUnwrap();
  }
  const data = new Map<string, string>();
  const kv = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
  const workspace = createWorkspace({
    worldId: "pad",
    readOnly: options.reader ?? false,
    tabStore: kv,
    connection: createStorageConnection(storage, () => okAsync(storage)),
    schedule: () => () => {},
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  const services = await createAppServices({
    workspace,
    keyValue: kv,
    layerSource: createLayerSource(),
    ...(options.fetch ? { fetch: options.fetch } : {}),
    environment: {
      role: options.reader ? "reader" : "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: null,
    },
  });
  const router = createAppRouter(
    workspace,
    createMemoryHistory({ initialEntries: [initial] }),
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      <StrictMode>
        <AppProviders services={services}>
          <RouterProvider router={router} />
        </AppProviders>
      </StrictMode>,
    );
    await services.scratchpad.open();
  });
  await act(async () => {
    await router.load();
  });
  return { storage, services, workspace, router, view: container };
}

test("viewing creates nothing, the first edit keeps the editor, and returning restores saved prose", async () => {
  const { storage, services, workspace, router, view } = await render();
  expect(view.querySelector('[aria-label="Scratchpad text"]')).not.toBeNull();
  expect((await loadScratchpad(storage))._unsafeUnwrap()).toBeNull();
  const editor = services.scratchpad.state.get().editor;
  if (!editor) throw new Error("missing editor");
  await act(async () => {
    editor.tf.select({ path: [0, 0], offset: 0 });
    editor.tf.insertText("An unprocessed idea");
    await workspace.flushAll();
  });
  expect(services.scratchpad.state.get().session?.editor).toBe(editor);
  expect(view.querySelectorAll('[contenteditable="true"]')).toHaveLength(1);
  expect(workspace.documents.get()).toHaveLength(0);
  expect(view.textContent).toContain("Saved");
  expect(view.querySelector(".document-tools")).toBeNull();
  await act(async () => {
    await router.navigate({ to: "/overview" });
    await router.navigate({ to: "/scratchpad" });
  });
  expect(
    view.querySelector('[aria-label="Scratchpad text"]')?.textContent,
  ).toContain("An unprocessed idea");
});

test("an old document URL opens the owned Scratchpad sheet", async () => {
  const { view, router } = await render(
    `/doc/${encodeURIComponent(SCRATCHPAD_ID)}`,
    "owned",
  );
  expect(router.state.location.pathname).toBe("/scratchpad");
  expect(
    view.querySelector('[aria-label="Scratchpad text"]')?.textContent,
  ).toContain("Private idea");
  expect(view.querySelector('[aria-label="Document text"]')).toBeNull();
});

test("an orphan reserved document is quarantined from Drafts and the direct route", async () => {
  const { view, storage } = await render(
    `/doc/${encodeURIComponent(SCRATCHPAD_ID)}`,
    "collision",
  );
  expect(view.querySelector('[aria-label="Scratchpad text"]')).toBeNull();
  expect(view.textContent).not.toContain("Private idea");
  expect(view.textContent).toContain("Existing prose was kept");
  expect(
    view.querySelector(".article-prose [role=alert] button")?.textContent,
  ).toBe("Try opening again");
  expect(view.querySelector("#sidebar-drafts")).toBeNull();
  expect(
    (await storage.documents.load(SCRATCHPAD_ID))._unsafeUnwrap().purpose,
  ).toBeUndefined();
});

for (const width of [400, 860, 1600]) {
  test(`Scratchpad shares one editor across panes at ${width}px`, async () => {
    const { workspace, view } = await render("/scratchpad", "owned", width);
    await act(async () => {
      workspace.commands.splitRight();
    });
    expect(
      workspace.tabs.get().panes.every((p) => p.active === SCRATCHPAD_TAB),
    ).toBe(true);
    expect(view.querySelectorAll('[contenteditable="true"]')).toHaveLength(1);
    const panes = view.querySelectorAll(".pane");
    expect(panes.length).toBe(width <= 860 ? 1 : 2);
    if (width > 860)
      expect(
        view.querySelector('[aria-label="Scratchpad mirror"]')?.textContent,
      ).toContain("Private idea");
  });
}

for (const destination of ["back", "direct"] as const) {
  test(`${destination} navigation releases the split Scratchpad editor before it moves panes`, async () => {
    const { storage, services, workspace, router, view } = await render(
      "/scratchpad",
      "owned",
      1400,
    );
    const { topic } = (
      await createTalk({ storage, model: () => null }).raise({
        title: "A saved discussion",
        scope: { kind: "world" },
        body: "A question",
        author: {
          kind: "model",
          profile: "Test",
          model: "test",
          session: null,
          requestId: null,
          trace: [],
        },
      })
    )._unsafeUnwrap();
    await act(async () => {
      workspace.commands.splitRight();
      await router.navigate({
        to: "/topic/$topicId",
        params: { topicId: topic.id },
      });
      await router.navigate({ to: "/scratchpad" });
    });
    const focusedPane = workspace.tabs.get().activePaneId;
    const field = view.querySelector<HTMLElement>(
      '[data-focused="true"] [contenteditable="true"]',
    );
    const editor = services.scratchpad.state.get().editor;
    if (!field || !editor) throw new Error("missing live Scratchpad");
    let releasedBeforeHandoff = false;
    field.addEventListener(
      "blur",
      () => {
        releasedBeforeHandoff =
          field.isConnected &&
          workspace.tabs.get().panes.find((pane) => pane.id === focusedPane)
            ?.active === SCRATCHPAD_TAB;
      },
      { once: true },
    );
    await act(async () => {
      editor.tf.select({ path: [0, 0], offset: 0 });
      field.focus();
      editor.tf.insertText("Kept edit. ");
    });
    expect(document.activeElement).toBe(field);
    await act(async () => {
      if (destination === "back") router.history.back();
      else
        await router.navigate({
          to: "/topic/$topicId",
          params: { topicId: topic.id },
        });
    });
    expect(releasedBeforeHandoff).toBe(true);
    expect(router.state.location.pathname).toBe(`/topic/${topic.id}`);
    expect(workspace.tabs.get().activePaneId).toBe(focusedPane);
    expect(
      workspace.tabs.get().panes.find((pane) => pane.id === focusedPane)
        ?.active,
    ).toBe(topicTab(topic.id));
    expect(
      view.querySelector('[aria-label="Scratchpad text"]')?.textContent,
    ).toContain("Kept edit. Private idea");
    await act(async () => workspace.flushAll());
    expect(
      JSON.stringify((await loadScratchpad(storage))._unsafeUnwrap()?.content),
    ).toContain("Kept edit. Private idea");
  });
}

const processProfile = {
  name: "agent",
  model: "configured-agent",
  kind: "generic" as const,
  baseUrl: "https://example.invalid",
  sampler: { max_tokens: 100 },
};
function configureAgent(
  services: Awaited<ReturnType<typeof createAppServices>>,
) {
  const catalog = services.models.providers.get();
  services.models.providers
    .save({
      providers: [
        {
          name: "test-provider",
          label: "Test",
          kind: "generic",
          baseUrl: processProfile.baseUrl,
          apiKey: "",
          proxied: false,
        },
      ],
      roles: {
        ...catalog.roles,
        agent: {
          name: processProfile.name,
          guidance: "",
          models: [
            {
              provider: "test-provider",
              model: processProfile.model,
              sampler: processProfile.sampler,
            },
          ],
        },
      },
    })
    ._unsafeUnwrap();
}
function button(view: ParentNode, text: string) {
  const found = [...view.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.textContent?.trim() === text,
  );
  if (!found) throw Error(`Missing button ${text}`);
  return found;
}
const TOOLS = /^(Process|Discuss) (selection|whole page)$/;
/** Opens the menu a tool's words are in, leaving it open. */
const openTool = async (view: ParentNode, name: "Process" | "Discuss") => {
  await act(() => {
    const trigger = button(view, name);
    trigger.focus();
    trigger.click();
  });
};
const inMenu = (text: string) => {
  const found = [
    ...document.querySelectorAll<HTMLButtonElement>(".menu .menu-item"),
  ].find((b) => b.textContent === text);
  if (!found) throw Error(`Missing ${text} in the menu`);
  return found;
};
const click = async (view: ParentNode, text: string) => {
  const tool = TOOLS.exec(text)?.[1];
  if (!tool) return act(() => button(view, text).click());
  await openTool(view, tool === "Process" ? "Process" : "Discuss");
  await act(() => inMenu(text).click());
};
async function until(check: () => boolean) {
  for (let i = 0; i < 100 && !check(); i++)
    await act(() => new Promise((r) => setTimeout(r, 5)));
  expect(check()).toBe(true);
}
const modelAnswer = () =>
  Response.json({
    choices: [
      {
        message: { role: "assistant", content: "Ready" },
        finish_reason: "stop",
      },
    ],
  });

for (const width of [320, 860, 1600]) {
  test(`Process keeps an exact selection after whole-page preview and toolbar focus at ${width}px`, async () => {
    const packets: string[] = [];
    const release = Promise.withResolvers<void>();
    const { services, workspace, view, storage } = await render(
      "/scratchpad",
      undefined,
      width,
      {
        fetch: async (_url, init) => {
          packets.push(String(init.body));
          await release.promise;
          return modelAnswer();
        },
      },
    );
    configureAgent(services);
    const editor = services.scratchpad.state.get().editor;
    if (!editor) throw Error("No editor");
    await act(async () => {
      editor.tf.select({ path: [0, 0], offset: 0 });
      editor.tf.insertText("OUTSIDE chosen");
    });
    await click(view, "Process whole page");
    expect(view.querySelector(".process-preview blockquote")?.textContent).toBe(
      "OUTSIDE chosen",
    );
    expect(packets).toHaveLength(0);
    await act(() =>
      view
        .querySelector(".process-preview")
        ?.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
        ),
    );
    expect(document.activeElement).toBe(button(view, "Process"));
    await act(async () => {
      editor.tf.select({
        anchor: { path: [0, 0], offset: 8 },
        focus: { path: [0, 0], offset: 14 },
      });
    });
    await act(async () => {
      button(view, "Process").focus();
      editor.tf.deselect();
    });
    await click(view, "Process selection");
    expect(view.querySelector(".process-preview blockquote")?.textContent).toBe(
      "chosen",
    );
    expect(view.querySelector(".process-preview")?.textContent).not.toContain(
      "OUTSIDE",
    );
    expect(document.activeElement?.textContent).toBe(
      "Look for story changes in this selection",
    );
    expect(view.querySelector(".process-preview")?.textContent).toContain(
      "configured-agent",
    );
    expect(preventDeparture(services, "leaving this world")).toContain(
      "Close the story review",
    );
    await click(view, "Send for review");
    await until(() => packets.length > 0);
    expect(preventDeparture(services, "leaving this world")).toContain(
      "still running",
    );
    expect(preventSwitch(services)).toContain("still running");
    await act(async () => {
      editor.tf.insertText(" LATER", { at: { path: [0, 0], offset: 14 } });
      await workspace.flushAll();
      view
        .querySelector<HTMLElement>('[aria-label="Scratchpad text"]')
        ?.focus();
    });
    const typing = document.activeElement;
    expect(preventDeparture(services, "leaving this world")).toContain(
      "still running",
    );
    await act(async () => {
      release.resolve();
    });
    await until(() => !services.processScratchpad.state.get().running);
    expect(document.activeElement).toBe(typing);
    expect(packets.join()).not.toContain("OUTSIDE");
    expect(packets.join()).not.toContain("LATER");
    const proposal = services.reviews.inventory.get().proposals[0];
    expect(proposal?.source.text).toBe("chosen");
    expect(JSON.stringify(proposal)).not.toContain("OUTSIDE");
    expect(
      JSON.stringify((await loadScratchpad(storage))._unsafeUnwrap()),
    ).toContain("OUTSIDE chosen LATER");
    expect(view.querySelector(".story-review")).toBeNull();
    await openTool(view, "Process");
    // The changes waiting come before another request.
    await act(() => inMenu("Review the changes waiting").click());
    await until(() => !!view.querySelector(".review-state"));
    await click(view, "Decline changes");
    await click(view, "Close review");
    // Writing since then has let the selection go.
    await openTool(view, "Process");
    expect(document.querySelector(".menu")?.textContent).toBe(
      "Process whole page",
    );
    expect(view.querySelector(".process-preview")).toBeNull();
    expect(packets).toHaveLength(1);
  });
}

test("readers and split mirrors expose no Process producer", async () => {
  const { view, workspace } = await render("/scratchpad", "owned");
  await act(() => workspace.commands.splitRight());
  expect(
    [...view.querySelectorAll("button")].filter(
      (b) => b.textContent === "Process",
    ),
  ).toHaveLength(1);
  await act(() => root?.unmount());
  container?.remove();
  const reader = await render("/scratchpad", "owned", 320, { reader: true });
  expect(reader.view.querySelector(".scratchpad-tool")).toBeNull();
});

test("a saved pending set reopens after reload without another model request", async () => {
  let requests = 0;
  const fetch: Fetch = async () => {
    requests++;
    return modelAnswer();
  };
  const first = await render("/scratchpad", "owned", 860, { fetch });
  configureAgent(first.services);
  await click(first.view, "Process whole page");
  await click(first.view, "Send for review");
  await until(() => !first.services.processScratchpad.state.get().running);
  await click(first.view, "Close review");
  await act(() => root?.unmount());
  container?.remove();
  const reopened = await render("/scratchpad", undefined, 320, {
    fetch,
    storage: first.storage,
  });
  await until(() => !reopened.services.reviews.inventory.get().loading);
  expect(requests).toBe(1);
  await openTool(reopened.view, "Process");
  await act(() => inMenu("Review the changes waiting").click());
  await until(
    () =>
      reopened.view.textContent?.includes("Saved and awaiting your decision") ??
      false,
  );
  expect(reopened.view.querySelector(".process-preview")).toBeNull();
  expect(requests).toBe(1);
  await click(reopened.view, "Decline changes");
  expect((await loadScratchpad(first.storage))._unsafeUnwrap()).not.toBeNull();
});

test("editing or leaving an unsubmitted preview invalidates its send", async () => {
  let requests = 0;
  const f = await render("/scratchpad", "owned", 320, {
    fetch: async () => {
      requests++;
      return modelAnswer();
    },
  });
  configureAgent(f.services);
  await click(f.view, "Process whole page");
  const editor = f.services.scratchpad.state.get().editor;
  if (!editor) throw Error("No editor");
  await act(async () =>
    editor.tf.insertText("new", { at: { path: [0, 0], offset: 0 } }),
  );
  await click(f.view, "Send for review");
  expect(requests).toBe(0);
  expect(f.view.textContent).toContain("Choose the text again before sending");
  await click(f.view, "Process whole page");
  await act(() => window.dispatchEvent(new Event("pagehide")));
  expect(f.view.querySelector(".process-preview")).toBeNull();
  expect(requests).toBe(0);
});

test("refusing a selection revokes a whole-page preview and its send control", async () => {
  let calls = 0;
  const { view, services } = await render("/scratchpad", "owned", 320, {
    fetch: async () => {
      calls++;
      return modelAnswer();
    },
  });
  configureAgent(services);
  await click(view, "Process whole page");
  const send = button(view, "Send for review");
  const editor = services.scratchpad.state.get().editor;
  if (!editor) throw Error("No editor");
  await act(async () =>
    editor.tf.select({
      anchor: { path: [0, 0], offset: 0 },
      focus: { path: [0, 0], offset: 7 },
    }),
  );
  await openTool(view, "Process");
  const choice = inMenu("Process selection");
  // The words are let go while the menu is open.
  await act(async () => editor.tf.select({ path: [0, 0], offset: 0 }));
  await act(() => choice.click());
  expect(view.textContent).toContain("Select the words again");
  expect(view.querySelector(".process-preview")).toBeNull();
  await act(() => send.click());
  expect(calls).toBe(0);
  expect(preventSwitch(services)).toBeNull();
});

for (const decision of [null, "Decline changes", "Accept all changes"]) {
  test(`closed Process reviews stay closed on return (${decision ?? "pending"})`, async () => {
    const { view, services, router } = await render(
      "/scratchpad",
      "owned",
      860,
      { fetch: async () => modelAnswer() },
    );
    configureAgent(services);
    await click(view, "Process whole page");
    await click(view, "Send for review");
    await until(() => !!view.querySelector(".review-state"));
    if (decision) {
      await click(view, decision);
      await until(() => !!view.querySelector(".review-outcome"));
    }
    await click(view, "Close review");
    await act(async () => {
      await router.navigate({ to: "/overview" });
    });
    await act(async () => {
      await router.navigate({ to: "/scratchpad" });
    });
    await until(() => !!view.querySelector(".scratchpad-tool"));
    expect(view.querySelector(".story-review")).toBeNull();
    expect(view.textContent).not.toContain("Ready to review");
    expect(preventSwitch(services)).toBeNull();
    expect(preventDeparture(services, "leaving this world")).toBeNull();
    expect(view.querySelector(".review-list button")).not.toBeNull();
  });
}

test("Process completion leaves keyboard focus on Discuss", async () => {
  const reply = Promise.withResolvers<Response>();
  const { view, services } = await render("/scratchpad", "owned", 320, {
    fetch: () => reply.promise,
  });
  configureAgent(services);
  await click(view, "Process whole page");
  await click(view, "Send for review");
  const discuss = button(view, "Discuss");
  await act(() => discuss.focus());
  await act(async () => {
    reply.resolve(modelAnswer());
  });
  await until(() => !!view.querySelector(".review-list button"));
  await until(() => !services.processScratchpad.state.get().running);
  expect(document.activeElement).toBe(discuss);
  expect(view.querySelector(".story-review")).toBeNull();
  expect(preventSwitch(services)).toBeNull();
});

test("typing immediately after returning to a Process selection preserves the passage", async () => {
  const { services, view, workspace, storage } = await render(
    "/scratchpad",
    "owned",
  );
  const editor = services.scratchpad.state.get().editor;
  const field = view.querySelector<HTMLElement>(
    '[aria-label="Scratchpad text"]',
  );
  const text = field?.querySelector("[data-slate-string]")?.firstChild;
  if (!editor || !field || !text) throw Error("No editable pad");
  await act(async () => {
    editor.tf.select({
      anchor: { path: [0, 0], offset: 7 },
      focus: { path: [0, 0], offset: 0 },
    });
  });
  await act(async () => {
    field.focus();
    document.getSelection()?.collapse(text, 12);
    // The browser has moved its caret but Slate still holds the old range.
    const event = new InputEvent("beforeinput", {
      bubbles: true,
      cancelable: true,
      inputType: "insertText",
      data: " after",
    });
    field.dispatchEvent(event);
    // happy-dom has no native Slate input handler. Inspect the selection
    // synchronously before emulating the two edits.
    expect(editor.selection?.anchor.offset).toBe(12);
    expect(editor.selection?.focus.offset).toBe(12);
    editor.tf.insertText(" after");
    editor.tf.insertText(" still typing");
    await workspace.flushAll();
  });
  expect(
    JSON.stringify((await loadScratchpad(storage))._unsafeUnwrap()),
  ).toContain("Private idea after still typing");
});

test("an arrow immediately after Home uses the current browser caret", async () => {
  const { services, view } = await render("/scratchpad", "owned");
  const editor = services.scratchpad.state.get().editor;
  const field = view.querySelector<HTMLElement>(
    '[aria-label="Scratchpad text"]',
  );
  const text = field?.querySelector("[data-slate-string]")?.firstChild;
  if (!editor || !field || !text) throw Error("No editable pad");
  await act(async () => {
    field.focus();
    editor.tf.select({ path: [0, 0], offset: 9 });
    document.getSelection()?.collapse(text, 0);
    let start: number | undefined;
    // Read the position at the start of the bubble phase, before Slate
    // handles the arrow in React's delegated keydown handler.
    field.addEventListener(
      "keydown",
      () => {
        start = editor.selection?.focus.offset;
      },
      { once: true },
    );
    field.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowRight",
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(start).toBe(0);
  });
});

for (const width of [320, 860, 1600]) {
  test(`Scratchpad discussion previews a fresh selection after a whole-page thread and shares its draft across panes at ${width}px`, async () => {
    const packets: string[] = [];
    let hold: Promise<void> | undefined;
    const fetch: Fetch = async (_url, init) => {
      packets.push(String(init.body));
      if (hold) await hold;
      return new Response(
        `data: ${JSON.stringify({ choices: [{ delta: { role: "assistant", content: "Ready" }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
        { headers: { "Content-Type": "text/event-stream" } },
      );
    };
    const f = await render("/scratchpad", undefined, width, { fetch });
    await act(() => configureAgent(f.services));
    const editor = f.services.scratchpad.state.get().editor;
    if (!editor) throw Error("No editor");
    await act(async () => {
      editor.tf.insertText("OUTSIDE chosen", {
        at: { path: [0, 0], offset: 0 },
      });
      await f.workspace.flushAll();
    });
    await click(f.view, "Discuss whole page");
    await until(() => f.services.talk.composers.get().has("scratchpad"));
    const whole = f.services.talk.composers.get().get("scratchpad");
    if (!whole) throw Error("No whole-page draft");
    expect(f.view.querySelector(".topic-sheet blockquote")?.textContent).toBe(
      "OUTSIDE chosen",
    );
    expect(f.view.querySelector(".topic-sheet")?.textContent).toContain(
      "no earlier conversation",
    );
    expect(f.view.querySelector(".topic-sheet")?.textContent).toContain(
      "configured-agent",
    );
    await act(async () =>
      f.services.talk.setUnsent(whole, { text: "Read all" }),
    );
    await click(f.view, "Send");
    await until(
      () => f.services.talk.views.get().get(whole)?.topic.messages === 2,
    );
    await act(async () => f.router.navigate({ to: "/scratchpad" }));
    await act(async () => {
      editor.tf.select({
        anchor: { path: [0, 0], offset: 8 },
        focus: { path: [0, 0], offset: 14 },
      });
    });
    await act(async () => {
      button(f.view, "Discuss").focus();
      editor.tf.deselect();
    });
    await click(f.view, "Discuss selection");
    const selected = f.services.talk.composers.get().get("scratchpad");
    if (!selected) throw Error("No selected draft");
    expect(selected).not.toBe(whole);
    await click(f.view, "Context");
    await until(
      () => f.services.talk.nextTurns.get().get(selected)?.kind === "ready",
    );
    expect(f.view.querySelector(".topic-sheet blockquote")?.textContent).toBe(
      "chosen",
    );
    expect(f.view.querySelector(".topic-sheet")?.textContent).not.toContain(
      "OUTSIDE",
    );
    await click(f.view, "Context");
    expect(f.services.talk.nextTurns.get().get(selected)).toMatchObject({
      base: { history: [] },
    });
    await act(async () =>
      f.services.talk.setUnsent(selected, { text: "Read selection" }),
    );
    expect(preventSwitch(f.services)).toContain("unsent");
    // Another pane cannot silently replace this unsent choice.
    await act(async () => {
      const kept = f.services.talk.anchor({
        kind: "scratchpad",
        choice: "whole-page",
        excerpt: "OTHER CHOICE",
      });
      expect(kept).toBe(selected);
    });
    expect(f.services.talk.drafts.get().get(selected)).toMatchObject({
      excerpt: "chosen",
    });
    expect(f.view.textContent).toContain("unfinished discussion");
    const release = Promise.withResolvers<void>();
    hold = release.promise;
    const composer =
      f.view.querySelector<HTMLTextAreaElement>(".composer textarea");
    if (!composer) throw Error("Missing composer");
    await act(async () =>
      composer.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          ctrlKey: true,
          bubbles: true,
        }),
      ),
    );
    await until(() => packets.length === 2);
    expect(preventSwitch(f.services)).toContain("Finish or stop generation");
    await act(async () => {
      editor.tf.insertText(" NEW PRIVATE WRITING", {
        at: { path: [0, 0], offset: 14 },
      });
      await f.workspace.flushAll();
      await f.services.talk.rename(selected, "Renamed after send");
    });
    await act(async () => {
      release.resolve();
    });
    await until(() => !f.services.talk.running.get().has(selected));
    expect(packets[1]).toContain("chosen");
    expect(packets[1]).not.toContain("OUTSIDE");
    expect(packets[1]).not.toContain("NEW PRIVATE WRITING");
    expect(f.services.talk.views.get().get(selected)?.topic.title).toBe(
      "Renamed after send",
    );
    expect(
      f.workspace.tabs
        .get()
        .panes.flatMap((p) => p.open)
        .some((t) => t.includes(selected)),
    ).toBe(true);
    hold = undefined;
    await act(() => root?.unmount());
    container?.remove();
    const reopened = await render(`/topic/${selected}`, undefined, width, {
      storage: f.storage,
      fetch,
    });
    await until(() => reopened.services.talk.views.get().has(selected));
    // The saved conversation is local, even without a model on this device.
    expect(
      reopened.view.querySelector(".scratchpad-history pre")?.textContent,
    ).toContain("Read selection");
    await act(() => configureAgent(reopened.services));
    expect(packets).toHaveLength(2);
    expect(
      reopened.view.querySelector(".topic-sheet blockquote")?.textContent,
    ).toBe("chosen");
    expect(
      reopened.view.querySelector<HTMLInputElement>(".topic-title-row input")
        ?.value,
    ).toBe("Renamed after send");
    const history = [...reopened.view.querySelectorAll("details")].find(
      (d) =>
        d.querySelector("summary")?.textContent ===
        "History accompanying sends",
    );
    expect(history?.textContent).toContain("Read selection");
    expect(history?.textContent).toContain("Ready");
    expect(history?.textContent).not.toContain("Read all");
    await act(async () =>
      reopened.services.talk.setUnsent(selected, { text: "Continue" }),
    );
    await click(reopened.view, "Send");
    await until(() => !reopened.services.talk.running.get().has(selected));
    const messages = JSON.parse(
      history?.querySelector("pre")?.textContent ?? "null",
    );
    const sent = JSON.parse(packets[2] ?? "{}").messages;
    expect(messages).toEqual([
      ...sent.filter((m: { role: string }) => m.role !== "system"),
      { role: "assistant", content: "Ready" },
    ]);
    expect(history?.textContent).toContain("Continue");
    expect(packets[2]).toContain("chosen");
    expect(packets[2]).not.toContain("OUTSIDE");
    expect(packets[2]).not.toContain("NEW PRIVATE WRITING");
  });
}

test("an excerpt needs no model to show history and never flushes unrelated writing", async () => {
  const { services, view, storage, workspace } = await render(
    "/scratchpad",
    "owned",
    320,
    {
      fetch: async () =>
        new Response(
          'data: {"choices":[{"delta":{"role":"assistant","content":"A reply"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
          { headers: { "Content-Type": "text/event-stream" } },
        ),
    },
  );
  let flushes = 0;
  workspace.track({
    hasUnsavedChanges: () => true,
    flush: async () => {
      flushes++;
    },
  });
  await click(view, "Discuss whole page");
  const id = services.talk.composers.get().get("scratchpad");
  if (!id) throw Error("Missing draft");
  expect(view.querySelector(".scratchpad-history pre")?.textContent).toBe("[]");
  await act(() => configureAgent(services));
  await click(view, "Context");
  await until(() => services.talk.nextTurns.get().get(id)?.kind === "ready");
  await act(async () => services.talk.setUnsent(id, { text: "My question" }));
  await click(view, "Send");
  await until(() => !services.talk.running.get().has(id));
  expect(flushes).toBe(0);
  expect(view.querySelector(".scratchpad-history pre")?.textContent).toContain(
    "A reply",
  );
  await act(() => root?.unmount());
  container?.remove();
  const reader = await render(`/topic/${id}`, undefined, 320, {
    reader: true,
    storage,
  });
  await until(() => reader.services.talk.views.get().has(id));
  const history = reader.view.querySelector(".scratchpad-history pre");
  expect(history?.textContent).toContain("My question");
  expect(history?.textContent).toContain("A reply");
  expect(button(reader.view, "Send").disabled).toBe(true);
});

test("a Scratchpad discussion URL opens a list without manufacturing a disclosure, including for readers", async () => {
  const f = await render("/talk?about=scratchpad", "owned", 320);
  expect(f.view.textContent).toContain("A link grants no access");
  expect(f.services.talk.composers.get().size).toBe(0);
  expect(f.view.querySelector(".composer")).toBeNull();
  expect(f.view.textContent).not.toContain("Private idea");
  await act(() => root?.unmount());
  container?.remove();
  const reader = await render("/scratchpad", "owned", 860, { reader: true });
  expect(reader.view.querySelector(".scratchpad-tool")).toBeNull();
});
