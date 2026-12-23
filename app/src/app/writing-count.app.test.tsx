import { afterEach, expect, test } from "bun:test";
import assert from "node:assert/strict";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { countedStory, seedCounts } from "~/manuscript/fixtures/counts";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { saveStory } from "~/story/store";
import { createStorageConnection } from "~/workspace/connection";
import { createWorkspace } from "~/workspace/workspace";
import { createWriting } from "~/workspace/writing";
import { AppProviders } from "./hooks";
import { createLayerSource } from "./layers";
import { getPassagesController } from "./passages-controller";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});
const keyValue = () => {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
};
async function until(check: () => boolean) {
  for (let i = 0; i < 100 && !check(); i++)
    await act(() => new Promise((r) => setTimeout(r, 5)));
  expect(check()).toBe(true);
}
const failure = {
  kind: "failure",
  operation: "load",
  message: "Unavailable",
  cause: null,
} as const;
async function render({
  storage = createMemoryStorage(),
  path = "/book?id=first",
  reader = false,
  seed = true,
  currentVersion,
}: {
  storage?: StorageAdapter;
  path?: string;
  reader?: boolean;
  seed?: boolean;
  currentVersion?: () => Promise<string | null>;
} = {}) {
  if (seed) await seedCounts(storage);
  // Reconnect reuses this test adapter; keep its backing memory store open.
  const connected = { ...storage, close() {} };
  const workspace = createWorkspace({
    worldId: "counts",
    connection: createStorageConnection(connected, () => okAsync(connected)),
    tabStore: keyValue(),
    readOnly: reader,
    saveDelayMs: 60000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  let requests = 0;
  let services = await createAppServices({
    workspace,
    keyValue: keyValue(),
    layerSource: createLayerSource(),
    environment: {
      role: reader ? "reader" : "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: null,
    },
    fetch: async () => {
      requests++;
      throw Error("No request authorized");
    },
  });
  if (currentVersion) {
    services.writing.dispose();
    const writing = createWriting({
      workspace,
      bible: services.bible,
      articleDrafts: services.articleDrafts,
      currentVersion,
    });
    await writing.refresh();
    services = { ...services, writing };
  }
  const router = createAppRouter(
    workspace,
    createMemoryHistory({ initialEntries: [path] }),
  );
  const view = document.createElement("div");
  document.body.append(view);
  const root = createRoot(view);
  const rect = HTMLElement.prototype.getBoundingClientRect;
  HTMLElement.prototype.getBoundingClientRect = function () {
    const r = rect.call(this);
    return this.classList.contains("panes")
      ? ({ ...r.toJSON(), width: 1600, right: 1600 } as DOMRect)
      : r;
  };
  cleanups.push(() => {
    act(() => root.unmount());
    services.writing.dispose();
    for (const id of workspace.loaded.get()) workspace.session(id)?.dispose();
    view.remove();
    HTMLElement.prototype.getBoundingClientRect = rect;
  });
  await act(async () =>
    root.render(
      <AppProviders services={services}>
        <RouterProvider router={router} />
      </AppProviders>,
    ),
  );
  await until(
    () => view.querySelector(".writing-count, .home-manuscript") !== null,
  );
  return { view, services, workspace, router, requests: () => requests };
}
function count(view: ParentNode, label: string) {
  const node = view.querySelector<HTMLElement>(`[aria-label="${label}"]`);
  assert(node, label);
  return node;
}
function button(view: ParentNode, label: string) {
  const node = [...view.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.textContent?.trim() === label,
  );
  assert(node, label);
  return node;
}
async function visit(
  f: Awaited<ReturnType<typeof render>>,
  to: string,
  id?: string,
  at?: string,
) {
  await act(async () => {
    await f.router.navigate({
      to,
      ...(id ? { search: { id } } : at ? { search: { at } } : {}),
    });
  });
}
const local = (
  f: Awaited<ReturnType<typeof render>>,
  kind: string,
  reader = false,
) => count(f.view, `${reader ? "Saved" : "Current"} ${kind} word count`);

for (const reader of [false, true])
  test(`${reader ? "reader" : "writer"}: page counts match hand totals and actual listed scene IDs without page scans or writes`, async () => {
    const base = createMemoryStorage();
    let reads = 0;
    const storage = {
      ...base,
      readWriting: () => {
        reads++;
        return base.readWriting();
      },
    };
    const f = await render({ storage, reader });
    const before = (await base.dump())._unsafeUnwrap();
    const readBefore = reads;
    for (const [kind, id, words, ids] of [
      ["book", "first", 17, ["ten", "four", "plan", "direct"]],
      ["book", "second", 6, ["six"]],
      ["chapter", "lamp", 14, ["ten", "four", "plan"]],
      ["chapter", "empty", 0, []],
      ["chapter", "last", 6, ["six"]],
      ["chapter", "independent", 2, ["root"]],
    ] as const) {
      await visit(f, `/${kind}`, id);
      expect(
        local(f, kind, reader).querySelector("summary")?.textContent,
      ).toContain(`${words} words`);
      const links = [
        ...f.view.querySelectorAll<HTMLAnchorElement>(
          `[aria-label="${kind} contents"] a`,
        ),
      ].filter((l) => l.href.includes("/doc/") || l.href.includes("at=scene"));
      expect(
        links.map((l) =>
          l.href.includes("/doc/")
            ? decodeURIComponent(
                new URL(l.href, "http://localhost").pathname
                  .split("/")
                  .at(-1) ?? "",
              )
            : new URL(l.href, "http://localhost").searchParams
                .get("at")
                ?.slice(6),
        ),
      ).toEqual([...ids]);
      const details = local(f, kind, reader);
      const summary = details.querySelector("summary");
      assert(summary);
      await act(async () => {
        summary.focus();
        summary.click();
      });
      expect(document.activeElement).toBe(summary);
      expect(details.hasAttribute("open")).toBe(true);
      expect(button(details, "Refresh").disabled).toBe(false);
      if (reader) expect(details.textContent).not.toContain("Retry saves");
    }
    await visit(f, "/world", undefined, "scene:plan");
    expect(local(f, "scene", reader).textContent).toContain("0 words");
    expect([...f.workspace.loaded.get()]).toHaveLength(0);
    expect(reads).toBe(readBefore);
    expect((await base.dump())._unsafeUnwrap()).toEqual(before);
    expect(f.requests()).toBe(0);
    expect(f.view.querySelector(".rail .writing-count")).toBeNull();
  });

test("conflicting and split assignments use the exact listed IDs with the placement warning and telling order", async () => {
  const base = createMemoryStorage();
  const story = countedStory();
  story.scenes = story.scenes.map((s) =>
    s.id === "four"
      ? { ...s, bookId: "second" }
      : s.id === "direct"
        ? { ...s, chapterId: "missing" }
        : s,
  );
  // Split the second book's run around the first book's plans and direct prose.
  story.scenes = [
    ...story.scenes.slice(0, 1),
    ...story.scenes.slice(4, 5),
    ...story.scenes.slice(1, 4),
    ...story.scenes.slice(5),
  ];
  await seedCounts(base, story);
  const f = await render({ storage: base, seed: false });
  expect(local(f, "book").textContent).toContain("13 words");
  expect(f.view.querySelector(".manuscript-page")?.textContent).toContain(
    "assignments conflict",
  );
  await visit(f, "/book", "second");
  expect(local(f, "book").textContent).toContain("10 words");
  expect(
    [
      ...f.view.querySelectorAll<HTMLAnchorElement>(
        '[aria-label="book contents"] a',
      ),
    ].map((l) => new URL(l.href, "http://localhost").pathname),
  ).toEqual(["/doc/six", "/doc/four"]);
  await visit(f, "/chapter", "lamp");
  expect(local(f, "chapter").textContent).toContain("14 words");
  await visit(f, "/overview");
  expect(count(f.view, "Current manuscript").textContent).toContain("28 words");
});

test("scene count follows rapid typing, selection, Undo, alternatives and both panes while tools and title keep their DOM", async () => {
  const base = createMemoryStorage();
  let reads = 0;
  const f = await render({
    storage: {
      ...base,
      readWriting: () => {
        reads++;
        return base.readWriting();
      },
    },
    path: "/doc/four",
  });
  await until(() => f.workspace.session("four") !== undefined);
  const session = f.workspace.session("four");
  assert(session);
  const title = f.view.querySelector(".title-field");
  const tools = f.view.querySelector(".document-toolbar");
  assert(tools);
  expect(tools.querySelectorAll("button")).toHaveLength(4);
  const readBefore = reads;
  await act(async () => {
    session.editor.tf.select({ path: [0, 0], offset: 23 });
    session.editor.tf.insertText(" five");
  });
  await until(
    () =>
      local(f, "scene")
        .querySelector("summary")
        ?.textContent?.includes("5 words") === true,
  );
  const selection = structuredClone(session.editor.selection);
  const summary = local(f, "scene").querySelector("summary");
  assert(summary);
  await act(async () => {
    summary.focus();
    summary.click();
  });
  expect(session.editor.selection).toEqual(selection);
  expect(f.view.querySelector(".title-field")).toBe(title);
  expect(f.view.querySelector(".document-toolbar")).toBe(tools);
  await act(async () => {
    session.editor.tf.undo();
  });
  await until(
    () => local(f, "scene").textContent?.includes("4 words") === true,
  );
  const ctrl = getPassagesController(session);
  await act(async () => {
    const alternative = (
      await ctrl.branchBlocks(["prose"], {
        label: "PRIVATE ALTERNATIVE",
        text: "One [[private note]]",
        activate: false,
      })
    )._unsafeUnwrap();
    (
      await ctrl.switchAlternative(alternative.branchId, alternative.versionId)
    )._unsafeUnwrap();
  });
  await until(() => local(f, "scene").textContent?.includes("1 word") === true);
  expect(local(f, "scene").textContent).not.toContain("private");
  expect(reads).toBe(readBefore);
  await act(async () => f.workspace.commands.splitRight());
  await until(
    () =>
      f.view.querySelectorAll(
        '.writing-count[aria-label="Current scene word count"]',
      ).length === 2,
  );
  expect(
    [...f.view.querySelectorAll(".writing-count summary")].map(
      (s) => s.textContent,
    ),
  ).toEqual(["Current scene · 1 word", "Current scene · 1 word"]);
  expect(f.view.querySelectorAll(".document-toolbar > button")).toHaveLength(4);
  expect(f.requests()).toBe(0);
});

for (const reader of [false, true])
  for (const activation of ["pointer", "focus"])
    test(`${reader ? "reader" : "writer"}: mirror count survives ${activation}, Refresh and a later prose transfer`, async () => {
      const base = createMemoryStorage();
      const f = await render({ storage: base, reader, path: "/doc/four" });
      await act(async () => f.workspace.commands.splitRight());
      await until(() => f.view.querySelector(".document-mirror") !== null);
      const mirror = f.view.querySelector<HTMLElement>(".document-mirror");
      const pane = mirror?.closest<HTMLElement>(".pane");
      const details =
        mirror?.querySelector<HTMLDetailsElement>(".writing-count");
      const summary = details?.querySelector("summary");
      assert(mirror && pane && details && summary);
      const tabs = structuredClone(f.workspace.tabs.get());
      const location = f.router.state.location.href;
      const session = f.workspace.session("four");
      const selection = structuredClone(session?.editor.selection);
      await act(async () => {
        if (activation === "pointer")
          summary.dispatchEvent(
            new MouseEvent("pointerdown", { bubbles: true }),
          );
        summary.focus();
      });
      expect(summary.isConnected).toBe(true);
      expect(document.activeElement).toBe(summary);
      await act(async () => summary.click());
      expect(details.open).toBe(true);
      const refresh = button(details, "Refresh");
      const before = (await base.dump())._unsafeUnwrap();
      await act(async () => {
        refresh.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
        refresh.focus();
        refresh.click();
      });
      await until(() => refresh.getAttribute("aria-disabled") === "false");
      expect(details.isConnected).toBe(true);
      expect(details.open).toBe(true);
      expect(document.activeElement).toBe(refresh);
      expect(f.workspace.tabs.get()).toEqual(tabs);
      expect(f.router.state.location.href).toBe(location);
      expect(session?.editor.selection).toEqual(selection);
      expect((await base.dump())._unsafeUnwrap()).toEqual(before);
      expect(f.requests()).toBe(0);
      if (reader) expect(details.textContent).not.toContain("Retry saves");
      const prose = mirror.querySelector(".mirror-prose");
      assert(prose);
      await act(async () =>
        prose.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })),
      );
      await until(() => pane.querySelector(".prose") !== null);
      expect(f.workspace.session("four")).toBe(session);
      expect(f.view.querySelectorAll(".prose")).toHaveLength(1);
      expect(pane.dataset.focused).toBe("true");
    });

