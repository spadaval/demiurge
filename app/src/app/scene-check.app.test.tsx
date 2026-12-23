import { afterEach, expect, test } from "bun:test";
import assert from "node:assert/strict";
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
import { beatsAnnotationId, serializeBeatsRecord } from "./passages-model";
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
  (
    await storage.annotations.save(
      serializeBeatsRecord(
        "prose",
        {
          version: 1,
          anchors: { p1: "b1" },
          beats: [
            {
              id: "b1",
              name: "Discovery",
              summary: "",
              purpose: "Set a trap",
              learns: "A differently worded discovery",
              holdsBack: "A planned secret",
              createdAt: 1,
              updatedAt: 1,
            },
          ],
        },
        1,
      ),
    )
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

async function checkHistory(
  router: ReturnType<typeof createAppRouter>,
  pane: Element,
) {
  await act(async () => router.history.back());
  await until(() => pane.querySelector(".scene-check-link") !== null);
  expect(router.state.location.pathname).toBe("/doc/prose");
  await act(async () => router.history.forward());
  await until(() => pane.querySelector(".scene-check") !== null);
  expect(router.state.location.pathname).toBe("/world");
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
      "Planned scene; no prose document",
    );
    expect(view.querySelector(".scene-check")?.textContent).toContain(
      "Opening time is uncertain",
    );
    expect(view.querySelector(".scene-check")?.textContent).toContain(
      "No viewpoint recorded",
    );
    expect(workspace.loaded.get().size).toBe(0);
    expect((await storage.dump())._unsafeUnwrap()).toEqual(before);
    expect(requests()).toBe(0);
  });

  test(`writing links to the same check, without a tool of its own (${readOnly ? "reader" : "writer"})`, async () => {
    const storage = await seed();
    const { view, requests, router } = await render(
      storage,
      "/doc/prose",
      readOnly,
    );
    expect(view.querySelectorAll(".document-toolbar > button").length).toBe(
      readOnly ? 2 : 6,
    );
    const link = view.querySelector<HTMLAnchorElement>(".scene-check-link");
    expect(link?.getAttribute("href")).toContain("/world?at=scene%3Awritten");
    const before = (await storage.dump())._unsafeUnwrap();
    await act(async () => link?.click());
    await until(() => view.querySelector(".scene-check") !== null);
    await openCheck(view);
    await until(
      () =>
        view
          .querySelector(".scene-check-beats")
          ?.textContent?.includes("A planned secret") === true,
    );
    expect(view.querySelector(".scene-check-beats")?.textContent).toContain(
      "Intends the reader to learn",
    );
    expect(view.querySelector(".scene-check-beats")?.textContent).toContain(
      "A differently worded discovery",
    );
    expect(view.querySelector(".scene-check-body")?.textContent).toContain(
      "withholds The lamp was out",
    );
    expect(view.querySelector(".scene-check-body")?.textContent).not.toContain(
      "reveals A differently worded discovery",
    );
    expect((await storage.dump())._unsafeUnwrap()).toEqual(before);
    await checkHistory(router, view);
    expect(requests()).toBe(0);
  });
}

