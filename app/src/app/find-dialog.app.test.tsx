import { afterEach, expect, test } from "bun:test";
import assert from "node:assert/strict";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { NodeApi } from "platejs";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { countedStory, seedCounts } from "~/manuscript/fixtures/counts";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { SCRATCHPAD_ID } from "~/story/scratchpad-id";
import { saveStory } from "~/story/store";
import { SPAWN_TIMEOUT_MS } from "~/test/spawn";
import { createStorageConnection } from "~/workspace/connection";
import { createWorkspace } from "~/workspace/workspace";
import { AppProviders } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  viewport(1024);
});
function viewport(width: number) {
  (
    window as unknown as {
      happyDOM: { setViewport(s: { width: number; height: number }): void };
    }
  ).happyDOM.setViewport({ width, height: 900 });
}
function gate() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const keyValue = () => {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
};
const doc = (id: string, text: string) => ({
  id,
  title: id,
  updatedAt: 1,
  content: [{ type: "p", id: "prose", children: [{ text }] }],
});
const failure = {
  kind: "failure",
  operation: "load",
  message: "Disk unavailable",
  cause: null,
} as const;
async function fixture(
  options: {
    width?: number;
    reader?: boolean;
    path?: string;
    many?: boolean;
    missing?: boolean;
  } = {},
) {
  const width = options.width ?? 1400;
  viewport(width);
  const base = createMemoryStorage();
  const story = countedStory();
  story.chapters.push({
    id: "true",
    title: "The Lamp",
    synopsis: "boolean address",
    notes: "",
    order: 5,
  });
  story.chapters.push({
    id: "slash / ? λ",
    title: "The Lamp",
    synopsis: "escaped address",
    notes: "",
    order: 6,
  });
  story.objects = [{ id: "object / λ", name: "Object needle", notes: "" }];
  story.actors = [
    { id: "actor", name: "Actor needle", kind: "person", notes: "" },
  ];
  story.entities[0] = {
    ...required(story.entities[0]),
    name: "Place needle",
    aliases: ["Fiore"],
    summary: "Harbour summary",
    folderId: "folder / λ",
  };
  story.folders = [
    {
      id: "folder / λ",
      name: "Folder needle",
      parentId: null,
      description: "PRIVATE FOLDER",
      order: 0,
    },
  ];
  story.trash = [{ kind: "scene", id: "six", documentId: "six" }];
  if (options.missing)
    story.scenes[0] = { ...required(story.scenes[0]), documentId: "absent" };
  await seedCounts(base, story);
  (
    await base.documents.save(
      doc(
        "draft",
        'Loose needle <img src=x onerror="bad"> literal .* [[HIDDEN NOTE]]',
      ),
    )
  )._unsafeUnwrap();
  (
    await base.documents.save(doc(SCRATCHPAD_ID, "PRIVATE SCRATCHPAD"))
  )._unsafeUnwrap();
  (
    await base.worldEntries.save({
      documentId: "article",
      updatedAt: 1,
      facts: {
        version: 1,
        kind: "place",
        canonicalName: "obsolete-name",
        template: null,
        formerNames: [],
        aliases: ["Old salt"],
        tags: [],
        fields: {},
        relations: [],
      },
    })
  )._unsafeUnwrap();
  if (options.many)
    for (let i = 0; i < 105; i++)
      (
        await base.documents.save(doc(`Batch ${i}`, "pagination needle"))
      )._unsafeUnwrap();
  let reads = 0,
    writes = 0,
    failRead = false,
    failSave = false;
  let held: ReturnType<typeof gate> | null = null;
  let started: ReturnType<typeof gate> | null = null;
  const storage: StorageAdapter = {
    ...base,
    documents: {
      ...base.documents,
      save: (record) => {
        writes++;
        return failSave ? errAsync(failure) : base.documents.save(record);
      },
    },
    batch: (batch) => {
      writes++;
      return base.batch(batch);
    },
    readWriting: () => {
      reads++;
      if (failRead) return errAsync(failure);
      const wait = held,
        began = started;
      held = null;
      const result = base.readWriting();
      if (!wait) return result;
      return ResultAsync.fromSafePromise(
        (async () => {
          const r = await result;
          began?.resolve();
          await wait.promise;
          return r;
        })(),
      ).andThen((r) => r);
    },
  };
  const connected = { ...storage, close() {} };
  const workspace = createWorkspace({
    worldId: "find-dialog",
    connection: createStorageConnection(connected, () => okAsync(connected)),
    readOnly: options.reader ?? false,
    tabStore: keyValue(),
    schedule: () => () => {},
  });
  const services = await createAppServices({
    workspace,
    keyValue: keyValue(),
    layerSource: createLayerSource(),
    environment: {
      role: options.reader ? "reader" : "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: "Find fixture",
    },
    fetch: async () => {
      throw Error("No external calls");
    },
  });
  const history = createMemoryHistory({
    initialEntries: [options.path ?? "/overview"],
  });
  const router = createAppRouter(workspace, history);
  const view = document.createElement("div");
  document.body.append(view);
  const root = createRoot(view);
  let mounted = true;
  const unmount = () => {
    if (mounted) {
      act(() => root.unmount());
      mounted = false;
    }
  };
  cleanups.push(() => {
    unmount();
    services.writing.dispose();
    view.remove();
  });
  await act(async () =>
    root.render(
      <AppProviders services={services}>
        <RouterProvider router={router} />
      </AppProviders>,
    ),
  );
  await until(() => services.find.state.get().kind === "ready");
  return {
    base,
    story,
    view,
    services,
    workspace,
    router,
    history,
    unmount,
    get reads() {
      return reads;
    },
    get writes() {
      return writes;
    },
    failRead: (value: boolean) => {
      failRead = value;
    },
    failSave: (value: boolean) => {
      failSave = value;
    },
    hold: () => {
      const release = gate();
      started = gate();
      held = release;
      return { release: release.resolve, started: started.promise };
    },
  };
}
async function until(condition: () => boolean) {
  for (let i = 0; i < 150 && !condition(); i++)
    await act(() => new Promise((r) => setTimeout(r, 5)));
  assert(condition(), "condition timed out");
}
function required<T>(value: T | null | undefined): T {
  assert(value != null);
  return value;
}
function dialog() {
  return required(document.querySelector<HTMLDialogElement>(".find-dialog"));
}
function field() {
  return required(
    dialog().querySelector<HTMLInputElement>('input[type="search"]'),
  );
}
function rows() {
  return [...dialog().querySelectorAll<HTMLButtonElement>(".find-result")];
}
function button(scope: ParentNode, text: string) {
  return required(
    [...scope.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) =>
        b.textContent?.trim() === text || b.getAttribute("aria-label") === text,
    ),
  );
}
function key(target: EventTarget, init: KeyboardEventInit) {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}
async function open() {
  await act(async () => {
    key(document.activeElement ?? document, { key: "k", ctrlKey: true });
  });
  expect(dialog().open).toBe(true);
  expect(document.activeElement).toBe(field());
}
async function query(text: string) {
  await act(async () => {
    const input = field();
    required(
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set,
    ).call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function close() {
  await act(async () => {
    key(field(), { key: "Escape" });
  });
}
async function choose(text: string) {
  await open();
  await query(text);
  await until(() => rows().length > 0);
  expect(rows().length).toBeGreaterThan(0);
  await act(async () => rows()[0]?.click());
  await until(() => !document.querySelector(".find-dialog"));
}

const page = (view: ParentNode) =>
  required(view.querySelector<HTMLElement>(".pane")).textContent;
const WIKI = "sheet:world/entity:wiki";

/** Opens the first result in a tab behind the page. */
async function openBehind(method: "control" | "command" | "click") {
  await act(async () => {
    if (method === "click")
      rows()[0]?.dispatchEvent(
        new MouseEvent("click", { bubbles: true, ctrlKey: true }),
      );
    else
      key(field(), {
        key: "Enter",
        ctrlKey: method === "control",
        metaKey: method === "command",
      });
  });
  await until(() => !document.querySelector(".find-dialog"));
}

for (const reader of [false, true])
  for (const [source, method] of [
    ["home", "control"],
    ["preview", "command"],
    ["kept", "click"],
  ] as const)
    test(`${reader ? "reader" : "writer"}: a result opened behind a ${source} page leaves the page, its tab and the URL`, async () => {
      const f = await fixture({
        reader,
        path: source === "home" ? "/overview" : "/doc/ten",
      });
      if (source === "kept")
        await act(async () => f.workspace.commands.keepTab("ten"));
      const before = f.workspace.tabs.get();
      const text =
        source === "home" ? "Private world notes" : "Storm season Hold fast";
      expect(page(f.view)).toContain(text);
      const length = f.history.length;
      const href = f.history.location.href;
      const from = document.activeElement;
      await open();
      await query("Fiore");
      await openBehind(method);
      const after = f.workspace.tabs.get();
      expect(after.open).toEqual([...before.open, WIKI]);
      expect(after.active).toBe(before.active);
      expect(after.preview).toBe(before.preview);
      expect(page(f.view)).toContain(text);
      expect(f.history.location.href).toBe(href);
      expect(f.history.length).toBe(length);
      expect(document.activeElement).toBe(from);
      await act(async () => f.workspace.commands.showTab(WIKI));
      await until(
        () => page(f.view)?.includes("PRIVATE ARTICLE BODY") ?? false,
      );
      expect(f.router.state.location.search).toEqual({ at: "entity:wiki" });
    });

test("opening a result behind the page preserves just-edited prose and its session", async () => {
  const f = await fixture({ path: "/doc/ten" });
  await until(() => !!f.workspace.session("ten"));
  const session = required(f.workspace.session("ten"));
  await act(async () => {
    session.editor.tf.select({ path: [0, 0], offset: 0 });
    session.editor.tf.insertText("The gleaming crown. ");
    await session.flush();
  });
  const content = NodeApi.string(session.editor);
  await open();
  await query("Fiore");
  await openBehind("control");
  expect(f.workspace.session("ten")).toBe(session);
  expect(NodeApi.string(session.editor)).toBe(content);
  expect(page(f.view)).toContain(content);
  assert.deepEqual(
    (await f.base.documents.load("ten"))._unsafeUnwrap()?.content,
    session.editor.children,
  );
});

for (const modifier of ["ctrlKey", "metaKey"] as const)
  test(`focused result ${modifier}+Enter opens one tab behind the page and guards composition`, async () => {
    const f = await fixture();
    await open();
    await query("Lamp");
    const row = required(rows()[1]);
    await act(async () => row.focus());
    for (const extra of [{ isComposing: true }, { keyCode: 229 }]) {
      await act(async () => {
        const event = key(row, { key: "Enter", [modifier]: true, ...extra });
        expect(event.defaultPrevented).toBe(true);
      });
      expect(dialog().open).toBe(true);
    }
    await act(async () => {
      row.dispatchEvent(
        new CompositionEvent("compositionstart", { bubbles: true }),
      );
      row.click();
      key(row, { key: "Enter", [modifier]: true });
    });
    expect(dialog().open).toBe(true);
    await act(async () =>
      row.dispatchEvent(
        new CompositionEvent("compositionend", { bubbles: true }),
      ),
    );
    const hold = f.hold();
    const length = f.history.length;
    await act(async () => {
      const event = key(row, { key: "Enter", [modifier]: true });
      expect(event.defaultPrevented).toBe(true);
      await hold.started;
    });
    const reads = f.reads;
    await act(async () => {
      key(row, { key: "Enter", [modifier]: true, repeat: true });
      row.click();
      key(field(), { key: "Enter", [modifier]: true });
    });
    expect(f.reads).toBe(reads);
    await act(async () => hold.release());
    expect(document.querySelector(".find-dialog")).toBeNull();
    expect(f.workspace.tabs.get()).toMatchObject({
      open: ["sheet:overview", "sheet:chapter/independent"],
      active: "sheet:overview",
    });
    expect(f.history.length).toBe(length);
  });

for (const value of ["Enter", " "])
  test(`focused result keeps native ${JSON.stringify(value)} activation`, async () => {
    const f = await fixture();
    await open();
    await query("Fiore");
    const row = required(rows()[0]);
    await act(async () => {
      row.focus();
      expect(key(row, { key: value }).defaultPrevented).toBe(false);
      // happy-dom does not synthesize the browser's native keyboard click.
      row.click();
    });
    expect(document.querySelector(".find-dialog")).toBeNull();
    expect(f.workspace.tabs.get().open).toHaveLength(1);
    expect(f.router.state.location.search).toEqual({ at: "entity:wiki" });
  });

test("a result still being checked opens behind the page the writer has gone to", async () => {
  const f = await fixture();
  await open();
  await query("Fiore");
  const hold = f.hold();
  await act(async () => {
    key(field(), { key: "Enter", ctrlKey: true });
    await hold.started;
  });
  await act(async () => f.workspace.commands.showTab("ten"));
  await act(async () => hold.release());
  await until(() => f.workspace.tabs.get().open.includes(WIKI));
  expect(f.workspace.tabs.get().active).toBe("ten");
  expect(page(f.view)).toContain("Storm season Hold fast");
});

test("opening the page already shown adds no duplicate tab or history entry", async () => {
  const f = await fixture({ path: "/doc/ten" });
  const before = f.workspace.tabs.get();
  const length = f.history.length;
  await choose("Storm season");
  expect(f.workspace.tabs.get()).toEqual(before);
  expect(f.history.length).toBe(length);
});

for (const width of [320, 860, 1400])
  test(`${width}px: labelled touch entry, drawer, keyboard traversal and cancel focus`, async () => {
    const f = await fixture({ width });
    // The page's, unless the sidebar stands beside it with its own.
    const beside = width > 1180;
    expect(f.view.querySelectorAll(".masthead [aria-label=Find]")).toHaveLength(
      beside ? 0 : 1,
    );
    const trigger = button(
      required(
        f.view.querySelector<HTMLElement>(beside ? ".rail" : ".masthead"),
      ),
      "Find",
    );
    await act(async () => {
      trigger.focus();
      trigger.click();
    });
    expect(dialog().getAttribute("aria-labelledby")).toBeTruthy();
    await query("The Lamp");
    expect(rows()).toHaveLength(6);
    expect(
      new Set(rows().map((row) => row.getAttribute("aria-label"))).size,
    ).toBe(6);
    await act(async () => {
      key(field(), { key: "ArrowDown" });
    });
    expect(rows()[1]?.getAttribute("aria-current")).toBe("true");
    await close();
    expect(document.activeElement).toBe(trigger);
    if (width <= 860) {
      await act(async () => button(f.view, "Story and world").click());
      expect(f.view.querySelector(".workspace[data-rail-open]")).not.toBeNull();
      await open();
      expect(f.view.querySelector(".workspace[data-rail-open]")).toBeNull();
      await close();
    }
    await act(async () => {
      key(document, { key: "k", metaKey: true });
    });
    expect(dialog().open).toBe(true);
  });

test("IME, modified chords, prior dialogs and unrelated shortcuts keep their owners", async () => {
  const f = await fixture();
  for (const extra of [
    { isComposing: true },
    { altKey: true },
    { shiftKey: true },
  ]) {
    let event: KeyboardEvent | undefined;
    await act(async () => {
      event = key(document, { key: "k", ctrlKey: true, ...extra });
    });
    expect(event?.defaultPrevented).toBe(false);
    expect(document.querySelector(".find-dialog")).toBeNull();
  }
  const prior = document.createElement("dialog");
  document.body.append(prior);
  prior.showModal();
  await act(async () => {
    key(document, { key: "k", ctrlKey: true });
  });
  expect(document.querySelector(".find-dialog")).toBeNull();
  prior.close();
  prior.remove();
  const collapsed = f.services.sidebar.get().collapsed;
  await act(async () => {
    key(document, { key: "b", ctrlKey: true });
  });
  expect(f.services.sidebar.get().collapsed).toBe(!collapsed);
  await open();
  await query("Lamp");
  await act(async () => {
    key(field(), { key: "Enter", isComposing: true });
    key(field(), { key: "Escape", isComposing: true });
  });
  expect(dialog().open).toBe(true);
  expect(f.router.state.location.pathname).toBe("/overview");
});

test("ranked safe text, aliases, escaped markup, scope disclosure and no persisted query", async () => {
  const f = await fixture();
  await open();
  expect(field().placeholder).toContain("Find scenes");
  const reads = f.reads,
    writes = f.writes;
  await query("The Lamp");
  expect(rows()[0]?.textContent).toContain("Chapter");
  await query("Old salt");
  expect(rows()[0]?.textContent).toContain("Place needle");
  expect(rows()[0]?.textContent).toContain("alias");
  await query("<img");
  expect(dialog().querySelector("img")).toBeNull();
  expect(dialog().querySelector("mark")?.textContent).toBe("<img");
  for (const secret of [
    "HIDDEN NOTE",
    "PRIVATE NOTE",
    "PRIVATE SCRATCHPAD",
    "PRIVATE CONTAINER",
    "PRIVATE FOLDER",
    "Six words in the other book",
  ]) {
    await query(secret);
    expect(rows()).toHaveLength(0);
    expect(dialog().textContent).toContain("No matches.");
  }
  expect(f.reads).toBe(reads);
  expect(f.writes).toBe(writes);
  expect(f.router.state.location.searchStr).toBe("");
});

for (const [search, path, searchValue] of [
  ["Storm season", "/doc/ten", undefined],
  ["boolean address", "/chapter", "true"],
  ["escaped address", "/chapter", "slash / ? λ"],
  ["The Salt Light", "/book", "first"],
  ["Folder needle", "/folder", "folder / λ"],
  ["Actor needle", "/world", "actor:actor"],
  ["Object needle", "/world", "object:object / λ"],
  ["Fiore", "/world", "entity:wiki"],
  ["Loose needle", "/doc/draft", undefined],
] as const)
  test(`activation uses established route for ${search}`, async () => {
    const f = await fixture();
    await choose(search);
    expect(f.router.state.location.pathname).toBe(path);
    expect(Object.values(f.router.state.location.search)).toEqual(
      searchValue ? [searchValue] : [],
    );
    expect(document.activeElement?.classList.contains("pane")).toBe(true);
  });

test("a planned scene opens its record without creating prose", async () => {
  const f = await fixture();
  const plan = required(f.story.scenes.find((s) => s.id === "plan"));
  plan.title = "Empty plan needle";
  (await saveStory(f.base, f.story))._unsafeUnwrap();
  await act(async () => {
    await f.services.bible.refresh();
    await f.services.find.refresh();
  });
  await choose("Empty plan needle");
  expect(f.router.state.location.search).toEqual({ at: "scene:plan" });
  expect((await f.base.documents.load("plan")).isErr()).toBe(true);
});

test("results stand in groups by kind, and the arrows follow the order shown", async () => {
  await fixture();
  await open();
  await query("The Lamp");
  const groups = [
    ...dialog().querySelectorAll<HTMLElement>(".find-results > section"),
  ];
  const labels = groups.map((g) => g.querySelector("h2")?.textContent);
  expect(new Set(labels).size).toBe(labels.length);
  expect(labels[0]).toBe("Books and chapters");
  expect(rows().map((row) => row.dataset.findIndex)).toEqual(
    rows().map((_, i) => String(i)),
  );
  for (let i = 1; i < rows().length; i++) {
    await act(async () => {
      key(field(), { key: "ArrowDown" });
    });
    expect(
      rows().findIndex((r) => r.getAttribute("aria-current") === "true"),
    ).toBe(i);
  }
  // The counting that tells namesakes apart is for the label alone.
  expect(rows()[0]?.getAttribute("aria-label")).toMatch(/Chapter \d/);
  expect(rows()[0]?.querySelector("small")?.textContent).not.toMatch(
    /(book|chapter) \d+:/,
  );
});

test("pagination remains bounded, keyboard visible and resets on query and source changes", async () => {
  const f = await fixture({ many: true });
  await open();
  await query("pagination needle");
  expect(rows()).toHaveLength(50);
  let scrolled = 0;
  const scroll = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = () => {
    scrolled++;
  };
  cleanups.push(() => {
    HTMLElement.prototype.scrollIntoView = scroll;
  });
  await act(async () => {
    key(field(), { key: "ArrowDown" });
  });
  expect(scrolled).toBeGreaterThan(0);
  await act(async () => button(dialog(), "Next").click());
  expect(rows()).toHaveLength(50);
  expect(dialog().textContent).toContain("51–100 of 105");
  await act(async () => button(dialog(), "Next").click());
  expect(rows()).toHaveLength(5);
  await act(async () => button(dialog(), "Previous").click());
  expect(rows()).toHaveLength(50);
  await act(async () => {
    await f.services.find.refresh();
  });
  expect(dialog().textContent).toContain("1–50 of 105");
  await query("nobody");
  expect(rows()).toHaveLength(0);
  expect(dialog().querySelector('nav[aria-label="Result pages"]')).toBeNull();
});

test("reader saved view, incomplete results, failed read and reachable recovery", async () => {
  const f = await fixture({ reader: true, missing: true });
  const writes = f.writes;
  // A reader's search starts from what other tabs have saved by now.
  await open();
  await query("Lamp");
  await until(() => rows().length > 0);
  expect(dialog().textContent).toContain("Some writing could not be searched");
  await query("absent phrase");
  expect(dialog().textContent).toContain("No matches in the available writing");
  expect(dialog().querySelector(".find-problems summary")).not.toBeNull();
  f.failRead(true);
  await act(async () => button(dialog(), "Try again").click());
  expect(rows()).toHaveLength(0);
  expect(dialog().textContent).toContain("Find unavailable");
  f.failRead(false);
  await act(async () => button(dialog(), "Try again").click());
  expect(document.activeElement).toBe(field());
  await query("Lamp");
  expect(rows().length).toBeGreaterThan(0);
  expect(f.writes).toBe(writes);
});

for (const cancel of ["Escape", "query", "reopen", "unmount"] as const)
  test(`delayed activation stays inert after ${cancel}`, async () => {
    const f = await fixture();
    await open();
    await query("Lamp");
    const hold = f.hold();
    await act(async () => {
      rows()[0]?.click();
      await hold.started;
    });
    expect(dialog().textContent).toContain("Checking");
    // A repeated Enter must not begin another activation.
    const reads = f.reads;
    await act(async () => {
      key(field(), { key: "Enter" });
    });
    expect(f.reads).toBe(reads);
    if (cancel === "Escape" || cancel === "reopen") {
      await close();
      if (cancel === "reopen") {
        await open();
        await query("Fiore");
      }
    } else if (cancel === "query") await query("Fiore");
    else f.unmount();
    await act(async () => {
      hold.release();
    });
    expect(f.router.state.location.pathname).toBe("/overview");
    if (cancel === "query" || cancel === "reopen")
      expect(field().value).toBe("Fiore");
  });

test("fresh ownership refusal refreshes rows without jumping to Trash", async () => {
  const f = await fixture();
  await open();
  await query("Storm season");
  f.story.trash = [
    ...(f.story.trash ?? []),
    { kind: "scene", id: "ten", documentId: "ten" },
  ];
  (await saveStory(f.base, f.story))._unsafeUnwrap();
  await act(async () => {
    rows()[0]?.click();
  });
  expect(f.router.state.location.pathname).toBe("/overview");
  expect(dialog().textContent).toContain("changed or could not be checked");
  expect(rows()).toHaveLength(0);
});

test("failed saves retain live searchable words and pending reads do not claim absence", async () => {
  const f = await fixture({ path: "/doc/ten" });
  await until(() => !!f.workspace.session("ten"));
  const session = required(f.workspace.session("ten"));
  f.failSave(true);
  await act(async () => {
    session.editor.tf.select({ path: [0, 0], offset: 0 });
    session.editor.tf.insertText("Unsaved needle ");
    await session.flush();
  });
  await open();
  await query("Unsaved needle");
  expect(rows()).toHaveLength(1);
  expect(dialog().textContent).toContain("have not saved");
  const hold = f.hold();
  await act(async () => {
    void f.services.find.refresh();
    await hold.started;
  });
  expect(rows()).toHaveLength(0);
  expect(dialog().textContent).toContain("Checking current writing");
  await act(async () => {
    hold.release();
  });
  expect(rows()).toHaveLength(1);
  expect(NodeApi.string(session.editor)).toContain("Unsaved needle");
});

for (const width of [320, 860, 1400])
  test(`${width}px: background, preview and kept tabs, Back and Forward follow workspace rules`, async () => {
    const f = await fixture({ width });
    await open();
    await query("boolean address");
    await act(async () => {
      key(field(), { key: "Enter", ctrlKey: true });
    });
    await until(() => !document.querySelector(".find-dialog"));
    expect(f.workspace.tabs.get()).toEqual({
      open: ["sheet:overview", "sheet:chapter/true"],
      active: "sheet:overview",
      preview: "sheet:overview",
    });
    expect(f.history.length).toBe(1);
    await act(async () => f.workspace.commands.showTab("sheet:chapter/true"));
    await until(() => f.router.state.location.pathname === "/chapter");
    await choose("Fiore");
    expect(f.router.state.location.search).toEqual({ at: "entity:wiki" });
    expect(f.workspace.tabs.get()).toMatchObject({
      active: WIKI,
      preview: WIKI,
    });
    await act(async () => {
      f.history.back();
    });
    await until(() => f.router.state.location.pathname === "/chapter");
    await act(async () => {
      f.history.forward();
    });
    await until(() => f.router.state.location.pathname === "/world");
    await act(async () => {
      f.workspace.commands.keepTab(WIKI);
    });
    await choose("Loose needle");
    expect(f.workspace.tabs.get().open).toEqual(
      expect.arrayContaining([WIKI, "draft"]),
    );
  });

test(
  "native input after established and rapid focus preserves directional selection without losing typing",
  async () => {
    const child = Bun.spawn(
      [process.execPath, "./src/app/fixtures/find-input.tsx"],
      { cwd: `${import.meta.dir}/../..`, stdout: "pipe", stderr: "pipe" },
    );
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    expect({ code, stderr, stdout }).toEqual({
      code: 0,
      stderr: "",
      stdout: "Find preserves native selection and immediate typing\n\n",
    });
  },
  SPAWN_TIMEOUT_MS,
);

test("a search invoked from a drawer control returns to its visible opener", async () => {
  const f = await fixture({ width: 320 });
  const toggle = button(f.view, "Story and world");
  await act(async () => toggle.click());
  const control = required(
    f.view.querySelector<HTMLElement>('#sidebar a[href="/overview"]'),
  );
  await act(async () => control.focus());
  await open();
  await close();
  expect(document.activeElement).toBe(toggle);
});

test("switching workspaces makes the old pending callback inert without moving new focus", async () => {
  const old = await fixture();
  await open();
  await query("Lamp");
  const hold = old.hold();
  await act(async () => {
    rows()[0]?.click();
    await hold.started;
  });
  old.unmount();
  const current = await fixture({ reader: true });
  const trigger = button(current.view, "Find");
  await act(async () => trigger.focus());
  await act(async () => hold.release());
  expect(current.router.state.location.pathname).toBe("/overview");
  expect(document.activeElement).toBe(trigger);
});

for (const change of ["edit", "move", "fail"] as const)
  test(`fresh activation rejects ${change} after the displayed query`, async () => {
    const f = await fixture();
    await open();
    await query("Storm season");
    if (change === "edit")
      (
        await f.base.documents.save(doc("ten", "Replacement words"))
      )._unsafeUnwrap();
    else if (change === "move") {
      required(f.story.scenes.find((s) => s.id === "ten")).bookId = "second";
      (await saveStory(f.base, f.story))._unsafeUnwrap();
    } else f.failRead(true);
    await act(async () => rows()[0]?.click());
    expect(f.router.state.location.pathname).toBe("/overview");
    expect(dialog().textContent).toContain("changed or could not be checked");
    expect(document.activeElement).toBe(field());
  });

test("composition lifecycle suppresses keys and native cancel even without a keyboard flag", async () => {
  await fixture();
  await act(async () => {
    document.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true }),
    );
    key(document, { key: "k", ctrlKey: true });
  });
  expect(document.querySelector(".find-dialog")).toBeNull();
  await act(async () =>
    document.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true }),
    ),
  );
  await open();
  await act(async () => {
    field().dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true }),
    );
    key(field(), { key: "Escape" });
    dialog().dispatchEvent(new Event("cancel", { cancelable: true }));
  });
  expect(dialog().open).toBe(true);
  await act(async () =>
    field().dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true }),
    ),
  );
  await close();
  expect(document.querySelector(".find-dialog")).toBeNull();
});
