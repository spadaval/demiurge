/**
 * Nothing in a story tree is canon (decision 1 of worldcrafter-n5hu): two
 * copies of one world, one with trees that talk about its people and places,
 * give the same bytes everywhere the app reads the world or asks a model.
 */
import { expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync } from "neverthrow";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { streamed } from "~/agent/stub-llm";
import { AppProviders } from "~/app/hooks";
import { createLayerSource } from "~/app/layers";
import { createAppRouter } from "~/app/router";
import { createAppServices } from "~/app/services";
import type { BackendProfile } from "~/llm/types";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter, WorldRecords } from "~/storage/types";
import { parseWorldFile } from "~/storage/world-file";
import { storyContradictions } from "~/story/contradictions";
import { storyGaps } from "~/story/gaps";
import { sceneCheck } from "~/story/scene-check";
import { createStorageConnection } from "~/workspace/connection";
import { createWorkspace } from "~/workspace/workspace";
import { writingCount } from "~/workspace/writing-count";
import { treeRequestId } from "./request";
import { loadTrees, runTreeCommand, type TreeCommand } from "./store";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const PROFILE: BackendProfile = {
  name: "stub",
  kind: "generic",
  baseUrl: "https://model.invalid/v1",
  model: "stub",
  sampler: { temperature: 0.7 },
};
const SCENE = "doc-storm-night";
/** In every tree node, and nowhere else. */
const MARK = "NEVER-CANON";

async function until(condition: () => boolean, what: string) {
  for (let i = 0; i < 400 && !condition(); i++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  }
  if (!condition()) throw new Error(`timed out waiting for ${what}`);
}

/**
 * Everything the app derives from the world in `storage`. With `write`, a
 * node is first added to that tree by the Writing model, in the same app.
 */
