/**
 * `<SceneDetails session={session} active />` on scenes (an article's own page has its
 * side of this, in `article.app.test.tsx`):
 * - Manual scene → Wiki link/unlink using the same story commands as the agent.
 * - Prose detection of article names and aliases for suggested links.
 * - Passage-attached citations (title, URL or internal source, quote/locator,
 *   support/dispute/inspiration) persisted via StorageAdapter annotations,
 *   navigable to both passage and source, and preserved across world export
 *   and import.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { okAsync } from "neverthrow";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { p } from "~/content/test-trees";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { exportWorld, importWorld } from "~/storage/world-file";
import type { StoryCommand } from "~/story/commands";
import {
  addArticleDocument,
  addSceneWithDocument,
  executeStoryCommand,
  loadStory,
} from "~/story/store";
import type { Ref } from "~/story/story";
import { holdsOnlyStarterRecords } from "~/story/wiki";
import { pickMenu } from "~/test/menu";
import { createStorageConnection } from "~/workspace/connection";
import type { DocumentSession } from "~/workspace/document-session";
import type { KeyValueStore } from "~/workspace/tabs";
import { createWorkspace, type Workspace } from "~/workspace/workspace";
import { AppProviders, type AppServices } from "./hooks";
import { createLayerSource } from "./layers";
import { SceneDetails } from "./scene-details";
import { createAppServices } from "./services";
import { CITATION_KIND, listDocumentCitations } from "./sources-model";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let container: HTMLElement | undefined;
let storage: StorageAdapter;
let workspace: Workspace;
let services: AppServices;

const keyValue = (): KeyValueStore => {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
};

const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 15)));

async function until(done: () => boolean, what: string) {
  for (let i = 0; i < 60 && !done(); i += 1) await settle();
  if (!done()) throw new Error(`timed out waiting for ${what}`);
}

async function setupWorld(backing: StorageAdapter) {
  workspace = createWorkspace({
    worldId: "w-sources",
    connection: createStorageConnection(backing, () => okAsync(backing)),
    tabStore: keyValue(),
    readOnly: false,
    saveDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  services = await createAppServices({
    workspace,
    keyValue: keyValue(),
    layerSource: createLayerSource(),
    environment: {
      role: "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: "Salt Road",
    },
  });
}

async function mountNode(element: ReactNode): Promise<HTMLElement> {
  act(() => root?.unmount());
  container?.remove();
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => <>{element}</>,
  });
  const worldRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/world",
    component: () => <div>World view</div>,
  });
  const docRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/doc/$documentId",
    component: () => <div>Doc view</div>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, worldRoute, docRoute]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });

  container = document.createElement("div");
  document.body.append(container);
  const target = createRoot(container);
  root = target;
  await act(async () => {
    target.render(
      <AppProviders services={services}>
        <RouterProvider router={router} />
      </AppProviders>,
    );
  });
  await settle();
  return container;
}

function setInput(
  field: HTMLInputElement | HTMLSelectElement | null,
  value: string,
) {
  if (!field) throw new Error("missing form field");
  const proto = Object.getPrototypeOf(field);
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  act(() => {
    setter?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

/** Picks one of a few choices by its word. */
async function choose(parent: ParentNode, word: string) {
  const label = [...parent.querySelectorAll("label")].find(
    (l) => l.textContent?.trim() === word,
  );
  await act(async () => label?.querySelector("input")?.click());
  await settle();
}

async function clickButton(parent: ParentNode, textOrAria: string) {
  const found = [...parent.querySelectorAll("button")].find(
    (b) =>
      b.textContent?.trim() === textOrAria ||
      b.getAttribute("aria-label") === textOrAria,
  );
  if (!found) {
    throw new Error(
      `No button matching "${textOrAria}". Found: ${[
        ...parent.querySelectorAll("button"),
      ]
        .map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim())
        .join(", ")}`,
    );
  }
  await act(async () => {
    found.click();
  });
  await settle();
}