test("scene records reset disclosure and Retry saves while another document is saving", async () => {
  const base = createMemoryStorage();
  let fail = false;
  let hold = false;
  const gate = Promise.withResolvers<void>();
  cleanups.push(() => gate.resolve());
  const storage = {
    ...base,
    documents: {
      ...base.documents,
      save: (record: Parameters<StorageAdapter["documents"]["save"]>[0]) =>
        fail
          ? errAsync(failure)
          : hold
            ? ResultAsync.fromSafePromise(gate.promise).andThen(() =>
                base.documents.save(record),
              )
            : base.documents.save(record),
    },
    batch: (writes: Parameters<StorageAdapter["batch"]>[0]) =>
      fail
        ? errAsync(failure)
        : hold
          ? ResultAsync.fromSafePromise(gate.promise).andThen(() =>
              base.batch(writes),
            )
          : base.batch(writes),
  };
  const f = await render({ storage, path: "/world?at=scene%3Afour" });
  await act(async () => {
    const four = (
      await f.workspace.commands.openDocument("four", { background: true })
    )._unsafeUnwrap();
    const six = (
      await f.workspace.commands.openDocument("six", { background: true })
    )._unsafeUnwrap();
    four.editor.tf.select({ path: [0, 0], offset: 0 });
    four.editor.tf.insertText("Unsaved ");
    fail = true;
    await four.flush();
    fail = false;
    six.editor.tf.select({ path: [0, 0], offset: 0 });
    six.editor.tf.insertText("Pending ");
    hold = true;
    void six.flush();
  });
  const old = local(f, "scene");
  await act(async () => old.querySelector("summary")?.click());
  expect(old.hasAttribute("open")).toBe(true);
  expect(button(old, "Retry saves")).toBeDefined();
  await visit(f, "/world", undefined, "scene:plan");
  const next = local(f, "scene");
  expect(next).not.toBe(old);
  expect(next.hasAttribute("open")).toBe(false);
  expect(next.textContent).toContain("0 words");
  expect(next.textContent).not.toContain("Retry saves");
  await act(async () => {
    hold = false;
    gate.resolve();
  });
});