for (const activation of [
  "click",
  "Ctrl-click",
  "Meta-click",
  "keyboard",
] as const) {
  test(`mirror ${activation} preserves its link until activation and opens in the intended pane`, async () => {
    const storage = await seed();
    const { view, workspace, requests, router } = await render(
      storage,
      "/doc/prose",
    );
    await act(async () =>
      view.querySelector<HTMLButtonElement>(".split-right")?.click(),
    );
    await until(() => view.querySelectorAll(".scene-check-link").length === 2);
    const link = view.querySelector<HTMLAnchorElement>(
      ".document-mirror .scene-check-link",
    );
    assert(link);
    const origin = link.closest<HTMLElement>(".pane");
    assert(origin);
    const originalEditorPane = view
      .querySelector(".prose")
      ?.closest<HTMLElement>(".pane");
    const originalFocus = workspace.tabs.get().activePaneId;
    const before = (await storage.dump())._unsafeUnwrap();
    expect(view.querySelectorAll(".document-toolbar > button")).toHaveLength(6);
    if (activation !== "keyboard") {
      await act(async () =>
        link.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            pointerType: "mouse",
            ctrlKey: activation === "Ctrl-click",
            metaKey: activation === "Meta-click",
          }),
        ),
      );
      expect(link.isConnected).toBe(true);
    }
    await act(async () => link.focus());
    expect(document.activeElement).toBe(link);
    expect(link.isConnected).toBe(true);
    expect(workspace.tabs.get().activePaneId).toBe(originalFocus);
    expect(view.querySelectorAll(".prose")).toHaveLength(1);
    expect(view.querySelector(".prose")?.closest(".pane")).toBe(
      originalEditorPane,
    );
    if (activation === "keyboard") {
      await act(async () =>
        link.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
        ),
      );
      // happy-dom does not synthesize the browser's Enter click. The lead
      // checks native Tab/Enter; here the same focused node must survive.
      expect(document.activeElement).toBe(link);
    } else {
      for (const type of ["mousedown", "pointerup", "mouseup"]) {
        await act(async () =>
          link.dispatchEvent(new MouseEvent(type, { bubbles: true })),
        );
        expect(link.isConnected).toBe(true);
      }
    }
    await act(async () =>
      link.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          detail: activation === "keyboard" ? 0 : 1,
          ctrlKey: activation === "Ctrl-click",
          metaKey: activation === "Meta-click",
        }),
      ),
    );
    await until(() => view.querySelector(".scene-check") !== null);
    const target = view.querySelector(".scene-check")?.closest(".pane");
    if (activation === "click" || activation === "keyboard")
      expect(target).toBe(origin);
    else expect(target).toBe(originalEditorPane);
    await openCheck(view);
    expect(view.querySelector(".scene-check-body")?.textContent).toContain(
      "Typed disclosures and withheld material",
    );
    expect((await storage.dump())._unsafeUnwrap()).toEqual(before);
    if (activation === "click" || activation === "keyboard")
      await checkHistory(router, origin);
    expect(requests()).toBe(0);
  });
}

for (const sameScene of [false, true]) {
  test(`mirror history starts at its own prose with a third pane on ${sameScene ? "the same scene" : "World home"}`, async () => {
    const storage = await seed();
    const { view, workspace, router, requests } = await render(
      storage,
      "/doc/prose",
    );
    for (const count of [2, 3]) {
      await act(async () => workspace.commands.splitRight());
      await until(
        () => view.querySelectorAll(".scene-check-link").length === count,
      );
    }
    await act(async () => {
      if (sameScene)
        await router.navigate({
          to: "/world",
          search: { at: "scene:written" },
        });
      else await router.navigate({ to: "/overview" });
    });
    const third = view.querySelector('.pane[data-focused="true"]');
    const other = sameScene ? ".scene-check" : ".home-next";
    assert(third);
    await until(() => third.querySelector(other) !== null);
    const link = view.querySelector<HTMLAnchorElement>(
      ".document-mirror .scene-check-link",
    );
    const origin = link?.closest(".pane");
    assert(link && origin && origin !== third);
    const before = (await storage.dump())._unsafeUnwrap();
    await act(async () => link.focus());
    expect(link.isConnected).toBe(true);
    await act(async () => link.click());
    await until(() => origin.querySelector(".scene-check") !== null);
    expect(origin.getAttribute("data-focused")).toBe("true");
    await checkHistory(router, origin);
    expect(third.querySelector(other)).not.toBeNull();
    expect((await storage.dump())._unsafeUnwrap()).toEqual(before);
    expect(requests()).toBe(0);
  });
}

test("ordinary mirror prose still transfers the single live editor", async () => {
  const { view, workspace } = await render(await seed(), "/doc/prose");
  await act(async () =>
    view.querySelector<HTMLButtonElement>(".split-right")?.click(),
  );
  await until(() => view.querySelector(".document-mirror") !== null);
  const prose = view.querySelector<HTMLElement>(".mirror-prose");
  assert(prose);
  const pane = prose.closest<HTMLElement>(".pane");
  assert(pane);
  await act(async () =>
    prose.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }),
    ),
  );
  const paneId = pane.dataset.paneId;
  assert(paneId);
  expect(workspace.tabs.get().activePaneId).toBe(paneId);
  expect(view.querySelectorAll(".prose")).toHaveLength(1);
  expect(pane.querySelector(".prose")).not.toBeNull();
  expect(view.querySelectorAll(".document-mirror")).toHaveLength(1);
  expect(view.querySelectorAll(".document-toolbar > button")).toHaveLength(6);
});

