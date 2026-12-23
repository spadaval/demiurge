/**
 * The writing page's tools in the running app: one open at a time beside the
 * prose, the request and the tools taking each other's place, what the
 * selection toolbar opens, and the notices that put back what was removed.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ELEMENT_TO_NODE } from "slate-dom";
import type { DocumentEditor } from "~/editor/document-editor";
import type { BackendProfile } from "~/llm/types";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { pickMenu } from "~/test/menu";
import { createStorageConnection } from "~/workspace/connection";
import type { KeyValueStore } from "~/workspace/tabs";
import { createWorkspace, type Workspace } from "~/workspace/workspace";
import { AppProviders, type AppServices } from "./hooks";
import { createLayerSource } from "./layers";
import { getPassagesController } from "./passages-controller";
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

/** The tool whose button says it is open, and the panel it controls. */
const openTool = () => {
  const open = query('.document-toolbar [aria-expanded="true"]');
  const shown = [...container.querySelectorAll<HTMLElement>(".document-tool")]
    .filter((panel) => !panel.hidden)
    .map((panel) => panel.id);
  expect(shown).toEqual(open ? [open.getAttribute("aria-controls") ?? ""] : []);
  return open?.textContent ?? null;
};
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
  await click("Outline", ".document-toolbar");
  expect(openTool()).toBe("Outline");
  // On the frame around the page, so it can't take room from the prose.
  expect(query(".page .document-tools")).toBeNull();
  expect(query(".page-frame > .document-tools")).not.toBeNull();

  await click("Links", ".document-toolbar");
  expect(openTool()).toBe("Links");
  await press(query(".sources"), { key: "Escape" });
  expect(openTool()).toBeNull();
  expect(document.activeElement).toBe(button("Links", ".document-toolbar"));

  await click("Write", ".document-toolbar");
  await click("Close tools");
  expect(openTool()).toBeNull();
});

test("Escape closes the tools from the prose or from nowhere, and leaves the caret where it is", async () => {
  await click("Outline", ".document-toolbar");
  const prose = query(".prose");
  await act(async () => prose?.focus());
  await press(prose, { key: "Escape" });
  expect(openTool()).toBeNull();
  expect(document.activeElement).toBe(prose);

  await click("Outline", ".document-toolbar");
  await act(async () => prose?.blur());
  expect(document.activeElement).toBe(document.body);
  await press(document.body, { key: "Escape" });
  expect(openTool()).toBeNull();
  expect(document.activeElement).toBe(button("Outline", ".document-toolbar"));
});

test("Escape puts a typed title back before it closes the tools", async () => {
  await click("Outline", ".document-toolbar");
  const title = query<HTMLInputElement>(".title-field");
  if (!title) throw new Error("no title");
  const stored = title.value;
  await act(async () => title.focus());
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(title, "Another name");
    title.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await press(title, { key: "Escape" });
  expect(title.value).toBe(stored);
  expect(openTool()).toBe("Outline");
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
  await click("Outline", ".document-toolbar");
  await act(async () => services.generation.openRequest("doc1"));
  await until(() => query(".request-slip") !== null, "the request");
  expect(openTool()).toBeNull();

  await click("Write", ".document-toolbar");
  expect(openTool()).toBe("Write");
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
  ).toEqual(["Rewrite", "Branch", "Cite"]);

  await click("Rewrite", ".selection-toolbar");
  expect(openTool()).toContain("Write");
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
  expect(openTool()).toBe("Links");
  expect(query(".sources form .excerpt")?.textContent).toContain("Night");
});

test("a cancelled Branch leaves nothing, and a saved one is the alternative in the text", async () => {
  const branches = () => getPassagesController(session()).state.get().branches;
  const prose = () => JSON.stringify(session().editor.children);
  const before = prose();
  await selectWord();
  await click("Branch", ".selection-toolbar");
  await until(() => query(".passages-alt-editor") !== null, "the alternative");
  expect(openTool()).toBe("Outline");
  expect(services.documentWork.requested.get()).toBeNull();
  expect(branches()).toEqual([]);
  query<HTMLElement>(".passages-alt-editor .button-ghost")?.focus();
  await click("Cancel", ".passages-alt-editor");
  expect(query(".passages-alt-editor")).toBeNull();
  await until(() => document.activeElement !== document.body, "the focus");
  expect(document.activeElement?.textContent).toBe("Outline");
  expect(branches()).toEqual([]);
  expect(prose()).toBe(before);

  await click("Branch selection", ".passages");
  await until(() => query(".passages-alt-editor") !== null, "it again");
  expect(prose()).toBe(before);
  query<HTMLElement>(".passages-alt-editor .button-primary")?.focus();
  await click("Save alternative", ".passages-alt-editor");
  await until(() => branches().length === 1, "the branch");
  await until(() => document.activeElement !== document.body, "the focus");
  expect(document.activeElement?.textContent).toBe("Outline");
  expect(branches()[0]?.versions.map((v) => v.label)).toEqual([
    "Original",
    "Alternative 1",
  ]);
  expect(branches()[0]?.activeVersionId).toBe(
    branches()[0]?.versions[1]?.id ?? "",
  );
});

