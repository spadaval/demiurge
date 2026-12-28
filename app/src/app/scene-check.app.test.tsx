import { afterEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync, okAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { applyStoryCommand, type StoryCommand } from "~/story/commands";
import { saveStory } from "~/story/store";
import { newStory } from "~/story/story";
import { createStorageConnection } from "~/workspace/connection";
import type { KeyValueStore } from "~/workspace/tabs";
import { createWorkspace } from "~/workspace/workspace";
import { AppProviders } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
let container: HTMLElement | undefined;
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

const keyValue = (): KeyValueStore => {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
  };
};
const settle = () => act(() => new Promise((r) => setTimeout(r, 5)));
async function until(done: () => boolean) {
  for (let i = 0; i < 80 && !done(); i++) await settle();
  expect(done()).toBe(true);
}
const commands: StoryCommand[] = [
  { type: "addScene", id: "plan", title: "A planned scene", summary: "" },
  { type: "addScene", id: "written", title: "A written scene", summary: "" },
  { type: "setSceneDocument", id: "written", documentId: "prose" },
  { type: "addFact", id: "lamp", text: "The lamp was out", about: [] },
  {
    type: "setSceneLinks",
    id: "written",
    how: "withholds",
    refs: [{ kind: "fact", id: "lamp" }],
  },
];