test("a plan becomes prose once and counts its first character while its first link refresh is held", async () => {
  const base = createMemoryStorage();
  let hold = false;
  let intercept = false;
  const gate = Promise.withResolvers<void>();
  cleanups.push(() => gate.resolve());
  const storage = {
    ...base,
    batch: (writes: Parameters<StorageAdapter["batch"]>[0]) =>
      base.batch(writes).map((result) => {
        if (intercept && writes.some((w) => w.kind === "saveDocument"))
          hold = true;
        return result;
      }),
    storyRecords: {
      ...base.storyRecords,
      list: () =>
        hold
          ? ResultAsync.fromSafePromise(gate.promise).andThen(() =>
              base.storyRecords.list(),
            )
          : base.storyRecords.list(),
    },
  };
  const f = await render({ storage, path: "/world?at=scene%3Aplan" });
  expect(local(f, "scene").textContent).toContain("0 words");
  intercept = true;
  let id = "";
  await act(async () => {
    id = (await f.services.manuscript.startProse("plan"))._unsafeUnwrap()
      .documentId;
  });
  const session = f.workspace.session(id);
  assert(session);
  await visit(f, "/doc/$documentId".replace("$documentId", id));
  await act(async () => {
    session.editor.tf.select({ path: [0, 0], offset: 0 });
    session.editor.tf.insertText("A");
  });
  await until(() => local(f, "scene").textContent?.includes("1 word") === true);
  expect(session.editor.children[0]).toMatchObject({
    children: [{ text: "A" }],
  });
  const selection = structuredClone(session.editor.selection);
  await act(async () => {
    session.editor.tf.insertText(" first");
  });
  expect(selection?.anchor.offset).toBe(1);
  await until(
    () => local(f, "scene").textContent?.includes("2 words") === true,
  );
  expect(f.view.querySelectorAll(".document-toolbar > button")).toHaveLength(4);
  hold = false;
  gate.resolve();
  await act(async () => f.services.manuscript.refresh());
  await act(async () => {
    expect(
      (await f.services.manuscript.startProse("plan"))._unsafeUnwrap()
        .documentId,
    ).toBe(id);
  });
  expect(f.requests()).toBe(0);
});