test("a branch whose words moved while it was written is refused, not put over others", async () => {
  await selectWord();
  await click("Branch", ".selection-toolbar");
  await until(() => query(".passages-alt-editor") !== null, "the alternative");
  await act(async () =>
    session().editor.tf.insertText("Late. ", {
      at: { path: [0, 0], offset: 0 },
    }),
  );
  const before = JSON.stringify(session().editor.children);
  await click("Save alternative", ".passages-alt-editor");
  await until(
    () => container.textContent?.includes("The passage changed") === true,
    "the reason",
  );
  expect(query(".passages-alt-editor")).not.toBeNull();
  expect(JSON.stringify(session().editor.children)).toBe(before);
  expect(getPassagesController(session()).state.get().branches).toEqual([]);
});

test("a removed beat comes back with Undo, in its place and on its prose", async () => {
  const controller = getPassagesController(session());
  await click("Outline", ".document-toolbar");
  await act(async () => {
    (await controller.createBeat({ name: "Crossing" }, ["p1"]))._unsafeUnwrap();
    (
      await controller.createBeat({ name: "Nightfall" }, ["p2"])
    )._unsafeUnwrap();
  });
  const before = controller.state.get();
  await pickMenu(container, "Actions for Crossing", "Remove");
  await until(() => query(".tool-undo") !== null, "the notice");
  expect(controller.state.get().beats.map((b) => b.name)).toEqual([
    "Nightfall",
  ]);
  await click("Undo", ".tool-undo");
  await until(() => query(".tool-undo") === null, "the beat back");
  const after = controller.state.get();
  expect(after.beats).toEqual(before.beats);
  expect(after.anchors).toEqual(before.anchors);
});

test("a removed alternative comes back with Undo, and leaving only the current version asks first", async () => {
  const controller = getPassagesController(session());
  await click("Outline", ".document-toolbar");
  await act(async () => {
    (
      await controller.offerRewrite({
        target: { kind: "blocks", blockIds: ["p2"] },
        text: "The dark came down.",
      })
    )._unsafeUnwrap();
  });
  const before = controller.state.get().branches[0]?.versions;
  await pickMenu(container, "Actions for AI rewrite", "Remove");
  await until(() => query(".tool-undo") !== null, "the notice");
  await click("Undo", ".tool-undo");
  await until(() => query(".tool-undo") === null, "the version back");
  expect(controller.state.get().branches[0]?.versions).toEqual(before ?? []);

  const scope = "Actions for Passage · 1 block";
  await pickMenu(container, scope, "Keep the current version only");
  expect(controller.state.get().branches).toHaveLength(1);
  await click("Cancel", ".tool-confirm");
  await pickMenu(container, scope, "Keep the current version only");
  await click("Let them go", ".tool-confirm");
  await until(
    () => controller.state.get().branches.length === 0,
    "the versions to go",
  );
  expect(query(".prose")?.textContent).toContain("Night fell.");
});

