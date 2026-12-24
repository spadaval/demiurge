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

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  viewport(1024);
});

async function render(
  initial = "/scratchpad",
  content?: "owned" | "collision",
  width = 1600,
  options: { fetch?: Fetch; reader?: boolean; storage?: StorageAdapter } = {},
) {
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

for (const destination of ["back", "direct"] as const) {
  test(`${destination} navigation keeps an edit made while the Scratchpad had focus`, async () => {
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
      await router.navigate({
        to: "/topic/$topicId",
        params: { topicId: topic.id },
      });
      await router.navigate({ to: "/scratchpad" });
    });
    const field = view.querySelector<HTMLElement>(
      '.pane [contenteditable="true"]',
    );
    const editor = services.scratchpad.state.get().editor;
    if (!field || !editor) throw new Error("missing live Scratchpad");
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
    expect(router.state.location.pathname).toBe(`/topic/${topic.id}`);
    expect(workspace.tabs.get().active).toBe(topicTab(topic.id));
    await act(() => router.navigate({ to: "/scratchpad" }));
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
/** One new person, and once it has its answer, nothing more. */
const modelAnswer = (body: unknown) => {
  const done = String(body).includes('"role":"tool"');
  return Response.json({
    choices: [
      {
        message: {
          role: "assistant",
          content: done ? "Ready" : "",
          ...(done
            ? {}
            : {
                tool_calls: [
                  {
                    id: "ada",
                    type: "function",
                    function: {
                      name: "addActor",
                      arguments: JSON.stringify({
                        id: "ada",
                        name: "Ada",
                        kind: "person",
                        notes: "Keeps the lamp.",
                      }),
                    },
                  },
                ],
              }),
        },
        finish_reason: done ? "stop" : "tool_calls",
      },
    ],
  });
};
const dialog = () =>
  document.querySelector<HTMLDialogElement>("dialog[open]") ?? null;
/** What the line at the page's foot says. */
const foot = (view: ParentNode) =>
  view.querySelector(".scratchpad-foot")?.textContent ?? "";
const send = async () => {
  const ask = document.querySelector(".process-ask");
  if (!ask) throw Error("Nothing asks to be sent");
  await act(async () => button(ask, "Process").click());
};
/** Opens the review that waits, from the Process menu. */
const review = async (view: ParentNode) => {
  await openTool(view, "Process");
  await act(() => inMenu("Review the changes waiting").click());
  await until(() => !!view.querySelector(".review-row"));
};
const decline = async (view: ParentNode) => {
  const menu = view.querySelector<HTMLButtonElement>(
    "[aria-label='Review actions']",
  );
  await act(async () => menu?.click());
  await act(async () => inMenu("Decline").click());
  await until(() => !view.querySelector(".review-dock"));
};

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
          return modelAnswer(init.body);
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
    expect(dialog()?.querySelector("blockquote")?.textContent).toBe(
      "OUTSIDE chosen",
    );
    expect(dialog()?.textContent).toContain(
      "which can also read this world’s records, such as its people, places, facts and events. The rest of your Scratchpad and the text of your scenes and articles are not sent.",
    );
    expect(packets).toHaveLength(0);
    await act(() =>
      dialog()?.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    expect(dialog()).toBeNull();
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
    expect(dialog()?.querySelector("blockquote")?.textContent).toBe("chosen");
    expect(dialog()?.textContent).not.toContain("OUTSIDE");
    expect(dialog()?.querySelector("h2")?.textContent).toBe(
      "Process this selection",
    );
    expect(dialog()?.textContent).toContain("configured-agent");
    expect(preventDeparture(services, "leaving this world")).toContain(
      "Close the story review",
    );
    await send();
    await until(() => packets.length > 0);
    expect(foot(view)).toContain("You can keep writing.");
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
    expect(foot(view)).toContain("1 new record is ready to look over.");
    expect(view.querySelector(".review-dock")).toBeNull();
    // The changes waiting come before another request.
    await review(view);
    expect(foot(view)).toBe("");
    await decline(view);
    // Writing since then has let the selection go.
    await openTool(view, "Process");
    expect(document.querySelector(".menu")?.textContent).toBe(
      "Process whole page",
    );
    expect(dialog()).toBeNull();
    expect(packets).toHaveLength(2);
  });
}

