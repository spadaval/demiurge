import { afterEach, beforeEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { seedDemoWorld } from "~/demo/ninefold";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { openWorldRegistry } from "~/storage/world-registry";
import { loadStory, saveStory } from "~/story/store";
import { newStory } from "~/story/story";
import {
  chooseMenuItem,
  menuLabels,
  openMenu,
  press,
  showHalf,
} from "~/test/rail";
import { createStorageConnection } from "~/workspace/connection";
import type { Scheduler } from "~/workspace/document-session";
import { activeTab, type KeyValueStore } from "~/workspace/tabs";
import { createWorkspace } from "~/workspace/workspace";
import { preventSwitch } from "./history-control";
import { AppProviders, type AppServices } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
import { HOME_FIELDS } from "./world-home";
import { createWorldManagement } from "./world-management";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
let container: HTMLElement | undefined;
const realRect = HTMLElement.prototype.getBoundingClientRect;
beforeEach(() => {
  HTMLElement.prototype.getBoundingClientRect = function () {
    const rect = realRect.call(this);
    return this.classList.contains("panes")
      ? ({ ...rect.toJSON(), width: 1600, right: 1600 } as DOMRect)
      : rect;
  };
});
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  HTMLElement.prototype.getBoundingClientRect = realRect;
});
function keyValue(): KeyValueStore {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
}
async function until(check: () => boolean, what = "condition") {
  for (let i = 0; i < 100 && !check(); i++)
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  if (!check()) throw Error(`Timed out waiting for ${what}`);
}
function deferred() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
async function render({
  storage = createMemoryStorage(),
  path = "/overview",
  tabs = keyValue(),
  readOnly = false,
  demo = false,
  named = false,
  schedule,
}: {
  storage?: StorageAdapter;
  path?: string;
  tabs?: KeyValueStore;
  readOnly?: boolean;
  demo?: boolean;
  named?: boolean;
  schedule?: Scheduler;
} = {}) {
  act(() => root?.unmount());
  container?.remove();
  const registry = (
    await openWorldRegistry({ factory: new IDBFactory() })
  )._unsafeUnwrap();
  const row = (await registry.allocate("Harbor", "empty"))._unsafeUnwrap();
  (await registry.ready(row.id))._unsafeUnwrap();
  // A stable test ID also exercises restored pane keys across service lifetimes.
  const id = named ? row.id : "home-test";
  const worlds = createWorldManagement({
    registry,
    current: { id, role: readOnly ? "reader" : "writer" },
  });
  const workspace = createWorkspace({
    worldId: id,
    connection: createStorageConnection(storage, () => okAsync(storage)),
    tabStore: tabs,
    readOnly,
    saveDelayMs: 60000,
    ...(schedule ? { schedule } : {}),
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  const services = await createAppServices({
    workspace,
    keyValue: keyValue(),
    layerSource: createLayerSource(),
    environment: {
      role: readOnly ? "reader" : "writer",
      persistence: "granted",
      storage: demo ? "memory" : "indexeddb",
      worldName: named ? "Harbor" : null,
    },
    ...(named ? { worlds } : {}),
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
  await until(() => container?.querySelector(".home") !== null);
  return {
    view: container,
    services,
    workspace,
    router,
    storage,
    registry,
    id,
  };
}
function field(view: ParentNode, label: string) {
  const found = [
    ...view.querySelectorAll<HTMLLabelElement>(".home .page-field label"),
  ].find((l) => l.textContent === label);
  const input = document.getElementById(found?.htmlFor ?? "");
  if (
    !(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)
  )
    throw Error(`Missing ${label}`);
  return input;
}
async function type(
  input: HTMLInputElement | HTMLTextAreaElement,
  value: string,
) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(input),
      "value",
    )?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function button(view: ParentNode, name: string) {
  const found = [...view.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.textContent?.trim() === name,
  );
  if (!found) throw Error(`Missing ${name}`);
  return found;
}
async function save(view: ParentNode, label: string) {
  await act(async () => button(view, `Save ${label.toLowerCase()}`).click());
}
async function depart(services: AppServices, action: () => boolean) {
  let result = false;
  await act(async () => {
    result = await services.appUpdate.leave(action);
  });
  return result;
}

const home = (view: ParentNode) => {
  const found = view.querySelector<HTMLElement>(".home");
  if (!found) throw Error("No home");
  return found;
};
/** The world's count, in the home's meta line. */
const countOf = (view: ParentNode, whose: "Current" | "Saved" = "Current") =>
  view.querySelector<HTMLElement>(
    `[aria-label="${whose} manuscript word count"]`,
  );
/** Another tab's saves are read when this one is looked at again. */
const lookAgain = () => window.dispatchEvent(new Event("focus"));
/** One scene of two words, saved before the app opens. */
async function seedScene(storage: StorageAdapter) {
  (
    await storage.documents.save({
      id: "seed",
      title: "",
      updatedAt: 1,
      content: [{ type: "p", id: "seed", children: [{ text: "Two words" }] }],
    })
  )._unsafeUnwrap();
  (
    await saveStory(storage, {
      ...newStory(""),
      scenes: [
        {
          id: "seed",
          title: "Seed",
          summary: "",
          actors: [],
          depicts: [],
          pressures: [],
          reveals: [],
          implies: [],
          withholds: [],
          plants: [],
          paysOff: [],
          documentId: "seed",
        },
      ],
    })
  )._unsafeUnwrap();
}

const homeLink = (view: ParentNode) =>
  view.querySelector('.rail a[href="/overview"]');

for (const path of ["/", "/overview"]) {
  test(`World home opens empty and demo worlds at ${path}, with the saved address`, async () => {
    const empty = await render({ path });
    expect(empty.view.querySelector(".home-title")?.textContent).toBe(
      "Untitled world",
    );
    expect(homeLink(empty.view)?.getAttribute("aria-current")).toBe("page");
    expect(
      empty.view.querySelector(".overview-tab, .tab-title")?.textContent,
    ).toBe("World home");
    expect(button(home(empty.view), "New scene").disabled).toBe(false);
    expect(button(home(empty.view), "New article").disabled).toBe(false);
    const demo = await seedDemoWorld("demo", { allLayers: false });
    const seeded = await render({ storage: demo.storage, path, demo: true });
    expect(
      seeded.view.querySelector(".home-next .button-primary")?.textContent,
    ).toContain("Continue");
    expect(
      seeded.view.querySelector('[aria-label="Recent writing"] a'),
    ).not.toBeNull();
    expect(seeded.view.querySelector('[aria-label="World name"]')).toBeNull();
  });
}

test("the first edit reaches its input before keeping a World home preview", async () => {
  const f = await render({ named: true });
  const input = field(f.view, "World name");
  // A native input event permits React to render between capture and bubble.
  // Keeping a preview during capture restores the old controlled value before
  // onChange can read the first character or paste. act batches those renders.
  let previewAtTarget: string | undefined;
  input.addEventListener(
    "input",
    () => {
      previewAtTarget = f.workspace.tabs.get().panes[0]?.preview;
    },
    { once: true },
  );
  await type(input, "Pasted name");
  expect(previewAtTarget).toBe("sheet:overview");
  expect(f.workspace.tabs.get().panes[0]?.preview).toBeUndefined();
  expect(f.services.home.field("name").state.get().text).toBe("Pasted name");
});

test("World home resumes a started scene while the first link refresh is held", () =>
  checkFirstLink(false));

test("a timeline failure preserves the Wiki and a started scene before and after retry", () =>
  checkFirstLink(true));

async function checkFirstLink(timelineFails: boolean) {
  const base = createMemoryStorage();
  let fail = timelineFails;
  const release = deferred();
  let hold = false;
  const storage: StorageAdapter = {
    ...base,
    close() {},
    timelines: {
      ...base.timelines,
      load: (id) =>
        fail
          ? errAsync({
              kind: "failure",
              operation: "load",
              message: "Timeline offline",
              cause: null,
            })
          : base.timelines.load(id),
    },
    batch: (writes) =>
      base.batch(writes).map((result) => {
        if (writes.some((w) => w.kind === "saveDocument")) hold = true;
        return result;
      }),
    storyRecords: {
      ...base.storyRecords,
      list: () =>
        hold
          ? ResultAsync.fromSafePromise(release.promise).andThen(() =>
              base.storyRecords.list(),
            )
          : base.storyRecords.list(),
    },
  };
  const f = await render({ storage });
  await act(async () => {
    (
      await f.services.bible.execute({
        type: "addEntity",
        id: "port",
        name: "Old Port",
        kind: "place",
        notes: "",
      })
    )._unsafeUnwrap();
    (
      await f.services.bible.execute({
        type: "addScene",
        id: "planned",
        title: "Quiet",
        summary: "",
      })
    )._unsafeUnwrap();
    await f.services.bible.refresh();
  });
  try {
    let id = "";
    await act(async () => {
      id = (await f.services.manuscript.startProse("planned"))._unsafeUnwrap()
        .documentId;
      (await f.workspace.refreshDocuments())._unsafeUnwrap();
    });
    await until(() => !!f.view.querySelector(".document-head"));
    expect(f.view.querySelector(".document-removal")).toBeNull();
    await act(() => f.router.navigate({ to: "/overview" }));
    await until(() => !!f.view.querySelector(".home"));
    const stale = f.services.bible.state.get();
    expect(
      stale.kind === "ready" && stale.story.scenes[0]?.documentId,
    ).toBeUndefined();
    expect(f.view.querySelector(".home-next a")?.getAttribute("href")).toBe(
      `/doc/${id}`,
    );
    expect(f.view.querySelector(".home-next a")?.textContent).toBe(
      "Continue Quiet",
    );
    await showHalf(f.view, "World");
    expect(f.view.querySelector("#sidebar")?.textContent).toContain("Old Port");
    if (fail) {
      expect(f.view.querySelector(".home [role=alert]")?.textContent).toContain(
        "Timeline offline",
      );
      expect(f.view.querySelector(".home")?.textContent).not.toContain(
        "Nothing is written",
      );
    }
  } finally {
    hold = false;
    release.resolve();
    await act(async () => {
      await f.services.bible.refresh();
    });
  }
  if (fail) {
    fail = false;
    await act(async () => button(f.view, "Try again").click());
    await until(() => !f.view.querySelector(".home [role=alert]"));
    expect(f.view.querySelector(".home-state")?.textContent).toBe(
      "Scene 1 · just now",
    );
    expect(f.view.querySelector(".home-next a")?.textContent).toBe(
      "Continue Quiet",
    );
  }
}

test("every authored field saves, clears and reloads independently", async () => {
  const f = await render();
  expect(f.workspace.tabs.get().panes[0]?.preview).toBe("sheet:overview");
  for (const [key, label] of HOME_FIELDS) {
    await type(field(f.view, label), `My ${label}`);
    expect(f.workspace.tabs.get().panes[0]?.preview).toBeUndefined();
    await save(f.view, label);
    await until(() => !f.services.home.field(key).state.get().dirty);
  }
  const story = (await loadStory(f.storage))._unsafeUnwrap();
  for (const [key, label] of HOME_FIELDS)
    expect(story[key]).toBe(`My ${label}`);
  const reloaded = await render({ storage: f.storage });
  for (const [key, label] of HOME_FIELDS) {
    expect(field(reloaded.view, label).value).toBe(`My ${label}`);
    await type(field(reloaded.view, label), "");
    await save(reloaded.view, label);
    await until(() => !reloaded.services.home.field(key).state.get().dirty);
    const latest = (await loadStory(f.storage))._unsafeUnwrap();
    expect(latest[key]).toBe(key === "premise" ? "" : undefined);
  }
  const cleared = await render({ storage: f.storage });
  for (const [, label] of HOME_FIELDS)
    expect(field(cleared.view, label).value).toBe("");
});

test("home and switcher rename publish the registry name everywhere, including the JSON filename", async () => {
  const f = await render({ named: true });
  await type(field(f.view, "World name"), "The New Harbor");
  await save(f.view, "World name");
  await until(() => f.services.home.name.get() === "The New Harbor");
  expect(f.view.querySelector(".rail-world")?.textContent).toContain(
    "The New Harbor",
  );
  expect(f.view.querySelector(".tab-title")?.textContent).toBe(
    "The New Harbor",
  );
  expect(
    (await f.services.worldFile.export({ history: false }))._unsafeUnwrap()
      .name,
  ).toStartWith("the-new-harbor-");
  await openMenu(f.view, "Switch worlds");
  await until(() => menuLabels().length > 0);
  await chooseMenuItem("Manage worlds…");
  const dialog = document.querySelector<HTMLDialogElement>(".world-dialog");
  if (!dialog) throw Error("Missing worlds dialog");
  await until(() => !!dialog.querySelector("[data-world]"));
  await openMenu(dialog, "Actions for The New Harbor");
  await chooseMenuItem("Rename");
  const rename = dialog.querySelector<HTMLInputElement>(".inline-rename");
  if (!rename) throw Error("Missing rename field");
  await type(rename, "Harbor at Dawn");
  await press(rename, "Enter");
  await until(() => f.services.home.name.get() === "Harbor at Dawn");
  expect(field(f.view, "World name").value).toBe("Harbor at Dawn");
  expect(f.view.querySelector(".tab-title")?.textContent).toBe(
    "Harbor at Dawn",
  );
  expect(
    (await f.services.worldFile.export({ history: false }))._unsafeUnwrap()
      .name,
  ).toStartWith("harbor-at-dawn-");
  expect((await f.registry.list())._unsafeUnwrap()[0]?.name).toBe(
    "Harbor at Dawn",
  );
  // A checkout only replaces story data. The local registry name survives.
  await act(async () => {
    (
      await saveStory(f.services.bible.storage, newStory("Old premise"), 1)
    )._unsafeUnwrap();
    await f.services.bible.refresh();
  });
  expect(field(f.view, "World name").value).toBe("Harbor at Dawn");
  await act(async () => button(dialog, "").click());
});

test("a refused registry rename retains its name and recoverable input; readers cannot rename", async () => {
  const f = await render({ named: true });
  await act(async () => {
    (await f.registry.remove(f.id))._unsafeUnwrap();
  });
  await type(field(f.view, "World name"), "Refused");
  await save(f.view, "World name");
  await until(() => f.services.home.field("name").state.get().problem !== null);
  expect(f.services.home.name.get()).toBe("Harbor");
  expect(field(f.view, "World name").value).toBe("Refused");
  expect(f.view.querySelector(".tab-title")?.textContent).toBe("Harbor");
  expect(
    (await f.services.worldFile.export({ history: false }))._unsafeUnwrap()
      .name,
  ).toStartWith("harbor-");
  const reader = await render({ named: true, readOnly: true });
  expect(reader.view.querySelector('[aria-label="World name"]')).toBeNull();
  expect(field(reader.view, "Summary").readOnly).toBe(true);
  expect(reader.view.querySelector(".home-first")).toBeNull();
});

test("shared fields keep newer typing through a held write, pane focus, replacement and reload", async () => {
  const base = createMemoryStorage();
  const arrived = deferred(),
    release = deferred();
  let hold = false;
  const storage: StorageAdapter = {
    ...base,
    close() {},
    batch: (writes) => {
      if (!hold || !writes.some((w) => w.kind === "saveStoryRecord"))
        return base.batch(writes);
      hold = false;
      arrived.resolve();
      return ResultAsync.fromSafePromise(release.promise).andThen(() =>
        base.batch(writes),
      );
    },
  };
  const tabs = keyValue();
  const f = await render({ storage, tabs });
  await act(async () =>
    f.view.querySelector<HTMLButtonElement>(".split-right")?.click(),
  );
  await until(() => f.view.querySelectorAll(".home").length === 2);
  const [firstHome, secondHome] = [
    ...f.view.querySelectorAll<HTMLElement>(".home"),
  ];
  if (!firstHome || !secondHome) throw Error("Expected both home sheets");
  await type(field(firstHome, "Summary"), "First save");
  expect(field(secondHome, "Summary").value).toBe("First save");
  expect(f.workspace.tabs.get().panes.every((p) => !p.preview)).toBe(true);
  hold = true;
  await save(firstHome, "Summary");
  await arrived.promise;
  await type(field(secondHome, "Summary"), "Newer typing");
  await type(field(secondHome, "Genre"), "Keep this separately");
  expect(preventSwitch(f.services)).toContain("World home");
  expect(await depart(f.services, () => true)).toBe(false);
  expect(f.services.appUpdate.state.get().blockedReason).toContain("saving");
  release.resolve();
  await until(() => !f.services.home.field("summary").state.get().saving);
  expect(field(firstHome, "Summary").value).toBe("Newer typing");
  expect((await loadStory(base))._unsafeUnwrap().summary).toBe("First save");
  // Both home sheets can unmount without surrendering the draft.
  await act(async () => {
    for (const p of f.workspace.tabs.get().panes) {
      f.workspace.commands.focusPane(p.id);
      f.workspace.commands.showTab("sheet:trash");
    }
  });
  expect(f.view.querySelector(".home")).toBeNull();
  await act(() => f.router.navigate({ to: "/overview" }));
  await until(() => f.view.querySelector(".home") !== null);
  expect(field(f.view, "Summary").value).toBe("Newer typing");
  await save(f.view, "Summary");
  await save(f.view, "Genre");
  await until(() => !f.services.home.hasPending());
  expect(preventSwitch(f.services)).toBeNull();
  expect(await depart(f.services, () => false)).toBe(false);
  const reloaded = await render({ storage: base, tabs, path: "/" });
  expect(field(reloaded.view, "Summary").value).toBe("Newer typing");
  expect(field(reloaded.view, "Genre").value).toBe("Keep this separately");
});

test("a rejected field stays visible after tab replacement and blocks departure until saved or discarded", async () => {
  const base = createMemoryStorage();
  let refuse = false;
  const storage: StorageAdapter = {
    ...base,
    close() {},
    batch: (writes) =>
      refuse
        ? errAsync({
            kind: "failure",
            operation: "save",
            message: "Disk full",
            cause: null,
          })
        : base.batch(writes),
  };
  const f = await render({ storage });
  await type(field(f.view, "Summary"), "Keep my words");
  refuse = true;
  await save(f.view, "Summary");
  await until(
    () => f.services.home.field("summary").state.get().problem !== null,
  );
  await act(() => f.router.navigate({ to: "/world", search: { at: "cast" } }));
  expect(homeLink(f.view)?.hasAttribute("aria-current")).toBe(false);
  await act(() => f.router.navigate({ to: "/overview" }));
  expect(field(f.view, "Summary").value).toBe("Keep my words");
  expect(f.view.querySelector(".home [role=alert]")?.textContent).toContain(
    "out of space",
  );
  expect(await depart(f.services, () => true)).toBe(false);
  expect(preventSwitch(f.services)).toContain("World home");
  refuse = false;
  await act(async () => {
    (
      await f.services.bible.execute({
        type: "setWorldMetadata",
        genre: "A newer genre",
      })
    )._unsafeUnwrap();
    await f.services.bible.refresh();
  });
  await save(f.view, "Summary");
  await until(() => !f.services.home.hasPending());
  expect((await loadStory(base))._unsafeUnwrap()).toMatchObject({
    summary: "Keep my words",
    genre: "A newer genre",
  });
  await type(field(f.view, "Premise"), "Discard me");
  await act(async () => button(f.view, "Discard premise").click());
  expect(preventSwitch(f.services)).toBeNull();
  expect(await depart(f.services, () => true)).toBe(true);
});

test("dirty home fields introduced during departure saving refuse the second guard", async () => {
  const f = await render();
  const arrived = deferred(),
    release = deferred();
  f.services.appUpdate.setPersistence({
    flush: async () => {
      arrived.resolve();
      await release.promise;
    },
    hasUnsavedChanges: () => false,
  });
  let left = false;
  let leaving: Promise<boolean> | undefined;
  await act(async () => {
    leaving = f.services.appUpdate.leave(() => {
      left = true;
      return true;
    });
    await arrived.promise;
  });
  await act(async () => {
    f.services.home.field("summary").type("Arrived during flush");
    release.resolve();
    expect(await leaving).toBe(false);
  });
  expect(left).toBe(false);
  expect(f.services.home.field("summary").state.get().text).toBe(
    "Arrived during flush",
  );
});

for (const width of [320, 860]) {
  test(`keyboard fields and home links remain available at ${width}px`, async () => {
    const happy = window as unknown as {
      happyDOM: { setViewport(size: { width: number; height: number }): void };
    };
    happy.happyDOM.setViewport({ width, height: 900 });
    const f = await render({ named: true });
    const input = field(f.view, "World name");
    await act(async () => input.focus());
    expect(document.activeElement).toBe(input);
    await type(input, "Keyboard world");
    await act(async () =>
      input
        .closest("form")
        ?.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        ),
    );
    await until(() => f.services.home.name.get() === "Keyboard world");
    expect(document.activeElement).toBe(input);
    const summary = field(f.view, "Summary");
    await type(summary, "Discard this draft");
    await act(async () => button(f.view, "Discard summary").click());
    expect(document.activeElement).toBe(summary);
    expect(summary.value).toBe("");
    expect(f.view.querySelector(".page-details summary")).not.toBeNull();
    happy.happyDOM.setViewport({ width: 1024, height: 900 });
  });
}

test("focused-pane home marking follows restored panes, Back and legacy inspector routes", async () => {
  const tabs = keyValue();
  const f = await render({ tabs });
  await act(async () =>
    f.view.querySelector<HTMLButtonElement>(".split-right")?.click(),
  );
  await until(() => f.workspace.tabs.get().panes.length === 2);
  await act(() => f.router.navigate({ to: "/world", search: { at: "cast" } }));
  expect(homeLink(f.view)?.hasAttribute("aria-current")).toBe(false);
  await act(async () => f.router.history.back());
  await until(
    () => f.view.querySelector('.pane[data-focused="true"] .home') !== null,
  );
  expect(homeLink(f.view)?.getAttribute("aria-current")).toBe("page");
  const restored = await render({ storage: f.storage, tabs, path: "/" });
  expect(activeTab(restored.workspace.tabs.get())).toBe("sheet:overview");
  expect(homeLink(restored.view)?.getAttribute("aria-current")).toBe("page");
});

test("planned-only home and updated recent titles use current records without exposing prose", async () => {
  const f = await render({ path: "/" });
  await act(async () => {
    (
      await f.services.bible.execute({
        type: "addScene",
        id: "planned",
        title: "Planned scene",
        summary: "",
      })
    )._unsafeUnwrap();
    await f.services.bible.refresh();
  });
  expect(f.view.querySelector(".home-first")?.textContent).toContain(
    "Your scenes are planned",
  );
  expect(f.view.querySelector(".home-next")).toBeNull();
  await act(async () => {
    (await f.services.manuscript.createScene())._unsafeUnwrap();
  });
  const id = f.workspace.documents.get()[0]?.id;
  if (!id) throw Error("Missing scene document");
  await act(async () => {
    (
      await f.services.manuscript.rename(id, "The tide returns")
    )._unsafeUnwrap();
    (
      await f.services.bible.execute({
        type: "addEntity",
        id: "harbor",
        name: "Old Harbor",
        kind: "place",
        notes: "Do not excerpt these private notes",
      })
    )._unsafeUnwrap();
    await f.services.bible.refresh();
  });
  await act(() => f.router.navigate({ to: "/overview" }));
  // The scene to continue isn't listed a second time.
  expect(f.view.querySelector('[aria-label="Recent writing"]')).toBeNull();
  expect(f.view.querySelector(".home-next .button-primary")?.textContent).toBe(
    "Continue The tide returns",
  );
  await act(async () => {
    (
      await f.services.bible.execute({
        type: "updateEntity",
        id: "harbor",
        name: "Harbor at night",
      })
    )._unsafeUnwrap();
    await f.services.bible.refresh();
  });
  await showHalf(f.view, "World");
  expect(f.view.querySelector("#sidebar")?.textContent).toContain(
    "Harbor at night",
  );
  expect(f.view.querySelector(".home")?.textContent).not.toContain(
    "Do not excerpt",
  );
});

test("an initial failed bible read keeps actions and notes unavailable until a successful retry", async () => {
  const base = createMemoryStorage();
  let fail = true;
  const storage: StorageAdapter = {
    ...base,
    close() {},
    storyRecords: {
      ...base.storyRecords,
      list: () =>
        fail
          ? errAsync({
              kind: "failure",
              operation: "list",
              message: "Cannot read ownership",
              cause: null,
            })
          : base.storyRecords.list(),
    },
  };
  const f = await render({ storage });
  expect(
    [...f.view.querySelectorAll("[role=alert]")].filter((el) =>
      el.textContent?.includes("Cannot read ownership"),
    ),
  ).toHaveLength(1);
  expect(f.view.querySelector(".home [role=alert]")?.textContent).toContain(
    "Cannot read ownership",
  );
  expect(f.view.querySelector('[aria-label="Recent writing"] a')).toBeNull();
  expect(f.view.querySelector(".home textarea")).toBeNull();
  expect(button(home(f.view), "New scene").disabled).toBe(true);
  fail = false;
  await act(async () => button(f.view, "Try again").click());
  await until(() => f.view.querySelector(".home textarea") !== null);
  expect(button(home(f.view), "New scene").disabled).toBe(false);
});

test("World home shows live manuscript words, unsaved and failed saves with retry", async () => {
  const base = createMemoryStorage();
  let fail = false;
  const storage: StorageAdapter = {
    ...base,
    close() {},
    documents: {
      ...base.documents,
      save: (record) =>
        fail
          ? errAsync({
              kind: "failure",
              operation: "save",
              message: "Disk full",
              cause: null,
            })
          : base.documents.save(record),
    },
  };
  const f = await render({ storage });
  const total = () => countOf(f.view);
  // An empty world has nothing to count.
  expect(total()).toBeNull();
  await act(async () => {
    (await f.services.manuscript.createScene())._unsafeUnwrap();
  });
  const id = f.workspace.documents.get()[0]?.id;
  if (!id) throw Error("Missing scene");
  const session = f.workspace.session(id);
  if (!session) throw Error("Missing session");
  await act(async () => {
    f.workspace.commands.splitRight();
    (await f.workspace.commands.openDocument(id))._unsafeUnwrap();
    session.editor.tf.select({ path: [0, 0], offset: 0 });
    session.editor.tf.insertText("Visible [[private reminder]] words");
  });
  await act(() => f.router.navigate({ to: "/overview" }));
  await until(() => total()?.textContent?.includes("2 words") === true);
  expect(total()?.textContent).toBe("2 words · 1 scene");
  fail = true;
  await act(async () => {
    await session.flush();
  });
  await until(() => total()?.textContent?.includes("Not saved") === true);
  expect(total()?.textContent).toContain("2 words");
  fail = false;
  await act(async () => button(total() ?? f.view, "Retry saves").click());
  await until(() => total()?.textContent?.includes("Not saved") === false);
  expect(total()?.textContent).toContain("2 words");
});

test("a reader recounts the saved total on return, with loading, whole read failure and recovery", async () => {
  const base = createMemoryStorage();
  await seedScene(base);
  let fail = false,
    hold = false;
  const arrived = deferred(),
    release = deferred();
  const storage: StorageAdapter = {
    ...base,
    close() {},
    readWriting: () => {
      if (hold) {
        arrived.resolve();
        return ResultAsync.fromSafePromise(release.promise).andThen(() =>
          base.readWriting(),
        );
      }
      return fail
        ? errAsync({
            kind: "failure",
            operation: "load",
            message: "Unavailable",
            cause: null,
          })
        : base.readWriting();
    },
  };
  const f = await render({ storage, readOnly: true });
  const total = () => countOf(f.view, "Saved");
  await until(() => total()?.textContent?.includes("2 words") === true);
  hold = true;
  await act(async () => {
    lookAgain();
    await arrived.promise;
  });
  expect(total()?.textContent).toContain("Counting…");
  expect(total()?.textContent).not.toContain("words ·");
  await act(async () => {
    hold = false;
    release.resolve();
  });
  await until(() => total()?.textContent?.includes("2 words") === true);
  fail = true;
  await act(async () => lookAgain());
  await until(
    () => total()?.textContent?.includes("could not be counted") === true,
  );
  expect(total()?.textContent).not.toContain("words ·");
  fail = false;
  await act(async () => button(total() ?? f.view, "Count again").click());
  await until(() => total()?.textContent?.includes("2 words") === true);
  expect(total()?.textContent).not.toContain("Retry saves");
});

test("incomplete totals identify only affected active scenes and approximate totals are labelled", async () => {
  const storage = createMemoryStorage();
  const f = await render({ storage });
  await act(async () => {
    (
      await f.services.bible.execute({
        type: "addScene",
        id: "broken",
        title: "Active affected scene",
        summary: "",
      })
    )._unsafeUnwrap();
    (
      await f.services.bible.execute({
        type: "setSceneDocument",
        id: "broken",
        documentId: "missing",
      })
    )._unsafeUnwrap();
    await f.services.writing.refresh();
  });
  const total = () => countOf(f.view);
  expect(total()?.textContent).toContain("Count incomplete");
  expect(total()?.textContent).toContain(
    "Active affected scene (scene 1): Saved writing is missing.",
  );
  expect(total()?.textContent).not.toContain("save it");
  expect(total()?.textContent).not.toContain("0 words");
  const Segmenter = Intl.Segmenter;
  try {
    Object.defineProperty(Intl, "Segmenter", {
      configurable: true,
      value: undefined,
    });
    await act(async () => {
      (
        await f.services.bible.execute({
          type: "setSceneDocument",
          id: "broken",
          documentId: null,
        })
      )._unsafeUnwrap();
      (await f.services.manuscript.createScene())._unsafeUnwrap();
    });
    const id = f.workspace.documents.get()[0]?.id;
    if (!id) throw Error("Missing document");
    await act(async () => {
      const session = (
        await f.workspace.commands.openDocument(id)
      )._unsafeUnwrap();
      session.editor.tf.select({ path: [0, 0], offset: 0 });
      session.editor.tf.insertText("Two words");
      await f.services.writing.refresh();
    });
    await act(() => f.router.navigate({ to: "/overview" }));
    await until(
      () => total()?.textContent?.includes("Approximately 2 words") === true,
    );
  } finally {
    Object.defineProperty(Intl, "Segmenter", {
      configurable: true,
      value: Segmenter,
    });
  }
});

for (const failedRefresh of [false, true]) {
  test(`first scene prose is counted once while its bible link refresh is ${failedRefresh ? "failed" : "held"}`, async () => {
    const base = createMemoryStorage();
    const release = deferred();
    let hold = false;
    const storage: StorageAdapter = {
      ...base,
      close() {},
      batch: (writes) =>
        base.batch(writes).map((result) => {
          if (writes.some((w) => w.kind === "saveDocument")) hold = true;
          return result;
        }),
      storyRecords: {
        ...base.storyRecords,
        list: () => {
          if (!hold) return base.storyRecords.list();
          return failedRefresh
            ? errAsync({
                kind: "failure",
                operation: "list",
                message: "Ownership refresh unavailable",
                cause: null,
              })
            : ResultAsync.fromSafePromise(release.promise).andThen(() =>
                base.storyRecords.list(),
              );
        },
      },
    };
    const f = await render({ storage });
    await act(async () => {
      (
        await f.services.bible.execute({
          type: "addScene",
          id: "pending",
          title: "Pending",
          summary: "",
        })
      )._unsafeUnwrap();
      await f.services.bible.refresh();
    });
    let documentId = "";
    await act(async () => {
      documentId = (
        await f.services.manuscript.startProse("pending")
      )._unsafeUnwrap().documentId;
    });
    const session = f.workspace.session(documentId);
    if (!session) throw Error("Pending prose session missing");
    await act(async () => {
      session.editor.tf.select({ path: [0, 0], offset: 0 });
      session.editor.tf.insertText("Live pending scene words");
      await f.services.writing.refresh();
    });
    const bible = f.services.bible.state.get();
    expect(
      bible.kind === "ready" && bible.story.scenes[0]?.documentId,
    ).toBeUndefined();
    const pending = f.services.writing.state.get();
    expect(pending.kind).toBe("ready");
    if (pending.kind !== "ready") throw Error("Writing not ready");
    expect(pending.words).toBe(4);
    expect(pending.scenes).toHaveLength(1);
    expect(pending.status).toBe("unsaved");
    expect(pending.pages.filter((p) => p.page.kind === "draft")).toHaveLength(
      0,
    );
    await act(async () => {
      hold = false;
      release.resolve();
      await f.services.bible.refresh();
      await f.services.writing.refresh();
    });
    const confirmed = f.services.writing.state.get();
    expect(confirmed.kind === "ready" && confirmed.words).toBe(4);
    expect(confirmed.kind === "ready" && confirmed.scenes.length).toBe(1);
  });
}

test("Count again retains focus through busy and failure, hands it on after success, and refuses repeated dispatch", async () => {
  const base = createMemoryStorage();
  await seedScene(base);
  let hold = false,
    fail = false,
    reads = 0;
  const release = deferred();
  const storage: StorageAdapter = {
    ...base,
    close() {},
    readWriting: () => {
      reads++;
      if (hold)
        return ResultAsync.fromSafePromise(release.promise).andThen(() =>
          base.readWriting(),
        );
      return fail
        ? errAsync({
            kind: "failure",
            operation: "load",
            message: "Read unavailable",
            cause: null,
          })
        : base.readWriting();
    },
  };
  const f = await render({ storage, readOnly: true });
  const total = countOf(f.view, "Saved");
  if (!total) throw Error("No total");
  fail = true;
  await act(async () => lookAgain());
  await until(
    () => total.textContent?.includes("could not be counted") === true,
  );
  const again = button(total, "Count again");
  again.focus();
  await act(async () => again.click());
  await until(() => again.getAttribute("aria-disabled") === "false");
  expect(button(total, "Count again")).toBe(again);
  expect(document.activeElement).toBe(again);
  const before = reads;
  await act(async () => {
    hold = true;
    again.click();
    again.click();
  });
  expect(reads).toBe(before + 1);
  expect(document.activeElement).toBe(again);
  expect(again.getAttribute("aria-disabled")).toBe("true");
  await act(async () => {
    hold = false;
    fail = false;
    release.resolve();
  });
  await until(() => total.textContent === "2 words · 1 scene");
  expect(document.activeElement).toBe(total);
});

for (const moveFocus of [false, true]) {
  test(`Retry saves retains focus on failure and ${moveFocus ? "respects focus moved away" : "hands focus to the count on success"}`, async () => {
    const base = createMemoryStorage();
    let fail = false,
      failRead = false,
      hold = false,
      writes = 0;
    const release = deferred();
    const storage: StorageAdapter = {
      ...base,
      close() {},
      readWriting: () =>
        failRead
          ? errAsync({
              kind: "failure",
              operation: "load",
              message: "Confirmation unavailable",
              cause: null,
            })
          : base.readWriting(),
      documents: {
        ...base.documents,
        save: (record) => {
          writes++;
          if (hold)
            return ResultAsync.fromSafePromise(release.promise).andThen(() =>
              base.documents.save(record),
            );
          return fail
            ? errAsync({
                kind: "failure",
                operation: "save",
                message: "Disk full",
                cause: null,
              })
            : base.documents.save(record);
        },
      },
    };
    const f = await render({ storage });
    await act(async () => {
      (await f.services.manuscript.createScene())._unsafeUnwrap();
    });
    const id = f.workspace.documents.get()[0]?.id;
    const session = id ? f.workspace.session(id) : undefined;
    if (!session) throw Error("No session");
    await act(async () => {
      session.editor.tf.select({ path: [0, 0], offset: 0 });
      session.editor.tf.insertText("Unsaved words");
      fail = true;
      await session.flush();
    });
    await act(() => f.router.navigate({ to: "/overview" }));
    const total = countOf(f.view);
    if (!total) throw Error("No total");
    const retry = button(total, "Retry saves");
    retry.focus();
    await act(async () => {
      retry.click();
    });
    await until(() => retry.getAttribute("aria-disabled") === "false");
    expect(document.activeElement).toBe(retry);
    await act(async () => {
      failRead = true;
      retry.click();
    });
    await until(
      () => total.textContent?.includes("could not be counted") === true,
    );
    expect(button(total, "Retry saves")).toBe(retry);
    expect(document.activeElement).toBe(retry);
    const other = document.createElement("button");
    f.view.append(other);
    const before = writes;
    await act(async () => {
      fail = false;
      failRead = false;
      hold = true;
      retry.click();
      retry.click();
    });
    expect(document.activeElement).toBe(retry);
    if (moveFocus) other.focus();
    await act(async () => {
      hold = false;
      release.resolve();
    });
    await until(() => !total.textContent?.includes("Retry saves"));
    expect(writes).toBe(before + 1);
    expect(document.activeElement).toBe(moveFocus ? other : total);
  });
}

for (const recovery of ["automatic", "pane", "confirmation"] as const) {
  for (const moveFocus of [false, true]) {
    test(`${recovery} recovery retires a failed Retry saves attempt and ${moveFocus ? "respects focus elsewhere" : "hands focus to the count"}`, async () => {
      const base = createMemoryStorage();
      if (recovery === "pane")
        (
          await base.documents.save({
            id: "other-draft",
            title: "Other draft",
            updatedAt: 1,
            content: [
              { type: "p", id: "other", children: [{ text: "Other words" }] },
            ],
          })
        )._unsafeUnwrap();
      let fail = false,
        failRead = false,
        holdSave = false,
        holdRead = false;
      const saved = deferred(),
        read = deferred();
      const timers = new Map<() => void, number>();
      const storage: StorageAdapter = {
        ...base,
        close() {},
        readWriting: () =>
          holdRead
            ? ResultAsync.fromSafePromise(read.promise).andThen(() =>
                base.readWriting(),
              )
            : failRead
              ? errAsync({
                  kind: "failure",
                  operation: "load",
                  message: "Confirmation unavailable",
                  cause: null,
                })
              : base.readWriting(),
        documents: {
          ...base.documents,
          save: (record) =>
            holdSave
              ? ResultAsync.fromSafePromise(saved.promise).andThen(() =>
                  base.documents.save(record),
                )
              : fail
                ? errAsync({
                    kind: "failure",
                    operation: "save",
                    message: "Disk full",
                    cause: null,
                  })
                : base.documents.save(record),
        },
      };
      const f = await render({
        storage,
        schedule: (callback, delay) => {
          timers.set(callback, delay);
          return () => void timers.delete(callback);
        },
      });
      await act(async () => {
        (await f.services.manuscript.createScene())._unsafeUnwrap();
      });
      const id = f.workspace.documents.get()[0]?.id;
      const session = id ? f.workspace.session(id) : undefined;
      if (!session) throw Error("No session");
      await act(async () => {
        session.editor.tf.select({ path: [0, 0], offset: 0 });
        session.editor.tf.insertText("Recovered words");
        fail = true;
        await session.flush();
      });
      if (recovery === "pane")
        await act(async () => {
          f.workspace.commands.splitRight();
          (
            await f.workspace.commands.openDocument("other-draft")
          )._unsafeUnwrap();
          f.workspace.commands.keepTab("other-draft");
        });
      await act(() => f.router.navigate({ to: "/overview" }));
      const total = countOf(f.view);
      if (!total) throw Error("No total");
      const retry = button(total, "Retry saves");
      retry.focus();
      await act(async () => {
        if (recovery === "confirmation") {
          fail = false;
          failRead = true;
        }
        retry.click();
      });
      await until(() => retry.getAttribute("aria-disabled") === "false");
      expect(button(total, "Retry saves")).toBe(retry);
      expect(document.activeElement).toBe(retry);
      if (recovery === "confirmation")
        expect(total.textContent).toContain("could not be counted");
      else expect(session.status.get().kind).toBe("failed");
      if (recovery === "pane")
        await act(async () => {
          const other = f.workspace.session("other-draft");
          if (!other) throw Error("No other draft session");
          other.editor.tf.select({ path: [0, 0], offset: 11 });
          other.editor.tf.insertText(" still typing");
        });
      const other = document.createElement("button");
      f.view.append(other);
      let pending: Promise<unknown> | undefined;
      await act(async () => {
        fail = false;
        failRead = false;
        if (recovery === "confirmation") {
          holdRead = true;
          pending = f.services.writing.refresh();
        } else {
          holdSave = true;
          if (recovery === "automatic") {
            const timer = [...timers].find(([, delay]) => delay === 3000);
            if (!timer) throw Error("No automatic save retry scheduled");
            timer[0]();
          } else pending = session.flush();
        }
      });
      expect(button(total, "Retry saves")).toBe(retry);
      expect(document.activeElement).toBe(retry);
      if (moveFocus) other.focus();
      await act(async () => {
        holdSave = false;
        holdRead = false;
        saved.resolve();
        read.resolve();
        await pending;
      });
      await until(() => !total.textContent?.includes("Retry saves"));
      expect(total.textContent).toContain("2 words");
      expect(session.status.get().kind).toBe("saved");
      expect(document.activeElement).toBe(moveFocus ? other : total);
      expect(f.services.writing.state.get()).toMatchObject({
        kind: "ready",
        status: recovery === "pane" ? "unsaved" : "saved",
      });
      if (recovery === "pane")
        expect(f.workspace.session("other-draft")?.hasUnsavedChanges()).toBe(
          true,
        );
    });
  }
}

for (const readOnly of [false, true]) {
  test(`${readOnly ? "reader" : "writer"} incomplete advice distinguishes unfinished generation from invalid and disputed prose`, async () => {
    const base = createMemoryStorage();
    const f = await render({ storage: base, readOnly });
    (
      await base.documents.save({
        id: "partial",
        title: "",
        updatedAt: 1,
        content: [
          {
            type: "ai_segment",
            id: "stream",
            status: "generating",
            children: [
              {
                type: "p",
                id: "p",
                children: [{ text: "UNFINISHED SENTINEL" }],
              },
            ],
          },
        ],
      })
    )._unsafeUnwrap();
    (
      await base.documents.save({
        id: "invalid",
        title: "",
        updatedAt: 1,
        content: [
          {
            type: "unknown",
            id: "invalid",
            children: [{ text: "INVALID SENTINEL" }],
          },
        ],
      })
    )._unsafeUnwrap();
    (
      await base.documents.save({
        id: "shared",
        title: "",
        updatedAt: 1,
        content: [
          {
            type: "p",
            id: "shared",
            children: [{ text: "DISPUTED SENTINEL" }],
          },
        ],
      })
    )._unsafeUnwrap();
    await act(async () => {
      (
        await saveStory(base, {
          ...newStory(""),
          scenes: [
            {
              id: "partial",
              title: "Arrival",
              summary: "",
              actors: [],
              depicts: [],
              pressures: [],
              reveals: [],
              implies: [],
              withholds: [],
              plants: [],
              paysOff: [],
              documentId: "partial",
            },
            {
              id: "invalid",
              title: "Arrival",
              summary: "",
              actors: [],
              depicts: [],
              pressures: [],
              reveals: [],
              implies: [],
              withholds: [],
              plants: [],
              paysOff: [],
              documentId: "invalid",
            },
            {
              id: "disputed",
              title: "Arrival",
              summary: "",
              actors: [],
              depicts: [],
              pressures: [],
              reveals: [],
              implies: [],
              withholds: [],
              plants: [],
              paysOff: [],
              documentId: "shared",
            },
          ],
          entities: [
            {
              id: "hidden",
              name: "Private removed owner",
              kind: "place",
              notes: "",
              documentId: "shared",
            },
          ],
          trash: [
            {
              kind: "entity",
              id: "hidden",
              documentId: "shared",
            },
          ],
        })
      )._unsafeUnwrap();
      await f.services.bible.refresh();
      await f.services.writing.refresh();
    });
    const total = countOf(f.view, readOnly ? "Saved" : "Current");
    const rows = [...(total?.querySelectorAll("li") ?? [])].map(
      (row) => row.textContent,
    );
    expect(rows[0]).toContain("Arrival (scene 1): Unfinished generation.");
    expect(rows[0]).toContain(
      readOnly ? "Ask the writer to reopen and save it" : "Reopen and save it",
    );
    expect(rows[1]).toBe("Arrival (scene 2): Saved writing could not be read.");
    expect(rows[2]).toBe(
      "Arrival (scene 3): Ownership could not be confirmed.",
    );
    expect(total?.textContent).not.toContain("SENTINEL");
    expect(total?.textContent).not.toContain("Private removed owner");
  });
}