beforeEach(async () => {
  storage = createMemoryStorage();
  (
    await addSceneWithDocument(
      storage,
      {
        id: "ferry",
        title: "The Ferry",
        content: [
          p("b1", {
            text: "The Red Queen stepped onto the jetty while fog rolled over Saltcombe.",
          }),
          p("b2", {
            text: "Tide tables claimed six cubits at full moon. [[ check Brass Lamp later ]]",
          }),
        ],
        updatedAt: 1,
      },
      1,
    )
  )._unsafeUnwrap();
  (
    await executeStoryCommand(
      storage,
      {
        type: "addActor",
        id: "ardelia",
        name: "Ardelia Voss",
        kind: "person",
        notes: "Aliases: the Red Queen",
      },
      2,
    )
  )._unsafeUnwrap();
  (
    await addArticleDocument(
      storage,
      { kind: "actor", id: "ardelia" },
      {
        id: "doc-ardelia",
        title: "Ardelia Voss",
        content: [
          p("a1", { text: "Ardelia kept watch from the quay in Saltcombe." }),
        ],
        updatedAt: 3,
      },
      3,
    )
  )._unsafeUnwrap();
  (
    await executeStoryCommand(
      storage,
      {
        type: "addEntity",
        id: "saltcombe",
        name: "Saltcombe",
        kind: "place",
        notes: "Tidal harbor town.",
      },
      4,
    )
  )._unsafeUnwrap();
  (
    await executeStoryCommand(
      storage,
      {
        type: "addObject",
        id: "lamp",
        name: "Brass Lamp",
        notes: "Storm lantern.",
      },
      5,
    )
  )._unsafeUnwrap();

  await setupWorld(storage);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  storage.close();
});

describe("<SceneDetails /> scene → Wiki linking and suggestions", () => {
  test("detects article names and aliases in active prose, and links/unlinks via story commands", async () => {
    const sceneSession: DocumentSession = (
      await workspace.commands.openDocument("ferry")
    )._unsafeUnwrap();
    workspace.commands.keepTab("ferry");

    const view = await mountNode(
      <div>
        <div data-testid="scene-panel">
          <SceneDetails session={sceneSession} active />
        </div>
      </div>,
    );

    const scenePanel = view.querySelector('[data-testid="scene-panel"]');
    if (!scenePanel) throw new Error("missing panel");
    const linked = () =>
      scenePanel.querySelector('[aria-label="World"] > .tool-list')
        ?.textContent ?? "";

    // Suggested links detect Ardelia (via alias "the Red Queen") and Saltcombe (by name),
    // but NOT Brass Lamp (which is inside a [[ writer note ]]).
    const suggestions = scenePanel.querySelector(
      '[aria-label="Mentioned in the text"]',
    );
    expect(suggestions?.textContent).toContain("Ardelia Voss");
    expect(suggestions?.textContent).toContain("the Red Queen");
    expect(suggestions?.textContent).toContain("Saltcombe");
    expect(suggestions?.textContent).not.toContain("Brass Lamp");

    // One-click Link on suggested actor Ardelia runs `setSceneActors`.
    await clickButton(scenePanel, "Link Ardelia Voss");
    await until(() => linked().includes("Ardelia Voss"), "Ardelia linked");

    const storyAfterActor = (await loadStory(storage))._unsafeUnwrap();
    expect(
      storyAfterActor.scenes.find((s) => s.id === "ferry")?.actors,
    ).toEqual(["ardelia"]);

    // Manual link of Brass Lamp via "Link an article" with "plants" uses `setSceneLinks`.
    await clickButton(scenePanel, "Link an article");
    setInput(
      scenePanel.querySelector<HTMLSelectElement>(
        'select[aria-label="Article"]',
      ),
      "object:lamp",
    );
    setInput(
      scenePanel.querySelector<HTMLSelectElement>(
        'select[aria-label="Link kind"]',
      ),
      "plants",
    );
    await clickButton(scenePanel, "Link");
    await until(
      () => linked().includes("Brass Lamp"),
      "Brass Lamp linked in scene",
    );

    const storyAfterLamp = (await loadStory(storage))._unsafeUnwrap();
    expect(storyAfterLamp.scenes.find((s) => s.id === "ferry")?.plants).toEqual(
      [{ kind: "object", id: "lamp" }],
    );

    await pickMenu(scenePanel, "Actions for Ardelia Voss", "Unlink");
    await until(() => !linked().includes("Ardelia Voss"), "Ardelia unlinked");
    const storyAfterUnlink = (await loadStory(storage))._unsafeUnwrap();
    expect(
      storyAfterUnlink.scenes.find((s) => s.id === "ferry")?.actors,
    ).toEqual([]);
    // Ardelia returns to Suggested links since her alias is still in the scene prose.
    expect(
      scenePanel.querySelector('[aria-label="Mentioned in the text"]')
        ?.textContent,
    ).toContain("Ardelia Voss");
  });
});