test("readers see no Process producer", async () => {
  const { view } = await render("/scratchpad", "owned");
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
  const fetch: Fetch = async (_url, init) => {
    requests++;
    return modelAnswer(init.body);
  };
  const first = await render("/scratchpad", "owned", 860, { fetch });
  configureAgent(first.services);
  await click(first.view, "Process whole page");
  await send();
  await until(() => !first.services.processScratchpad.state.get().running);
  await act(() => root?.unmount());
  container?.remove();
  const reopened = await render("/scratchpad", undefined, 320, {
    fetch,
    storage: first.storage,
  });
  await until(() => !reopened.services.reviews.inventory.get().loading);
  expect(requests).toBe(2);
  // The notice was that tab's. The dot and the menu are what is left.
  expect(foot(reopened.view)).toBe("");
  await until(() => !!reopened.view.querySelector(".waiting-dot"));
  await review(reopened.view);
  expect(dialog()).toBeNull();
  expect(requests).toBe(2);
  await decline(reopened.view);
  expect((await loadScratchpad(first.storage))._unsafeUnwrap()).not.toBeNull();
});

test("editing or leaving an unsubmitted preview invalidates its send", async () => {
  let requests = 0;
  const f = await render("/scratchpad", "owned", 320, {
    fetch: async (_url, init) => {
      requests++;
      return modelAnswer(init.body);
    },
  });
  configureAgent(f.services);
  await click(f.view, "Process whole page");
  const editor = f.services.scratchpad.state.get().editor;
  if (!editor) throw Error("No editor");
  await act(async () =>
    editor.tf.insertText("new", { at: { path: [0, 0], offset: 0 } }),
  );
  await send();
  expect(requests).toBe(0);
  expect(foot(f.view)).toContain("Nothing was sent. Choose Process again.");
  await click(f.view, "Process whole page");
  await act(() => window.dispatchEvent(new Event("pagehide")));
  expect(dialog()).toBeNull();
  expect(requests).toBe(0);
});

test("a selection let go while the menu is open asks for it again, in the notice at the foot", async () => {
  let calls = 0;
  const { view, services } = await render("/scratchpad", "owned", 320, {
    fetch: async (_url, init) => {
      calls++;
      return modelAnswer(init.body);
    },
  });
  configureAgent(services);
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
  await act(async () => editor.tf.select({ path: [0, 0], offset: 0 }));
  await act(() => choice.click());
  expect(foot(view)).toContain("Select the words again");
  expect(dialog()).toBeNull();
  expect(calls).toBe(0);
  expect(preventSwitch(services)).toBeNull();
  // Discuss speaks from the same place.
  await click(view, "Dismiss");
  expect(foot(view)).toBe("");
  await act(async () =>
    editor.tf.select({
      anchor: { path: [0, 0], offset: 0 },
      focus: { path: [0, 0], offset: 7 },
    }),
  );
  await openTool(view, "Discuss");
  const discuss = inMenu("Discuss selection");
  await act(async () => editor.tf.select({ path: [0, 0], offset: 0 }));
  await act(() => discuss.click());
  expect(foot(view)).toContain("then choose Discuss selection");
});

for (const decision of ["none", "decline", "add"]) {
  test(`a closed review stays closed on return (${decision})`, async () => {
    const { view, services, router } = await render(
      "/scratchpad",
      "owned",
      860,
      { fetch: async (_url, init) => modelAnswer(init.body) },
    );
    configureAgent(services);
    await click(view, "Process whole page");
    await send();
    await until(() => foot(view).includes("ready to look over"));
    await click(view, "Review");
    await until(() => !!view.querySelector(".review-row"));
    if (decision === "decline") await decline(view);
    else {
      if (decision === "add") {
        await click(view, "Add 1 to the world");
        await until(() => !!view.querySelector(".run-change"));
      }
      await act(async () =>
        view
          .querySelector<HTMLButtonElement>("[aria-label='Close review']")
          ?.click(),
      );
    }
    await act(async () => {
      await router.navigate({ to: "/overview" });
    });
    await act(async () => {
      await router.navigate({ to: "/scratchpad" });
    });
    await until(() => !!view.querySelector(".scratchpad-tool"));
    expect(view.querySelector(".review-dock")).toBeNull();
    expect(foot(view)).not.toContain("ready to look over");
    expect(preventSwitch(services)).toBeNull();
    expect(preventDeparture(services, "leaving this world")).toBeNull();
    expect(view.querySelector(".waiting-dot") !== null).toBe(
      decision === "none",
    );
  });
}

test("Process completion leaves keyboard focus on Discuss", async () => {
  const reply = Promise.withResolvers<Response>();
  const { view, services } = await render("/scratchpad", "owned", 320, {
    fetch: async (_url, init) =>
      String(init.body).includes('"role":"tool"')
        ? modelAnswer(init.body)
        : reply.promise,
  });
  configureAgent(services);
  await click(view, "Process whole page");
  await send();
  const discuss = button(view, "Discuss");
  await act(() => discuss.focus());
  await act(async () => {
    reply.resolve(modelAnswer(null));
  });
  await until(() => foot(view).includes("ready to look over"));
  expect(document.activeElement).toBe(discuss);
  expect(view.querySelector(".review-dock")).toBeNull();
  expect(preventSwitch(services)).toBeNull();
});