async function derived(storage: StorageAdapter, write?: string) {
  const settings = new Map([
    ["worldcrafter:w:backend-profile", JSON.stringify(PROFILE)],
  ]);
  const keyValue = {
    getItem: (key: string) => settings.get(key) ?? null,
    setItem: (key: string, value: string) => void settings.set(key, value),
  };
  const workspace = createWorkspace({
    worldId: "w",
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
  const requests: string[] = [];
  const treeRequests: string[] = [];
  const services = await createAppServices({
    workspace,
    keyValue,
    layerSource: createLayerSource(),
    environment: {
      role: "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: null,
    },
    fetch: async (_url, init) => {
      const body = String(init?.body);
      if (body.includes(MARK)) {
        treeRequests.push(body);
        return streamed([`${MARK}: the lamp`, " was never lit."])({});
      }
      requests.push(body);
      return new Response("captured", { status: 400 });
    },
  });
  if (write !== undefined) {
    services.trees.setDraft(write, { direction: `${MARK}: go on`, text: null });
    await services.trees.send(write);
    await until(() => !services.trees.isBusy(), "the node");
    services.trees.setDraft(write, { direction: `${MARK} typed`, text: null });
  }
  const view = document.createElement("div");
  document.body.append(view);
  const root = createRoot(view);
  const router = createAppRouter(
    workspace,
    createMemoryHistory({ initialEntries: [`/doc/${SCENE}`] }),
  );
  await act(async () =>
    root.render(
      <AppProviders services={services}>
        <RouterProvider router={router} />
      </AppProviders>,
    ),
  );
  await until(() => workspace.session(SCENE) !== undefined, "the scene");
  await until(
    () => view.querySelector('.rail-row[data-row^="draft:"]') !== null,
    "the drafts",
  );
  await act(() => services.writing.refresh());

  const manuscript = services.manuscript.state.get();
  const writing = services.writing.state.get();
  const bible = services.bible.state.get();
  if (
    manuscript.kind !== "ready" ||
    writing.kind !== "ready" ||
    bible.kind !== "ready"
  )
    throw new Error("the world did not load");
  let download = "";
  (
    await services.writing.download((file) => {
      download = JSON.stringify(file);
    }, new AbortController().signal)
  )._unsafeUnwrap();
  await act(() => services.generation.generateNext(SCENE));
  const writingRequests = requests.splice(0);
  await act(async () => {
    for (const scope of [
      { kind: "world" } as const,
      { kind: "scene", scene: "storm-night" } as const,
    ]) {
      await services.talk.start(
        services.talk.draft(scope),
        "Who lit the lamp?",
        "Does Mara know?",
      );
    }
  });
  const result = {
    order: JSON.stringify([manuscript.view.books, manuscript.view.ungrouped]),
    words: JSON.stringify([
      writingCount(writing, { kind: "world" }),
      ...writing.scenes.map(({ page }) =>
        page.kind === "scene"
          ? writingCount(writing, { kind: "scene", id: page.id })
          : null,
      ),
    ]),
    download,
    drafts:
      view.querySelector('[role="tree"][aria-label="Manuscript"]')?.outerHTML ??
      "",
    continuity: JSON.stringify([
      storyContradictions(bible.story),
      storyGaps(bible.story),
      bible.story.scenes.map((scene) => sceneCheck(bible.story, scene.id)),
    ]),
    writingRequests,
    talkRequests: requests.splice(0),
  };
  await act(async () => root.unmount());
  services.writing.dispose();
  for (const id of workspace.loaded.get()) workspace.session(id)?.dispose();
  view.remove();
  return { result, words: writing.words, treeRequests };
}

async function copyOf(records: WorldRecords) {
  const storage = createMemoryStorage();
  (await storage.restore(records))._unsafeUnwrap();
  return storage;
}

test("a world with story trees gives the same manuscript, checks and requests as one without", async () => {
  const lighthouse = parseWorldFile(
    await Bun.file(
      new URL("../storage/fixtures/lighthouse-v3.json", import.meta.url),
    ).text(),
  )._unsafeUnwrap();
  const world: WorldRecords = {
    ...lighthouse,
    documents: [
      ...lighthouse.documents,
      {
        id: "loose",
        title: "A loose page",
        content: [{ type: "p", id: "x", children: [{ text: "Unplaced." }] }],
        updatedAt: 1,
      },
    ],
  };
  const without = await copyOf(world);
  const withTrees = await copyOf(world);
  const node = (id: string, parent: string | null): TreeCommand => ({
    type: "addNode",
    tree: SCENE,
    node: id,
    parent,
    direction: `${MARK}: what if Mara never lit the lamp on the storm night?`,
    text: `${MARK}. Mara let the lamp go dark. The keeper's log was a lie.`,
  });
  // IDs that match the world's own, so a reader that mixed them would show.
  for (const command of [
    { type: "createTree", tree: SCENE, title: `${MARK} Mara` } as const,
    node("storm-night", null),
    node("mara", "storm-night"),
    node("arrival", null),
    { type: "pruneBranch", tree: SCENE, node: "arrival" } as const,
  ])
    (await runTreeCommand(withTrees, command, 5))._unsafeUnwrap();

  const plain = await derived(without);
  const treed = await derived(withTrees, SCENE);
  expect(treed.result).toEqual(plain.result);
  expect(JSON.stringify(treed.result)).not.toContain(MARK);

  // The comparison isn't of empty results.
  expect(plain.words).toBeGreaterThan(40);
  expect(plain.result.order).toContain("storm-night");
  expect(plain.result.drafts).toContain("A loose page");
  expect(plain.result.download.length).toBeGreaterThan(200);
  expect(plain.result.continuity).toContain("message");
  expect(plain.result.writingRequests).toHaveLength(1);
  expect(plain.result.writingRequests[0]).toContain("Mara");
  expect(plain.result.talkRequests).toHaveLength(2);
  expect(plain.result.talkRequests[0]).toContain("Does Mara know?");
  // The tree was written in, and what was sent for it is kept beside it.
  expect(treed.treeRequests).toHaveLength(1);
  const [tree] = (await loadTrees(withTrees))._unsafeUnwrap().trees;
  const written = tree?.nodes.find(({ text }) => text.endsWith("never lit."));
  expect(written).toBeDefined();
  const sent = await withTrees.requests.load(
    treeRequestId(SCENE, written?.id ?? ""),
  );
  expect(sent._unsafeUnwrap().documentId).toBeNull();
});