test("linking and unlinking an article leaves a beat's links on the beat", async () => {
  const lamp = { kind: "object" as const, id: "lamp" };
  const beat = { sceneId: "ferry", id: "fog" };
  const setUp: StoryCommand[] = [
    { type: "addBeat", ...beat, name: "Fog", summary: "", purpose: "" },
    { type: "setBeatLinks", ...beat, how: "plants", refs: [lamp] },
  ];
  for (const command of setUp)
    (await executeStoryCommand(storage, command, 6))._unsafeUnwrap();
  const session = (
    await workspace.commands.openDocument("ferry")
  )._unsafeUnwrap();
  const view = await mountNode(<SceneDetails session={session} active />);
  const plants = async () =>
    (await loadStory(storage))._unsafeUnwrap().scenes[0]?.plants;
  const linked = () =>
    view.querySelector('[aria-label="World"] > .tool-list')?.textContent ?? "";

  const saltcombe = { kind: "entity", id: "saltcombe" };
  await clickButton(view, "Link an article");
  setInput(
    view.querySelector<HTMLSelectElement>('select[aria-label="Article"]'),
    "entity:saltcombe",
  );
  setInput(
    view.querySelector<HTMLSelectElement>('select[aria-label="Link kind"]'),
    "plants",
  );
  await clickButton(view, "Link");
  await until(() => linked().includes("Saltcombe"), "Saltcombe linked");
  expect(await plants()).toEqual([saltcombe] as Ref[]);

  await pickMenu(view, "Actions for Saltcombe", "Unlink");
  await until(() => !linked().includes("Saltcombe"), "Saltcombe unlinked");
  expect(await plants()).toEqual([]);
});