test("missing or disputed bodies and interrupted recovery affect their own scopes while unrelated pages remain complete", async () => {
  const base = createMemoryStorage();
  await seedCounts(base);
  (await base.documents.delete("four"))._unsafeUnwrap();
  const f = await render({ storage: base, seed: false });
  expect(local(f, "book").textContent).toContain("Count incomplete");
  expect(local(f, "book").textContent).not.toContain("13 words");
  expect(local(f, "book").textContent).toContain("Saved writing is missing.");
  await visit(f, "/book", "second");
  expect(local(f, "book").textContent).toContain("6 words");
  await visit(f, "/chapter", "empty");
  expect(local(f, "chapter").textContent).toContain("0 words");
  await visit(f, "/world", undefined, "scene:loose");
  expect(local(f, "scene").textContent).toContain("3 words");
  const story = countedStory();
  story.entities = [
    {
      id: "hidden",
      name: "HIDDEN OWNER",
      kind: "place",
      notes: "",
      documentId: "four",
    },
  ];
  story.trash = [{ kind: "entity", id: "hidden", documentId: "four" }];
  (await saveStory(base, story))._unsafeUnwrap();
  await act(async () => {
    await f.services.bible.refresh();
    await f.services.writing.refresh();
  });
  await visit(f, "/chapter", "lamp");
  expect(local(f, "chapter").textContent).toContain(
    "Ownership could not be confirmed",
  );
  expect(local(f, "chapter").textContent).not.toContain("HIDDEN");
  (
    await base.documents.save({
      id: "six",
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
              id: "partial",
              children: [{ text: "UNFINISHED BODY" }],
            },
          ],
        },
      ],
    })
  )._unsafeUnwrap();
  await act(async () => f.services.writing.refresh());
  await visit(f, "/book", "second");
  expect(local(f, "book").textContent).toContain(
    "Unfinished generation. Reopen and save it",
  );
  expect(local(f, "book").textContent).not.toContain("UNFINISHED BODY");
  await visit(f, "/doc/six");
  expect(local(f, "scene").textContent).toContain("Count incomplete");
  const session = f.workspace.session("six");
  assert(session);
  await act(async () => {
    await session.flush();
    await f.services.writing.refresh();
  });
  await until(
    () => local(f, "scene").textContent?.includes("2 words") === true,
  );
});