test("absent notes are distinct from unreadable notes and explicit retry reads a later save", async () => {
  const storage = await seed();
  const saved = (
    await storage.annotations.load(beatsAnnotationId("prose"))
  )._unsafeUnwrap();
  (await storage.annotations.delete(saved.id))._unsafeUnwrap();
  const { view, services } = await render(storage, "/world?at=scene:written");
  await openCheck(view);
  await until(
    () =>
      view
        .querySelector(".scene-check-beats")
        ?.textContent?.includes("No saved beat intentions.") === true,
  );
  expect(view.querySelector(".scene-check-beats")?.textContent).not.toContain(
    "could not be read",
  );
  await act(async () => {
    (
      await services.bible.storage.annotations.save({ ...saved, data: null })
    )._unsafeUnwrap();
    await services.bible.refresh();
  });
  await until(
    () =>
      view
        .querySelector(".scene-check-beats")
        ?.textContent?.includes("unreadable") === true,
  );
  (await storage.annotations.save(saved))._unsafeUnwrap();
  await act(async () =>
    [...view.querySelectorAll<HTMLButtonElement>(".scene-check button")]
      .find((b) => b.textContent === "Try reading saved notes again")
      ?.click(),
  );
  await until(
    () =>
      view
        .querySelector(".scene-check-beats")
        ?.textContent?.includes("A planned secret") === true,
  );
});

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
        d.querySelector("summary")?.textContent === "Prior reader disclosures",
    )?.textContent ?? "";
  expect(reader()).toContain("reveals in A planned scene");
  await act(async () => {
    (
      await services.bible.execute({ type: "moveScene", id: "plan", index: 1 })
    )._unsafeUnwrap();
    await services.bible.refresh();
  });
  expect(reader()).toContain("No prior disclosures recorded");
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
  expect(reader()).toContain("reveals in A planned scene");
  await act(async () => {
    (
      await services.bible.execute({ type: "removeScene", id: "written" })
    )._unsafeUnwrap();
    await services.bible.refresh();
  });
  expect(view.querySelector(".scene-check-body")).toBeNull();
});

for (const failure of [
  "missing prose",
  "unreadable prose",
  "unreadable notes",
  "failed notes",
  "failed prose",
] as const) {
  test(`a check handles ${failure} without writing`, async () => {
    const base = await seed();
    if (failure === "missing prose")
      (await base.documents.delete("prose"))._unsafeUnwrap();
    if (failure === "unreadable prose")
      (
        await base.documents.save({
          id: "prose",
          title: "Bad prose",
          content: { invalid: true },
          updatedAt: 1,
        })
      )._unsafeUnwrap();
    if (failure === "unreadable notes")
      (
        await base.annotations.save({
          id: beatsAnnotationId("prose"),
          documentId: "prose",
          kind: "passage_beats",
          data: null,
          updatedAt: 1,
        })
      )._unsafeUnwrap();
    const storage: StorageAdapter = {
      ...base,
      close: () => {},
      documents: {
        ...base.documents,
        load: (id) =>
          failure === "failed prose"
            ? errAsync({
                kind: "failure",
                operation: "load",
                message: "Read failed",
                cause: null,
              })
            : base.documents.load(id),
      },
      annotations: {
        ...base.annotations,
        load: (id) =>
          failure === "failed notes"
            ? errAsync({
                kind: "failure",
                operation: "load",
                message: "Read failed",
                cause: null,
              })
            : base.annotations.load(id),
      },
    };
    const { view, workspace, requests } = await render(
      storage,
      "/world?at=scene:written",
    );
    const before = (await storage.dump())._unsafeUnwrap();
    await openCheck(view);
    const notice =
      failure === "missing prose"
        ? "The linked prose is missing"
        : failure === "unreadable prose"
          ? "Saved prose is unreadable"
          : failure === "unreadable notes"
            ? "Saved beat intentions are unreadable"
            : failure === "failed notes"
              ? "Saved beat intentions could not be read"
              : "Saved prose could not be read";
    await until(
      () =>
        view
          .querySelector(".scene-check-beats")
          ?.textContent?.includes(notice) === true,
    );
    expect(view.querySelector(".scene-check-body")?.textContent).toContain(
      "withholds The lamp was out",
    );
    expect(workspace.loaded.get().size).toBe(0);
    expect((await storage.dump())._unsafeUnwrap()).toEqual(before);
    expect(requests()).toBe(0);
  });
}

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
        (text) => text?.startsWith("Begins ") || text?.startsWith("Ends "),
      );
  expect(changes()).toHaveLength(3);
  expect(changes().join(" ")).toContain("fact:lamp:then");
  expect(changes().join(" ")).toContain("event:then:discovery");
  await act(async () => services.bible.refresh());
  expect(changes()).toHaveLength(3);
});