describe("<SceneDetails /> passage-attached citations", () => {
  test("creates URL and internal citations on selected passages, navigates to passage, and round-trips through world export/import", async () => {
    const session: DocumentSession = (
      await workspace.commands.openDocument("ferry")
    )._unsafeUnwrap();
    const view = await mountNode(<SceneDetails session={session} active />);

    // Select "six cubits at full moon" in block b2 (path [1, 0]).
    const b2Text =
      "Tide tables claimed six cubits at full moon. [[ check Brass Lamp later ]]";
    const start = b2Text.indexOf("six cubits at full moon");
    const end = start + "six cubits at full moon".length;
    await act(async () => {
      session.editor.tf.select({
        anchor: { path: [1, 0], offset: start },
        focus: { path: [1, 0], offset: end },
      });
    });
    await settle();

    await clickButton(view, "Cite selection");
    setInput(
      view.querySelector<HTMLInputElement>('input[name="title"]'),
      "Admiralty Tide Tables",
    );
    setInput(
      view.querySelector<HTMLInputElement>('input[name="url"]'),
      "https://example.org/tides",
    );
    setInput(
      view.querySelector<HTMLInputElement>('input[name="locator"]'),
      "Table IV, p. 18",
    );
    await clickButton(view, "Save citation");
    await until(
      () => (view.textContent ?? "").includes("Admiralty Tide Tables"),
      "URL citation rendered",
    );

    // Select "fog rolled over Saltcombe" in block b1 and attach an internal Wiki citation with Dispute stance.
    const b1Text =
      "The Red Queen stepped onto the jetty while fog rolled over Saltcombe.";
    const b1Start = b1Text.indexOf("fog rolled over Saltcombe");
    const b1End = b1Start + "fog rolled over Saltcombe".length;
    await act(async () => {
      session.editor.tf.select({
        anchor: { path: [0, 0], offset: b1Start },
        focus: { path: [0, 0], offset: b1End },
      });
    });
    await settle();

    await clickButton(view, "Cite selection");
    await choose(view, "Dispute");
    await choose(view, "In this world");
    setInput(
      view.querySelector<HTMLSelectElement>('select[name="internal"]'),
      "entity:saltcombe",
    );
    setInput(
      view.querySelector<HTMLInputElement>('input[name="locator"]'),
      "Saltcombe sits above the fog line",
    );
    await clickButton(view, "Save citation");
    await until(
      () =>
        (view.textContent ?? "").includes("Saltcombe sits above the fog line"),
      "internal citation rendered",
    );

    // Verify URL link and internal link are navigable.
    const externalLink = view.querySelector<HTMLAnchorElement>(
      'a[href="https://example.org/tides"]',
    );
    expect(externalLink).not.toBeNull();
    expect(externalLink?.target).toBe("_blank");

    // Collapse selection to start of doc, then click the first citation's passage button to navigate back to it.
    await act(async () => {
      session.editor.tf.select({
        anchor: { path: [0, 0], offset: 0 },
        focus: { path: [0, 0], offset: 0 },
      });
    });
    const passageButtons = [
      ...view.querySelectorAll<HTMLButtonElement>(".sources-passage"),
    ];
    expect(passageButtons).toHaveLength(2);
    await act(async () => {
      passageButtons[0]?.click();
    });
    expect(session.editor.selection).toEqual({
      anchor: { path: [1, 0], offset: start },
      focus: { path: [1, 0], offset: end },
    });

    // Verify stored as StorageAdapter annotations and included in world export/import round-trip.
    const storedAnnotations = (
      await storage.annotations.listForDocument("ferry")
    )._unsafeUnwrap();
    expect(
      storedAnnotations.filter((r) => r.kind === CITATION_KIND),
    ).toHaveLength(2);

    const exported = (await exportWorld(storage))._unsafeUnwrap();
    const restoredStorage = createMemoryStorage();
    try {
      (
        await importWorld(restoredStorage, exported, {
          replaceableStory: holdsOnlyStarterRecords,
        })
      )._unsafeUnwrap();
      const restoredCitations = (
        await listDocumentCitations(restoredStorage, "ferry")
      )._unsafeUnwrap();
      expect(restoredCitations).toHaveLength(2);
      expect(restoredCitations[0]).toMatchObject({
        title: "Admiralty Tide Tables",
        stance: "support",
        locator: "Table IV, p. 18",
        source: { kind: "url", url: "https://example.org/tides" },
        passage: { blockId: "b2", quote: "six cubits at full moon" },
      });
      expect(restoredCitations[1]).toMatchObject({
        title: "Saltcombe",
        stance: "dispute",
        locator: "Saltcombe sits above the fog line",
        source: { kind: "internal", ref: "entity:saltcombe" },
        passage: { blockId: "b1", quote: "fog rolled over Saltcombe" },
      });
    } finally {
      restoredStorage.close();
    }

    // Remove one citation and confirm storage deletion.
    await pickMenu(view, "Actions for Admiralty Tide Tables", "Remove");
    await until(
      () =>
        (view.textContent ?? "").includes("Removed “Admiralty Tide Tables”."),
      "citation removed",
    );
    const remaining = (
      await listDocumentCitations(storage, "ferry")
    )._unsafeUnwrap();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.title).toBe("Saltcombe");

    // Undo puts the same citation back, on the same words.
    await clickButton(view, "Undo");
    await until(
      () => !(view.textContent ?? "").includes("Removed “"),
      "citation restored",
    );
    const restored = (
      await listDocumentCitations(storage, "ferry")
    )._unsafeUnwrap();
    expect(
      restored.find((c) => c.title === "Admiralty Tide Tables"),
    ).toMatchObject({
      locator: "Table IV, p. 18",
      passage: { blockId: "b2", quote: "six cubits at full moon" },
    });
  });
});