for (const target of ["book", "chapter", "scene", "world"] as const)
  test(`${target}: a closed saved editor is being checked, unrelated scopes stay useful, and no previous total is current`, async () => {
    const base = createMemoryStorage();
    let hold = false;
    const gate = Promise.withResolvers<string | null>();
    const f = await render({
      storage: base,
      currentVersion: () => (hold ? gate.promise : Promise.resolve("main")),
    });
    await act(async () => {
      const session = (
        await f.workspace.commands.openDocument("four")
      )._unsafeUnwrap();
      session.editor.tf.setValue([
        {
          type: "p",
          id: "prose",
          children: [{ text: "[[Four more written words]] Safe" }],
        },
      ]);
      hold = true;
      (await f.workspace.commands.closeTab("four"))._unsafeUnwrap();
    });
    await visit(
      f,
      target === "world"
        ? "/overview"
        : target === "scene"
          ? "/world"
          : `/${target}`,
      target === "book" ? "first" : target === "chapter" ? "lamp" : undefined,
      target === "scene" ? "scene:four" : undefined,
    );
    const node =
      target === "world"
        ? count(f.view, "Current manuscript")
        : local(f, target);
    expect(node.textContent).toContain("Checking saved writing");
    expect(node.textContent).not.toContain("could not be read");
    expect(node.textContent).not.toContain("Refresh to read it again");
    expect(
      node.querySelector("summary, .home-word-total")?.textContent,
    ).not.toMatch(/\d+ words/);
    await visit(f, "/book", "second");
    expect(local(f, "book").textContent).toContain("6 words");
    hold = false;
    await act(async () => {
      gate.resolve("main");
    });
    await visit(f, "/world", undefined, "scene:four");
    expect(local(f, "scene").textContent).toContain("1 word");
    expect(local(f, "scene").textContent).not.toContain("Four more");
  });