test("a failure is said plainly with the model's words under Details, and Try again sends the same words from the writing", async () => {
  const bodies: string[] = [];
  let busy = true;
  const { view, services } = await render("/scratchpad", "owned", 860, {
    fetch: async (_url, init) => {
      bodies.push(String(init.body));
      return busy
        ? Response.json(
            { error: { message: "Overloaded, code 77" } },
            { status: 503 },
          )
        : modelAnswer(init.body);
    },
  });
  configureAgent(services);
  const editor = services.scratchpad.state.get().editor;
  if (!editor) throw Error("No editor");
  await act(async () =>
    editor.tf.select({
      anchor: { path: [0, 0], offset: 0 },
      focus: { path: [0, 0], offset: 7 },
    }),
  );
  await click(view, "Process selection");
  await send();
  const failed = () => view.querySelector(".scratchpad-foot .notice-error");
  await until(() => failed() !== null);
  expect(failed()?.querySelector("p")?.textContent).toBe(
    "The model didn’t answer. Nothing was added to the world.",
  );
  expect(failed()?.querySelector("details")?.textContent).toContain(
    "Overloaded, code 77",
  );
  expect(view.querySelector(".waiting-dot")).toBeNull();
  // Writing goes on, before the chosen words and in another place.
  const field = view.querySelector<HTMLElement>(
    '[aria-label="Scratchpad text"]',
  );
  await act(async () => {
    editor.tf.select({ path: [0, 0], offset: 0 });
    editor.tf.insertText("Later: ");
    field?.focus();
  });
  busy = false;
  const again = button(view, "Try again");
  const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
  await act(async () => {
    again.dispatchEvent(down);
    again.click();
  });
  // A press there never takes the caret out of the writing.
  expect(down.defaultPrevented).toBe(true);
  expect(dialog()).toBeNull();
  await until(() => foot(view).includes("ready to look over"));
  expect(document.activeElement).toBe(field);
  expect(bodies[1]).toBe(bodies[0] ?? "");
  expect(bodies[1]).toContain("Private");
  expect(bodies.join()).not.toContain("Later");
});

test("Try again asks for the words again once they have changed", async () => {
  let requests = 0;
  const { view, services } = await render("/scratchpad", "owned", 860, {
    fetch: async () => {
      requests++;
      return new Response("Busy", { status: 503 });
    },
  });
  configureAgent(services);
  const editor = services.scratchpad.state.get().editor;
  if (!editor) throw Error("No editor");
  await click(view, "Process whole page");
  await send();
  await until(() => foot(view).includes("didn’t answer"));
  await act(async () =>
    editor.tf.insertText("new", { at: { path: [0, 0], offset: 0 } }),
  );
  await click(view, "Try again");
  expect(foot(view)).toContain("has changed since");
  expect(view.querySelector(".scratchpad-foot .notice-error")).toBeNull();
  expect(requests).toBe(1);
});

test("Stop from the notice with the keyboard ends the run quietly and returns to the writing", async () => {
  const { view, services } = await render("/scratchpad", "owned", 860, {
    fetch: (_url, init) =>
      new Promise((_, reject) => {
        init.signal?.addEventListener("abort", () =>
          reject(new DOMException("Stopped", "AbortError")),
        );
      }),
  });
  configureAgent(services);
  await click(view, "Process whole page");
  await send();
  await until(() => foot(view).includes("keep writing"));
  await act(async () => {
    const stop = button(view, "Stop");
    stop.focus();
    stop.click();
  });
  await until(() => !services.processScratchpad.state.get().running);
  expect(foot(view)).toBe("");
  expect(view.querySelector(".waiting-dot")).toBeNull();
  expect(document.activeElement).toBe(
    view.querySelector('[aria-label="Scratchpad text"]'),
  );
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
  test(`Scratchpad discussion previews a fresh selection after a whole-page thread and keeps its draft at ${width}px`, async () => {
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
    expect(f.workspace.tabs.get().open.some((t) => t.includes(selected))).toBe(
      true,
    );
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
      reopened.view.querySelector<HTMLTextAreaElement>(".topic-title-field")
        ?.value,
    ).toBe("Renamed after send");
    const history = [...reopened.view.querySelectorAll("details")].find(
      (d) => d.querySelector("summary")?.textContent === "What was said before",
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