const typeIn = (selector: string, text: string) =>
  act(async () => {
    const field = query<HTMLInputElement>(selector);
    if (!field) throw new Error(`no ${selector}`);
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
/** The editor drawn in an element. */
const getEditor = (selector: string) => {
  const element = query(selector);
  const editor = element && ELEMENT_TO_NODE.get(element);
  if (!editor) throw new Error(`no editor in ${selector}`);
  return editor as unknown as DocumentEditor;
};
const LABEL = ".passages-alt-editor [aria-label='Alternative label']";

test("an alternative being written outlasts Escape, the close button, another tool and its page", async () => {
  await selectWord();
  await click("Branch", ".selection-toolbar");
  await until(() => query(LABEL) !== null, "the alternative");
  expect(services.documentWork.pending()).toBe(false);
  await typeIn(LABEL, "Colder");
  const editor = getEditor(".passages-alt-surface");
  await act(async () => editor.tf.insertText("waded", { at: [0, 0] }));
  const words = () => query(".passages-alt-surface")?.textContent;
  await until(() => words()?.includes("waded") === true, "the words");
  const written = words();
  const kept = () => {
    expect(query<HTMLInputElement>(LABEL)?.value).toBe("Colder");
    expect(words()).toBe(written);
  };

  await press(query(".prose"), { key: "Escape" });
  await click("Outline · Pending", ".document-toolbar");
  kept();
  await click("Close tools");
  await click("Outline · Pending", ".document-toolbar");
  kept();
  await click("Write", ".document-toolbar");
  await click("Outline · Pending", ".document-toolbar");
  kept();

  // Its page goes: Home still lists it, and it comes back as it was.
  await act(async () => void workspace.commands.showTab(OVERVIEW_TAB));
  await until(() => query(".passages-alt-editor") === null, "the page to go");
  expect(services.documentWork.pending()).toBe(true);
  await act(async () => void workspace.commands.openDocument("doc1"));
  await until(() => query(LABEL) !== null, "the alternative again");
  kept();

  await click("Save alternative", ".passages-alt-editor");
  const branches = () => getPassagesController(session()).state.get().branches;
  await until(() => branches().length === 1, "the branch");
  expect(branches()[0]?.versions[1]?.label).toBe("Colder");
  expect(services.documentWork.pending()).toBe(false);
});

test("a passage's versions aren't let go over an alternative still being written, and its words outlast them going elsewhere", async () => {
  const controller = getPassagesController(session());
  await act(async () => {
    (await controller.branchBlocks(["p1"], { label: "First" }))._unsafeUnwrap();
  });
  await click("Outline", ".document-toolbar");
  const actions = "Actions for Passage · 1 block";
  const menu = () => query(`[aria-label="${actions}"]`);
  await until(() => menu() !== null, "the branch");
  await pickMenu(container, actions, "New alternative");
  await until(() => query(LABEL) !== null, "the alternative");
  await typeIn(LABEL, "Mine");

  await pickMenu(container, actions, "Keep the current version only");
  expect(query(".tool-confirm")).toBeNull();
  expect(query(".tool-problem")?.textContent).toContain("Save or cancel");
  await pickMenu(container, actions, "New alternative");
  expect(query<HTMLInputElement>(LABEL)?.value).toBe("Mine");

  const branch = controller.state.get().branches[0]?.id ?? "";
  await act(async () => {
    (await controller.removeBranch(branch))._unsafeUnwrap();
  });
  await until(() => menu() === null, "the branch to go");
  expect(query<HTMLInputElement>(LABEL)?.value).toBe("Mine");
  expect(query(".passages-alt-editor .tool-problem")?.textContent).toContain(
    "gone",
  );
  await click("Cancel", ".passages-alt-editor");
  await selectWord();
  await click("Branch selection", ".passages");
  await until(() => query(LABEL) !== null, "a new one");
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
  await click("Branch", ".selection-toolbar");
  await until(
    () => focused()?.closest(".passages-alt-editor") != null,
    "the alternative",
  );
});

/** Writes the next saves of a document wait for, or are refused. */
function holdSaves() {
  const real = storage.batch;
  let open = () => {};
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  let refuse = false;
  storage.close = () => {};
  storage.batch = (...input) =>
    refuse
      ? errAsync({
          kind: "failure",
          operation: "save",
          message: "disk",
          cause: null,
        })
      : ResultAsync.fromSafePromise(gate).andThen(() => real(...input));
  return {
    release: () => act(async () => open()),
    refuse: (on: boolean) => {
      open();
      refuse = on;
    },
  };
}
const branches = () => getPassagesController(session()).state.get().branches;
const alternatives = () =>
  branches().flatMap((b) => b.versions.filter((v) => !v.isOriginal));
const write = (text: string) =>
  act(async () =>
    getEditor(".passages-alt-surface").tf.insertText(text, {
      at: { path: [0, 0], offset: 0 },
    }),
  );
const surface = () => query(".passages-alt-surface")?.textContent;

test("a new alternative never opens with the words of the one before", async () => {
  await selectWord();
  await click("Branch", ".selection-toolbar");
  await until(() => query(LABEL) !== null, "the alternative");
  // Typed and taken back, so there is nothing to lose.
  await write("x");
  await act(async () =>
    getEditor(".passages-alt-surface").tf.delete({
      at: { path: [0, 0], offset: 0 },
      unit: "character",
    }),
  );
  await until(() => surface() === "crossed", "the words as they were");
  await act(async () => void workspace.commands.showTab(OVERVIEW_TAB));
  await until(() => query(LABEL) === null, "the page to go");
  await act(async () => void workspace.commands.openDocument("doc1"));
  await until(() => query(LABEL) !== null, "the alternative again");

  await act(async () =>
    session().editor.tf.select({
      anchor: { path: [1, 0], offset: 0 },
      focus: { path: [1, 0], offset: 5 },
    }),
  );
  await click("Branch", ".selection-toolbar");
  await until(() => surface() === "Night", "the other passage's words");
});

test("an alternative takes no words and no second Save while it is being saved", async () => {
  await selectWord();
  await click("Branch", ".selection-toolbar");
  await until(() => query(LABEL) !== null, "the alternative");
  await write("waded");
  const held = holdSaves();
  await click("Save alternative", ".passages-alt-editor");
  expect(
    query(".passages-alt-surface")?.getAttribute("contenteditable"),
  ).not.toBe("true");
  expect(query<HTMLInputElement>(LABEL)?.readOnly).toBe(true);
  await click("Saving…", ".passages-alt-editor");
  await click("Cancel", ".passages-alt-editor");
  expect(query(LABEL)).not.toBeNull();
  await held.release();
  await until(() => query(LABEL) === null, "the save");
  expect(query(".tool-problem")).toBeNull();
  expect(alternatives()).toHaveLength(1);
});

test("an alternative the storage refused is saved once by the next try, new or not", async () => {
  await selectWord();
  await click("Branch", ".selection-toolbar");
  await until(() => query(LABEL) !== null, "the alternative");
  await write("waded");
  const held = holdSaves();
  held.refuse(true);
  await click("Save alternative", ".passages-alt-editor");
  await until(
    () => query<HTMLInputElement>(LABEL)?.readOnly === false,
    "the refusal",
  );
  expect(services.documentWork.pending()).toBe(true);
  await write("slowly ");
  held.refuse(false);
  await click("Save alternative", ".passages-alt-editor");
  await until(() => query(LABEL) === null, "the save");
  expect(alternatives()).toHaveLength(1);
  expect(session().editor.children[0]).toMatchObject({ id: "p1" });
  expect(query(".prose")?.textContent).toContain("slowly wadedcrossed");

  // The stored one, changed.
  const passage = [
    ...container.querySelectorAll<HTMLElement>(".passages [aria-label]"),
  ]
    .map((e) => e.getAttribute("aria-label") ?? "")
    .find((name) => name.startsWith("Actions for Alternative"));
  if (!passage) throw new Error("no menu for the alternative");
  await pickMenu(container, passage, "Edit");
  await until(() => query(LABEL) !== null, "its editor");
  await write("very ");
  held.refuse(true);
  await click("Save alternative", ".passages-alt-editor");
  await until(
    () => query<HTMLInputElement>(LABEL)?.readOnly === false,
    "the second refusal",
  );
  held.refuse(false);
  await click("Save alternative", ".passages-alt-editor");
  await until(() => query(LABEL) === null, "the second save");
  expect(alternatives()).toHaveLength(1);
  expect(query(".prose")?.textContent).toContain("very slowly wadedcrossed");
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

  await click("Outline", ".document-toolbar");
  await click("Add beat");
  await typeIn("#beat-name-create", "The bells ring");
  await leaveAndReturn("Beat");
  await until(
    () => document.activeElement === query("#beat-name-create"),
    "the caret in the beat",
  );
  await click("Add beat", '[data-work="beat"]');
  await until(() => query("#beat-name-create") === null, "the beat");
  expect(services.documentWork.pending()).toBe(false);

  // A second beat can't be opened over one with changes.
  await pickMenu(container, "Actions for The bells ring", "Edit");
  await typeIn("#beat-name-edit", "The bells stop");
  await leaveAndReturn("Beat");
  await until(() => query("#beat-name-edit") !== null, "the changed beat");
  expect(query<HTMLInputElement>("#beat-name-edit")?.value).toBe(
    "The bells stop",
  );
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

test("a beat the storage refused is made once by the next try", async () => {
  await selectWord();
  await click("Outline", ".document-toolbar");
  await click("Add beat");
  await typeIn("#beat-name-create", "The bells ring");
  const anchor = query<HTMLInputElement>(
    '[data-work="beat"] input[type="checkbox"]',
  );
  expect(anchor?.checked).toBe(true);
  const held = holdSaves();
  held.refuse(true);
  await click("Add beat", '[data-work="beat"]');
  await until(() => query(".passages > .tool-problem") !== null, "the refusal");
  await typeIn("#beat-name-create", "The bells stop");
  await act(async () => anchor?.click());
  held.refuse(false);
  await click("Add beat", '[data-work="beat"]');
  await until(() => query("#beat-name-create") === null, "the save");
  const { beats, anchors } = getPassagesController(session()).state.get();
  expect(beats.map((beat) => beat.name)).toEqual(["The bells stop"]);
  // Unticked for the second try, it is anchored to nothing.
  expect(Object.values(anchors).filter(Boolean)).toEqual([]);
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
  await click("Bookkeeping", ".document-toolbar");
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
  await click("Write", ".document-toolbar");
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
