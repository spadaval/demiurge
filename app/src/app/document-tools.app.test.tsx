/**
 * The writing page's tools in the running app: one open at a time beside the
 * prose, the request and the tools taking each other's place, and what the
 * selection toolbar opens. A scene's beats are in beats.app.test.tsx, and
 * what a rewrite replaced is in earlier-versions.app.test.tsx.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync, okAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { BackendProfile } from "~/llm/types";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { pickMenu } from "~/test/menu";
import { createStorageConnection } from "~/workspace/connection";
import type { KeyValueStore } from "~/workspace/tabs";
import { createWorkspace, type Workspace } from "~/workspace/workspace";
import { AppProviders, type AppServices } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
import { OVERVIEW_TAB } from "./tab-routes";
import { updateWriting, writingSlot } from "./writing-work";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const PROFILE: BackendProfile = {
  name: "Stub",
  kind: "generic",
  baseUrl: "http://model.invalid/v1",
  model: "stub-model",
  sampler: {},
};

let root: Root | undefined;
let container: HTMLElement;
let storage: StorageAdapter;
let workspace: Workspace;
let services: AppServices;
/** Requests that reached the model. */
let sent = 0;

beforeEach(async () => {
  sent = 0;
  storage = createMemoryStorage();
  (
    await storage.documents.save({
      id: "doc1",
      title: "The Mill",
      content: [
        {
          type: "p",
          id: "p1",
          children: [{ text: "Mara crossed the flats." }],
        },
        { type: "p", id: "p2", children: [{ text: "Night fell." }] },
      ],
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  const data = new Map([
    ["worldcrafter:w1:backend-profile", JSON.stringify(PROFILE)],
  ]);
  const keyValue: KeyValueStore = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
  workspace = createWorkspace({
    worldId: "w1",
    connection: createStorageConnection(storage, () => okAsync(storage)),
    tabStore: keyValue,
    readOnly: false,
    saveDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  services = await createAppServices({
    workspace,
    keyValue,
    layerSource: createLayerSource(),
    environment: {
      role: "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: null,
    },
    fetch: (async () => {
      sent++;
      return new Response("no", { status: 500 });
    }) as unknown as typeof fetch,
  });
  const router = createAppRouter(
    workspace,
    createMemoryHistory({ initialEntries: ["/doc/doc1"] }),
  );
  container = document.createElement("div");
  document.body.append(container);
  const target = createRoot(container);
  root = target;
  await act(async () =>
    target.render(
      <AppProviders services={services}>
        <RouterProvider router={router} />
      </AppProviders>,
    ),
  );
  await until(() => query(".prose") !== null, "the prose");
});

afterEach(() => {
  act(() => root?.unmount());
  container.remove();
});

const query = <E extends Element = HTMLElement>(selector: string) =>
  container.querySelector<E>(selector);

async function until(condition: () => boolean, what: string) {
  for (let i = 0; i < 400 && !condition(); i++)
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  if (!condition()) throw new Error(`timed out waiting for ${what}`);
}

/** The button read out as `name`, inside `scope`. */
const button = (name: string, scope = "") => {
  const found = [
    ...container.querySelectorAll<HTMLButtonElement>(`${scope} button`),
  ].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name);
  if (!found) throw new Error(`No ${name} button`);
  return found;
};
const click = (name: string, scope?: string) =>
  act(async () => button(name, scope).click());
const press = (target: Element | null, init: KeyboardEventInit) =>
  act(async () => {
    target?.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    );
  });

/** The tool that is shown, by its key; its button, if it has one, says so. */
const openTool = () => {
  const shown = [
    ...container.querySelectorAll<HTMLElement>(".document-tool"),
  ].filter((panel) => !panel.hidden);
  expect(shown.length).toBeLessThan(2);
  const id = shown[0]?.id ?? null;
  for (const open of container.querySelectorAll(
    '.document-toolbar [aria-expanded="true"]',
  ))
    expect(open.getAttribute("aria-controls")).toBe(id);
  return id === null ? null : (/[a-z]+$/.exec(id)?.[0] ?? "");
};
const tools = (...names: string[]) =>
  expect(
    [...container.querySelectorAll(".document-ways button")].map(
      (b) => b.getAttribute("aria-label") ?? b.textContent,
    ),
  ).toEqual([...names, "Simulate", "History"]);
const session = () => {
  const found = workspace.session("doc1");
  if (!found) throw new Error("the document isn't open");
  return found;
};
/** Selects "crossed". */
const selectWord = () =>
  act(async () =>
    session().editor.tf.select({
      anchor: { path: [0, 0], offset: 5 },
      focus: { path: [0, 0], offset: 12 },
    }),
  );

test("one tool is open at a time, off the scrolling page, and Escape or its button closes it", async () => {
  expect(openTool()).toBeNull();
  await click("Check scene", ".document-toolbar");
  expect(openTool()).toBe("bookkeeping");
  // On the frame around the page, so it can't take room from the prose.
  expect(query(".page .document-tools")).toBeNull();
  expect(query(".page-frame > .document-tools")).not.toBeNull();

  await click("Details", ".document-toolbar");
  expect(openTool()).toBe("links");
  await press(query(".sources"), { key: "Escape" });
  expect(openTool()).toBeNull();
  expect(document.activeElement).toBe(button("Details", ".document-toolbar"));

  await click("Details", ".document-toolbar");
  await click("Close");
  expect(openTool()).toBeNull();
});

test("Write is in the bar only while it holds work", async () => {
  tools("Check scene", "Details");
  await act(async () => services.documentWork.open("doc1", "writing"));
  expect(openTool()).toBe("writing");
  tools("Check scene", "Details");
  await typeIn(".writing-body textarea", "Colder");
  await press(query(".prose"), { key: "Escape" });
  expect(openTool()).toBeNull();
  tools("Write · Pending", "Check scene", "Details");

  // Neither another tool nor leaving the page takes it.
  await click("Details", ".document-toolbar");
  await leaveAndReturn("Write");
  expect(openTool()).toBe("writing");
  const direction = query<HTMLTextAreaElement>(".writing-body textarea");
  await until(() => document.activeElement === direction, "the caret in it");
  expect(direction?.value).toBe("Colder");
  await click("Discard writing work");
  await click("Close");
  tools("Check scene", "Details");
});

test("Escape closes the tools from the prose or from nowhere, and leaves the caret where it is", async () => {
  await click("Check scene", ".document-toolbar");
  const prose = query(".prose");
  await act(async () => prose?.focus());
  await press(prose, { key: "Escape" });
  expect(openTool()).toBeNull();
  expect(document.activeElement).toBe(prose);

  await click("Check scene", ".document-toolbar");
  await act(async () => prose?.blur());
  expect(document.activeElement).toBe(document.body);
  await press(document.body, { key: "Escape" });
  expect(openTool()).toBeNull();
  expect(document.activeElement).toBe(
    button("Check scene", ".document-toolbar"),
  );
});

test("Escape puts a typed title back before it closes the tools", async () => {
  await click("Check scene", ".document-toolbar");
  const title = query<HTMLTextAreaElement>(".title-field");
  if (!title) throw new Error("no title");
  const stored = title.value;
  await act(async () => title.focus());
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )?.set?.call(title, "Another name");
    title.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await press(title, { key: "Escape" });
  expect(title.value).toBe(stored);
  expect(openTool()).toBe("bookkeeping");
  await press(title, { key: "Escape" });
  expect(openTool()).toBeNull();
});

test("closing the request gives the prose the focus", async () => {
  await act(async () => services.generation.openRequest("doc1"));
  await until(() => query(".request-slip") !== null, "the request");
  await act(async () => query(".request-slip-close")?.focus());
  await click("Close", ".request-slip");
  expect(query(".request-slip")).toBeNull();
  expect(document.activeElement).toBe(query(".prose"));
});

test("a request takes the tool's place, and the shortcut shows a covered request before it sends it", async () => {
  await click("Check scene", ".document-toolbar");
  await act(async () => services.generation.openRequest("doc1"));
  await until(() => query(".request-slip") !== null, "the request");
  expect(openTool()).toBeNull();

  await click("Details", ".document-toolbar");
  expect(openTool()).toBe("links");
  const shortcut = { key: "Enter", ctrlKey: true };
  await press(query(".prose"), shortcut);
  expect(openTool()).toBeNull();
  expect(query(".request-slip")).not.toBeNull();
  expect(sent).toBe(0);

  await press(query(".prose"), shortcut);
  await until(() => sent === 1, "the request to be sent");
});

test("the selection toolbar opens the tool for the words selected, then gets out of the way", async () => {
  const toolbar = () => query(".selection-toolbar");
  expect(toolbar()).toBeNull();
  await selectWord();
  // Nothing here is a scene, so there is nothing to discuss.
  expect(
    [...(toolbar()?.querySelectorAll("button") ?? [])].map(
      (b) => b.textContent,
    ),
  ).toEqual(["Rewrite", "Beat", "Cite"]);

  await click("Rewrite", ".selection-toolbar");
  expect(openTool()).toBe("writing");
  expect(query<HTMLSelectElement>(".writing-body select")?.value).toBe(
    "Rewrite",
  );
  expect(query(".writing-quote")?.textContent).toContain("crossed");
  expect(toolbar()).toBeNull();

  // Other words bring it back.
  await act(async () =>
    session().editor.tf.select({
      anchor: { path: [1, 0], offset: 0 },
      focus: { path: [1, 0], offset: 5 },
    }),
  );
  await click("Cite", ".selection-toolbar");
  expect(openTool()).toBe("links");
  expect(query(".sources form .excerpt")?.textContent).toContain("Night");
});

const typeIn = (selector: string, text: string) =>
  act(async () => {
    const field = query<HTMLInputElement | HTMLTextAreaElement>(selector);
    if (!field) throw new Error(`no ${selector}`);
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(field),
      "value",
    )?.set?.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
test("a selection's action puts the caret where its work is typed, not back in the prose", async () => {
  const focused = () => document.activeElement;
  /** Selects it again; the same selection's toolbar stays put away. */
  const reselect = async () => {
    await act(async () => session().editor.tf.collapse());
    await selectWord();
  };
  await selectWord();
  await click("Rewrite", ".selection-toolbar");
  await until(
    () =>
      focused()?.closest(".document-tool textarea, .document-tool input") !=
      null,
    "a field of the request",
  );

  await reselect();
  await click("Cite", ".selection-toolbar");
  await until(
    () => focused()?.matches('.document-tool input[name="title"]') === true,
    "the citation's title",
  );

  await reselect();
  await click("Beat", ".selection-toolbar");
  await until(
    () => focused()?.matches(".beat-name") === true,
    "the beat's sentence",
  );
});

const leaveAndReturn = async (work: string) => {
  await act(async () => void workspace.commands.showTab(OVERVIEW_TAB));
  await until(() => query(".prose") === null, "the page to go");
  expect(query('section[aria-label="Unfinished"]')?.textContent).toContain(
    work,
  );
  await click(`Return to ${work}`);
  await until(() => query(".prose") !== null, "the page again");
};

test("a citation and a beat being written outlast their page, and Return puts the caret in them", async () => {
  await selectWord();
  await click("Cite", ".selection-toolbar");
  const title = () => query<HTMLInputElement>('[data-work="links"] input');
  await until(() => title() !== null, "the citation");
  await typeIn('[data-work="links"] input[name="title"]', "Tide tables");
  await leaveAndReturn("Citation");
  await until(() => document.activeElement === title(), "the caret in it");
  expect(title()?.value).toBe("Tide tables");
  expect(query('[data-work="links"] blockquote')?.textContent).toContain(
    "crossed",
  );
  await click("Cancel", '[data-work="links"]');

  // Shown, whatever the page was showing.
  await act(async () => services.pageView.show("text"));
  await selectWord();
  await click("Beat", ".selection-toolbar");
  const beat = () => query<HTMLTextAreaElement>(".beat-name");
  await until(() => beat() !== null, "the beat");
  expect(services.pageView.get()).toBe("both");
  await typeIn(".beat-name", "The bells ring");
  await leaveAndReturn("Beat");
  await until(() => document.activeElement === beat(), "the caret in the beat");
  expect(beat()?.value).toBe("The bells ring");
  await press(beat(), { key: "Escape" });
  expect(services.documentWork.pending()).toBe(false);
});

test("Escape from a tool the selected words opened goes back to the prose, after them", async () => {
  await selectWord();
  await click("Rewrite", ".selection-toolbar");
  await until(() => openTool() !== null, "the tool");
  const direction = query<HTMLElement>("[data-resume]");
  await until(() => document.activeElement === direction, "the caret");
  await press(direction, { key: "Escape" });
  expect(openTool()).toBeNull();
  const { selection } = session().editor;
  expect(selection?.anchor).toEqual({ path: [0, 0], offset: 12 });
  expect(selection?.focus).toEqual({ path: [0, 0], offset: 12 });
});

test("editing a citation is refused while another is half typed", async () => {
  const title = '[data-work="links"] input[name="title"]';
  await selectWord();
  await click("Cite", ".selection-toolbar");
  await until(() => query(title) !== null, "the citation");
  await typeIn(title, "Tide tables");
  await typeIn('[data-work="links"] input[name="url"]', "https://tides.test");
  await click("Save citation");
  await until(() => query(title) === null, "the save");
  await selectWord();
  await click("Cite selection");
  await typeIn(title, "Second, half typed");
  await pickMenu(container, "Actions for Tide tables", "Edit");
  expect(query<HTMLInputElement>(title)?.value).toBe("Second, half typed");
  const problem = () => query(".sources .tool-problem")?.textContent ?? "";
  expect(problem()).toContain("Save or cancel this citation");
  await click("Cancel", '[data-work="links"]');
  await pickMenu(container, "Actions for Tide tables", "Edit");
  expect(query<HTMLInputElement>(title)?.value).toBe("Tide tables");
  expect(problem()).toBe("");
});

test("Return gives up the caret once the writer presses or types in the prose", async () => {
  // A review that is open but shows no field yet.
  services.documentWork.slot("doc1", "elsewhere", {
    title: "Elsewhere",
    panel: "bookkeeping",
    initial: () => null,
    pending: () => true,
  });
  const entry = { documentId: "doc1", tool: "elsewhere", panel: "bookkeeping" };
  const resume = () =>
    act(async () =>
      services.documentWork.requested.set({
        documentId: entry.documentId,
        tool: entry.panel,
        resume: entry.tool,
      }),
    );
  const prose = query(".prose");
  await resume();
  await act(async () => prose?.focus());
  await press(prose, { key: "z" });
  await act(() => new Promise((resolve) => setTimeout(resolve, 2400)));
  expect(document.activeElement).toBe(prose);
  // Nor does it end on a button when nothing was typed yet.
  await resume();
  await act(() => new Promise((resolve) => setTimeout(resolve, 2400)));
  expect(document.activeElement).toBe(prose);
});

test("Return to a review puts focus on its panel, not on a button", async () => {
  await click("Check scene", ".document-toolbar");
  await act(async () =>
    services.documentWork.requested.set({
      documentId: "doc1",
      tool: "bookkeeping",
      resume: "bookkeeping",
    }),
  );
  await until(
    () => document.activeElement === query(".bookkeeping"),
    "focus on the review",
  );
});

test("while a request runs, Return and Rewrite go to the panel, not to Stop", async () => {
  await act(async () => services.documentWork.open("doc1", "writing"));
  const slot = writingSlot(services.documentWork, "doc1");
  await act(async () => updateWriting(slot, { pending: "" }));
  const panel = query('[data-work="writing"]');
  await act(async () =>
    services.documentWork.requested.set({
      documentId: "doc1",
      tool: "writing",
      resume: "writing",
    }),
  );
  await until(() => document.activeElement === panel, "Return's focus");
  await selectWord();
  await act(async () => button("Stop").focus());
  await click("Rewrite", ".selection-toolbar");
  await until(() => document.activeElement === panel, "Rewrite's focus");
});

test("the save icon says in words what it is, and that the writing isn't saved", async () => {
  const icon = () => query(".document-facts .save-icon");
  expect(icon()?.getAttribute("title")).toBe(icon()?.textContent ?? "");
  expect(icon()?.dataset.status).toBe("saved");
  // A document alone is saved without a batch.
  const documents = storage.documents as {
    save: typeof storage.documents.save;
  };
  const { save } = documents;
  storage.close = () => {};
  documents.save = () =>
    errAsync({
      kind: "failure",
      operation: "save",
      message: "disk",
      cause: null,
    });
  await act(async () => {
    session().editor.tf.insertText("Late. ", {
      at: { path: [0, 0], offset: 0 },
    });
    await session().flush();
  });
  expect(icon()?.dataset.status).toBe("problem");
  expect(icon()?.textContent).toBe("Not saved");
  // Seen, not only read out.
  expect(icon()?.querySelector(".visually-hidden")).toBeNull();
  expect(query(".save-problem")?.getAttribute("role")).toBe("alert");
  documents.save = save;
  await act(async () => void (await session().flush()));
  expect(icon()?.dataset.status).toBe("saved");
  expect(query(".save-problem")).toBeNull();
});