async function seed() {
  const storage = createMemoryStorage();
  const story = commands.reduce(
    (s, c) => applyStoryCommand(s, c)._unsafeUnwrap().story,
    newStory("Check evidence"),
  );
  (await saveStory(storage, story, 1))._unsafeUnwrap();
  (
    await storage.documents.save({
      id: "prose",
      title: "Prose",
      content: [{ type: "p", id: "p1", children: [{ text: "It was foggy." }] }],
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  return storage;
}

async function render(
  storage: StorageAdapter,
  path: string,
  readOnly = false,
  worldId = "check",
) {
  const workspace = createWorkspace({
    worldId,
    connection: createStorageConnection(storage, () => okAsync(storage)),
    tabStore: keyValue(),
    readOnly,
    saveDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  let requests = 0;
  const services = await createAppServices({
    workspace,
    keyValue: keyValue(),
    layerSource: createLayerSource(),
    environment: {
      role: readOnly ? "reader" : "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: null,
    },
    fetch: async () => {
      requests++;
      throw new Error("No model call authorized by this check");
    },
  });
  const router = createAppRouter(
    workspace,
    createMemoryHistory({ initialEntries: [path] }),
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root?.render(
      <AppProviders services={services}>
        <RouterProvider router={router} />
      </AppProviders>,
    ),
  );
  const view = container;
  await until(() => view.querySelector(".scene-check, .prose") !== null);
  return { view, services, workspace, router, requests: () => requests };
}

async function openCheck(view: HTMLElement) {
  const details = view.querySelector<HTMLDetailsElement>(".scene-check");
  expect(details).not.toBeNull();
  await act(async () => {
    if (!details) return;
    details.open = true;
    details.dispatchEvent(new Event("toggle"));
  });
  await until(() => view.querySelector(".scene-check-body") !== null);
  await settle();
}

for (const readOnly of [false, true]) {
  test(`a planned scene check is on demand without creating a session or document (${readOnly ? "reader" : "writer"})`, async () => {
    const storage = await seed();
    const { view, workspace, requests } = await render(
      storage,
      "/world?at=scene:plan",
      readOnly,
    );
    const before = (await storage.dump())._unsafeUnwrap();
    expect(view.querySelector(".scene-check-body")).toBeNull();
    await openCheck(view);
    expect(view.querySelector(".scene-check")?.textContent).toContain(
      "Nothing in this scene is placed in time yet",
    );
    expect(view.querySelector(".scene-check")?.textContent).toContain(
      "No viewpoint is set",
    );
    expect(workspace.loaded.get().size).toBe(0);
    expect((await storage.dump())._unsafeUnwrap()).toEqual(before);
    expect(requests()).toBe(0);
  });

  test(`a written scene has the same check in its Details, beside its text (${readOnly ? "reader" : "writer"})`, async () => {
    const storage = await seed();
    const { view, requests, router, workspace } = await render(
      storage,
      "/doc/prose",
      readOnly,
    );
    const ways = () => [
      ...view.querySelectorAll<HTMLElement>(".document-ways button"),
    ];
    expect(
      ways().map((b) => b.getAttribute("aria-label") ?? b.textContent),
    ).toEqual([
      ...(readOnly ? [] : ["Check scene"]),
      "Details",
      ...(readOnly ? [] : ["Simulate"]),
      "History",
    ]);
    const before = (await storage.dump())._unsafeUnwrap();
    await act(async () =>
      ways()
        .find((b) => b.textContent === "Details")
        ?.click(),
    );
    await openCheck(view);
    expect(view.querySelector(".scene-check-body")?.textContent).toContain(
      "The lamp was out: held back",
    );
    expect((await storage.dump())._unsafeUnwrap()).toEqual(before);
    // An old address of its record leads to the same place, in the same tab.
    await act(() =>
      router.navigate({ to: "/world", search: { at: "scene:written" } }),
    );
    await until(() => router.state.location.pathname === "/doc/prose");
    expect(workspace.tabs.get().open).toEqual(["prose"]);
    expect(view.querySelector(".scene-details")).not.toBeNull();
    expect(requests()).toBe(0);
  });
}

test("an open check follows disclosure moves, removal and restoration", async () => {
  const { view, services } = await render(
    await seed(),
    "/world?at=scene:written",
  );
  await openCheck(view);
  await act(async () => {
    (
      await services.bible.execute({
        type: "setSceneLinks",
        id: "plan",
        how: "reveals",
        refs: [{ kind: "fact", id: "lamp" }],
      })
    )._unsafeUnwrap();
    await services.bible.refresh();
  });
  const reader = () =>
    [...view.querySelectorAll(".scene-check-body > details")].find(
      (d) =>
        d.querySelector("summary")?.textContent === "What the reader knows",
    )?.textContent ?? "";
  expect(reader()).toContain("revealed in A planned scene");
  await act(async () => {
    (
      await services.bible.execute({ type: "moveScene", id: "plan", index: 1 })
    )._unsafeUnwrap();
    await services.bible.refresh();
  });
  expect(reader()).toContain("Nothing yet.");
  await act(async () => {
    (
      await services.bible.execute({ type: "moveScene", id: "plan", index: 0 })
    )._unsafeUnwrap();
    (
      await services.bible.execute({ type: "removeScene", id: "plan" })
    )._unsafeUnwrap();
    await services.bible.refresh();
  });
  expect(reader()).not.toContain("A planned scene");
  await act(async () => {
    (
      await services.bible.execute({ type: "restoreScene", id: "plan" })
    )._unsafeUnwrap();
    await services.bible.refresh();
  });
  expect(reader()).toContain("revealed in A planned scene");
  await act(async () => {
    (
      await services.bible.execute({ type: "removeScene", id: "written" })
    )._unsafeUnwrap();
    await services.bible.refresh();
  });
  expect(view.querySelector(".scene-check-body")).toBeNull();
});

test("a scene whose prose is gone opens on its page, with the check", async () => {
  const storage = await seed();
  (await storage.documents.delete("prose"))._unsafeUnwrap();
  const { view, workspace, router } = await render(
    storage,
    "/world?at=scene:plan",
  );
  const before = (await storage.dump())._unsafeUnwrap();
  const row = [...view.querySelectorAll<HTMLElement>(".rail a")].find((a) =>
    a.textContent?.includes("A written scene"),
  );
  await act(async () => row?.click());
  await until(
    () => view.querySelector(".sheet-title")?.textContent === "A written scene",
  );
  expect(router.state.location.search).toEqual({ at: "scene:written" });
  expect(view.querySelector(".page-meta")?.textContent).toContain(
    "its prose document was removed",
  );
  await openCheck(view);
  expect(view.querySelector(".scene-check-body")?.textContent).toContain(
    "The lamp was out: held back",
  );
  // An old address of the text leads there too.
  await act(() =>
    router.navigate({
      to: "/doc/$documentId",
      params: { documentId: "prose" },
    }),
  );
  await until(() => router.state.location.pathname === "/world");
  expect(router.state.location.search).toEqual({ at: "scene:written" });
  expect(workspace.tabs.get().open).not.toContain("prose");
  expect(workspace.loaded.get().size).toBe(0);
  expect((await storage.dump())._unsafeUnwrap()).toEqual(before);
});

test("prose removed after it was listed doesn't send its scene back and forth", async () => {
  const storage = await seed();
  const { view, router } = await render(storage, "/world?at=scene:plan");
  (await storage.documents.delete("prose"))._unsafeUnwrap();
  await act(() =>
    router.navigate({ to: "/world", search: { at: "scene:written" } }),
  );
  await until(
    () => view.querySelector(".sheet-title")?.textContent === "A written scene",
  );
  await settle();
  expect(router.state.location.search).toEqual({ at: "scene:written" });
});

test("failed story reads withhold the old check until a successful retry", async () => {
  const base = await seed();
  let failed = false;
  const storage: StorageAdapter = {
    ...base,
    close: () => {},
    storyRecords: {
      ...base.storyRecords,
      list: () =>
        failed
          ? errAsync({
              kind: "failure",
              operation: "list",
              message: "Cannot read current records",
              cause: null,
            })
          : base.storyRecords.list(),
    },
  };
  const { view, services } = await render(storage, "/world?at=scene:written");
  await openCheck(view);
  failed = true;
  await act(async () => {
    await services.bible.refresh();
  });
  expect(view.querySelector(".scene-check-body")).toBeNull();
  expect(view.querySelector(".scene-check")?.textContent).toContain(
    "Cannot read current records",
  );
  failed = false;
  await act(async () => {
    await services.bible.refresh();
  });
  await until(() => view.querySelector(".scene-check-body") !== null);
});

test("renders every persisted colon-ID change and collapses the repeated version account", async () => {
  const storage = await seed();
  const { view, services } = await render(storage, "/world?at=scene:written");
  const extra: StoryCommand[] = [
    { type: "addActor", id: "mara", name: "Mara", kind: "person", notes: "" },
    { type: "setSceneViewpoint", id: "written", actor: "mara" },
    { type: "addEvent", id: "then:discovery", label: "Earlier", summary: "" },
    { type: "addEvent", id: "discovery", label: "Discovery", summary: "" },
    {
      type: "constrain",
      id: "sequence",
      a: "then:discovery",
      b: "discovery",
      relation: "before",
    },
    {
      type: "setSceneEvents",
      id: "written",
      depicts: ["then:discovery", "discovery"],
    },
    { type: "addFact", id: "lamp:then", text: "Green lamp", about: [] },
    {
      type: "addKnowledge",
      id: "one",
      actor: "mara",
      what: { kind: "fact", id: "lamp" },
      how: "knows",
      since: "then:discovery",
    },
    {
      type: "addKnowledge",
      id: "two",
      actor: "mara",
      what: { kind: "fact", id: "lamp:then" },
      how: "knows",
      since: "discovery",
    },
    {
      type: "addVersion",
      id: "fog",
      event: "then:discovery",
      text: "The fog account",
      by: ["mara"],
    },
    {
      type: "addKnowledge",
      id: "account",
      actor: "mara",
      what: { kind: "version", id: "fog" },
      how: "believes",
      until: "discovery",
    },
  ];
  await act(async () => {
    for (const command of extra)
      (await services.bible.execute(command))._unsafeUnwrap();
  });
  await openCheck(view);
  const changes = () =>
    [...view.querySelectorAll(".scene-check-body li")]
      .map((li) => li.textContent)
      .filter(
        (text) => text?.startsWith("Starts ") || text?.startsWith("Stops "),
      );
  expect(changes()).toHaveLength(3);
  expect(changes().join(" ")).toContain("Green lamp");
  expect(changes().join(" ")).toContain("Earlier");
  await act(async () => services.bible.refresh());
  expect(changes()).toHaveLength(3);
});