for (const target of ["book", "chapter", "world"] as const)
  for (const problem of [
    "missing",
    "invalid",
    "disputed",
    "generation",
  ] as const)
    test(`${target}: pending validation and ${problem} both stay visible with their recovery advice`, async () => {
      const base = createMemoryStorage();
      const story = countedStory();
      if (problem === "disputed")
        story.entities = [
          {
            id: "hidden",
            name: "PRIVATE OWNER",
            kind: "place",
            notes: "",
            documentId: "ten",
          },
        ];
      await seedCounts(base, story);
      if (problem === "missing")
        (await base.documents.delete("ten"))._unsafeUnwrap();
      else if (problem === "invalid" || problem === "generation")
        (
          await base.documents.save({
            id: "ten",
            title: "",
            updatedAt: 1,
            content:
              problem === "invalid"
                ? { invalid: "PRIVATE BODY" }
                : [
                    {
                      type: "ai_segment",
                      id: "stream",
                      status: "generating",
                      children: [
                        {
                          type: "p",
                          id: "partial",
                          children: [{ text: "PRIVATE BODY" }],
                        },
                      ],
                    },
                  ],
          })
        )._unsafeUnwrap();
      let hold = false;
      const gate = Promise.withResolvers<string | null>();
      cleanups.push(() => gate.resolve("main"));
      const f = await render({
        storage: base,
        seed: false,
        currentVersion: () => (hold ? gate.promise : Promise.resolve("main")),
      });
      await act(async () => {
        const session = (
          await f.workspace.commands.openDocument("four")
        )._unsafeUnwrap();
        session.editor.tf.select({ path: [0, 0], offset: 0 });
        session.editor.tf.insertText("Safe ");
        hold = true;
        (await f.workspace.commands.closeTab("four"))._unsafeUnwrap();
      });
      await visit(
        f,
        target === "world" ? "/overview" : `/${target}`,
        target === "book" ? "first" : target === "chapter" ? "lamp" : undefined,
      );
      const node =
        target === "world"
          ? count(f.view, "Current manuscript")
          : local(f, target);
      expect(
        node.querySelector("summary, .home-word-total")?.textContent,
      ).toContain(
        target === "world" ? "Manuscript total incomplete" : "Count incomplete",
      );
      expect(node.textContent).toContain("Checking saved writing…");
      expect(node.textContent).toContain("Validation alone will not resolve");
      expect(node.textContent).toContain("Refresh to read it again");
      expect(node.textContent).not.toContain("Affected counts will return");
      expect(node.textContent).not.toContain("PRIVATE");
      expect(node.textContent).toContain(
        problem === "missing"
          ? "Saved writing is missing"
          : problem === "invalid"
            ? "Saved writing could not be read"
            : problem === "disputed"
              ? "Ownership could not be confirmed"
              : "Unfinished generation. Reopen and save it",
      );
      await act(async () => {
        hold = false;
        gate.resolve("main");
      });
      expect(node.textContent).toContain("incomplete");
      expect(node.textContent).not.toContain("Checking saved writing");
    });

test("reader Refresh is read-only, reports actual failures and retries without an obsolete number", async () => {
  const base = createMemoryStorage();
  let fail = false;
  const f = await render({
    storage: {
      ...base,
      readWriting: () => (fail ? errAsync(failure) : base.readWriting()),
    },
    reader: true,
  });
  expect(local(f, "book", true).textContent).toContain("17 words");
  const before = (await base.dump())._unsafeUnwrap();
  fail = true;
  await act(async () => button(local(f, "book", true), "Refresh").click());
  expect(local(f, "book", true).textContent).toContain("could not be read");
  expect(local(f, "book", true).textContent).not.toContain("17 words");
  await until(
    () =>
      button(local(f, "book", true), "Refresh").getAttribute(
        "aria-disabled",
      ) === "false",
  );
  fail = false;
  await act(async () => button(local(f, "book", true), "Refresh").click());
  await until(
    () => local(f, "book", true).textContent?.includes("17 words") === true,
  );
  expect((await base.dump())._unsafeUnwrap()).toEqual(before);
  expect([...f.workspace.loaded.get()]).toHaveLength(0);
  expect(f.requests()).toBe(0);
});

