/**
 * The writing page's tools in the running app: one open at a time beside the
 * prose, the request and the tools taking each other's place, what the
 * selection toolbar opens, and the notices that put back what was removed.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync } from "neverthrow";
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
import { getPassagesController } from "./passages-controller";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";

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
    connection: createStorageConnection(storage, () =>
      errAsync({
        kind: "failure",
        operation: "open",
        message: "no reopen",
        cause: null,
      }),
    ),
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

test("Branch on the selection toolbar writes one alternative and opens it to edit", async () => {
  await selectWord();
  await click("Branch", ".selection-toolbar");
  await until(() => query(".passages-alt-editor") !== null, "the alternative");
  expect(openTool()).toBe("Outline");
  const { branches } = getPassagesController(session()).state.get();
  expect(branches.map((b) => b.versions.length)).toEqual([2]);
  expect(services.documentWork.requested.get()).toBeNull();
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