test("fallback counts are labelled approximate on scene, chapter and book pages, with singular words and long titles", async () => {
  const segmenter = Intl.Segmenter;
  Object.defineProperty(Intl, "Segmenter", {
    configurable: true,
    value: undefined,
  });
  try {
    const base = createMemoryStorage();
    const story = countedStory();
    story.books = story.books.map((b) => ({
      ...b,
      title: "A very long repeated title ".repeat(30),
    }));
    await seedCounts(base, story);
    (
      await base.documents.save({
        id: "four",
        title: "",
        updatedAt: 1,
        content: [{ type: "p", id: "prose", children: [{ text: "One" }] }],
      })
    )._unsafeUnwrap();
    const f = await render({ storage: base, seed: false });
    expect(local(f, "book").textContent).toContain("Approximately 14 words");
    await visit(f, "/chapter", "lamp");
    expect(local(f, "chapter").textContent).toContain("Approximately 11 words");
    await visit(f, "/world", undefined, "scene:four");
    expect(local(f, "scene").textContent).toContain("Approximately 1 word");
    await visit(f, "/chapter", "empty");
    expect(local(f, "chapter").textContent).toContain("0 words");
  } finally {
    Object.defineProperty(Intl, "Segmenter", {
      configurable: true,
      value: segmenter,
    });
  }
});

test("failed scoped saves retain the live total and retire Retry saves after recovery, preserving local focus", async () => {
  const base = createMemoryStorage();
  let fail = false;
  const storage = {
    ...base,
    documents: {
      ...base.documents,
      save: (record: Parameters<StorageAdapter["documents"]["save"]>[0]) =>
        fail ? errAsync(failure) : base.documents.save(record),
    },
    batch: (writes: Parameters<StorageAdapter["batch"]>[0]) =>
      fail ? errAsync(failure) : base.batch(writes),
  };
  const f = await render({ storage, path: "/doc/four" });
  const session = f.workspace.session("four");
  assert(session);
  await act(async () => {
    session.editor.tf.select({ path: [0, 0], offset: 23 });
    session.editor.tf.insertText(" five");
  });
  fail = true;
  await act(async () => {
    await session.flush();
  });
  const node = local(f, "scene");
  expect(node.querySelector("summary")?.textContent).toContain(
    "5 words · Not saved",
  );
  const summary = node.querySelector("summary");
  assert(summary);
  await act(async () => summary.click());
  const retry = button(node, "Retry saves");
  await act(async () => retry.focus());
  fail = false;
  await act(async () => retry.click());
  await until(() => !node.contains(retry));
  expect(document.activeElement).toBe(button(node, "Refresh"));
  expect(node.textContent).toContain("5 words");
  expect(node.textContent).not.toContain("Not saved");
});

test("a reader's writing page counts saved prose and refreshes another writer's changes without altering storage", async () => {
  const base = createMemoryStorage();
  const f = await render({ storage: base, reader: true, path: "/doc/four" });
  const node = local(f, "scene", true);
  expect(node.textContent).toContain("4 words");
  const summary = node.querySelector("summary");
  assert(summary);
  await act(async () => {
    summary.focus();
    summary.click();
  });
  (
    await base.documents.save({
      id: "four",
      title: "",
      updatedAt: 1,
      content: [
        {
          type: "p",
          id: "prose",
          children: [{ text: "Saved replacement prose" }],
        },
      ],
    })
  )._unsafeUnwrap();
  const before = (await base.dump())._unsafeUnwrap();
  expect(node.textContent).toContain("4 words");
  await act(async () => button(node, "Refresh").click());
  await until(() => node.textContent?.includes("3 words") === true);
  expect(node.textContent).not.toContain("Retry saves");
  expect((await base.dump())._unsafeUnwrap()).toEqual(before);
  expect(f.requests()).toBe(0);
});
