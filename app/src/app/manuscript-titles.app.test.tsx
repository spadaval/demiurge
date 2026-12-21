import { afterEach, expect, test } from "bun:test";
import assert from "node:assert/strict";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { countedStory, seedCounts } from "~/manuscript/fixtures/counts";
import { openIndexedDbStorage, openRevisionStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { createStorageConnection } from "~/workspace/connection";
import { createWorkspace } from "~/workspace/workspace";
import { articleDraftKey } from "./article-drafts";
import { AppProviders } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
import { containerTab } from "./tab-routes";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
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
function gate() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const failure = {
  kind: "failure",
  operation: "save",
  message: "Title write refused",
  cause: null,
} as const;
type Kind = "scene" | "book" | "chapter";
const expected = `# The Salt Light

## The Lamp

### Arrival

Storm season Hold fast The light flickered It went out

## Arrival

Direct book prose

# Arrival

Unassigned scene prose
`;
const replacement = (kind: Kind, title: string) =>
  expected.replace(
    kind === "scene"
      ? "### Arrival\n"
      : kind === "book"
        ? "# The Salt Light\n"
        : "## The Lamp\n",
    `${kind === "scene" ? "###" : kind === "book" ? "#" : "##"} ${title}\n`,
  );
async function settle() {
  await act(async () => {
    for (let i = 0; i < 80; i++) await Promise.resolve();
  });
}
// fake-indexeddb completes transactions on event-loop turns, not microtasks.
async function until(done: () => boolean) {
  for (let turns = 0; !done() && turns < 1000; turns++)
    await act(
      async () => new Promise<void>((resolve) => setImmediate(resolve)),
    );
  expect(done()).toBe(true);
}
async function type(input: HTMLInputElement, text: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function button(node: ParentNode, name: string) {
  const el = [...node.querySelectorAll<HTMLButtonElement>("button")].find(
    (el) => el.textContent?.trim() === name,
  );
  assert(el, name);
  return el;
}

async function fixture(
  adapter: "memory" | "indexeddb",
  kind: Kind,
  reader = false,
  deferOpen = false,
) {
  const base =
    adapter === "memory"
      ? createMemoryStorage()
      : (
          await openIndexedDbStorage({
            factory: new IDBFactory(),
            name: "title-download",
          })
        )._unsafeUnwrap();
  const story = countedStory();
  await seedCounts(base, {
    ...story,
    scenes: story.scenes.filter((s) =>
      ["ten", "four", "direct", "loose", "plan"].includes(s.id),
    ),
  });
  (
    await base.documents.save({
      id: "four",
      title: "Omitted scene",
      updatedAt: 2,
      content: [
        {
          type: "p",
          id: "only-notes",
          children: [{ text: "[[PRIVATE OMITTED BODY]]" }],
        },
      ],
    })
  )._unsafeUnwrap();
  let refuse = false,
    writes = 0,
    holdWrite = false,
    readCount = 0,
    holdRead = 0;
  const writeStarted = gate(),
    writeRelease = gate(),
    readStarted = gate(),
    readRelease = gate();
  const storage: StorageAdapter = {
    ...base,
    batch: (batch) => {
      writes++;
      if (holdWrite) {
        holdWrite = false;
        writeStarted.resolve();
        return ResultAsync.fromSafePromise(writeRelease.promise).andThen(() =>
          refuse ? errAsync(failure) : base.batch(batch),
        );
      }
      return refuse ? errAsync(failure) : base.batch(batch);
    },
    readWriting: () => {
      if (++readCount !== holdRead) return base.readWriting();
      return ResultAsync.fromSafePromise(
        (async () => {
          const data = await base.readWriting();
          readStarted.resolve();
          await readRelease.promise;
          return data;
        })(),
      ).andThen((r) => r);
    },
  };
  const connected = { ...storage, close() {} };
  const revisions = (
    await openRevisionStorage({
      name: "title-history",
      factory: new IDBFactory(),
      create: true,
    })
  )._unsafeUnwrap();
  let versionChecks = 0,
    holdVersion = 0;
  const versionStarted = gate(),
    versionRelease = gate();
  const workspace = createWorkspace({
    worldId: "title-download",
    connection: createStorageConnection(connected, () => okAsync(connected)),
    tabStore: keyValue(),
    readOnly: reader,
    schedule: () => () => {},
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  const services = await createAppServices({
    workspace,
    keyValue: keyValue(),
    layerSource: createLayerSource(),
    environment: {
      role: reader ? "reader" : "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: "Titles",
    },
    history: {
      active: "main",
      name: "Main",
      store: {
        ...revisions,
        state: () => {
          if (++versionChecks !== holdVersion) return revisions.state();
          versionStarted.resolve();
          return ResultAsync.fromSafePromise(versionRelease.promise).andThen(
            () => revisions.state(),
          );
        },
      },
    },
    fetch: async () => {
      throw Error("No external calls permitted");
    },
  });
  const router = createAppRouter(
    workspace,
    createMemoryHistory({ initialEntries: ["/overview"] }),
  );
  const view = document.createElement("div");
  document.body.append(view);
  const root = createRoot(view);
  await act(async () =>
    root.render(
      <AppProviders services={services}>
        <RouterProvider router={router} />
      </AppProviders>,
    ),
  );
  await act(async () => workspace.commands.splitRight());
  const open = async () => {
    await act(async () => {
      if (kind === "scene")
        await router.navigate({
          to: "/doc/$documentId",
          params: { documentId: "ten" },
        });
      else if (kind === "book")
        await router.navigate({ to: "/book", search: { id: "first" } });
      else await router.navigate({ to: "/chapter", search: { id: "lamp" } });
    });
    await settle();
    await until(
      () =>
        view.querySelector(
          `input[aria-label="${kind === "scene" ? "Title" : kind === "book" ? "Book title" : "Chapter title"}"]`,
        ) !== null,
    );
  };
  if (!deferOpen) await open();
  const urls: Blob[] = [],
    releases: Promise<void>[] = [];
  const oldCreate = URL.createObjectURL,
    oldRevoke = URL.revokeObjectURL,
    oldClick = HTMLAnchorElement.prototype.click;
  const revoked = new Map<string, () => void>();
  URL.createObjectURL = (blob) => {
    assert(blob instanceof Blob);
    urls.push(blob);
    const url = `blob:title-${urls.length}`;
    const release = gate();
    releases.push(release.promise);
    revoked.set(url, release.resolve);
    return url;
  };
  URL.revokeObjectURL = (url) => revoked.get(url)?.();
  HTMLAnchorElement.prototype.click = () => {};
  cleanups.push(async () => {
    writeRelease.resolve();
    readRelease.resolve();
    versionRelease.resolve();
    await act(async () => root.unmount());
    services.writing.dispose();
    for (const id of workspace.loaded.get()) workspace.session(id)?.dispose();
    view.remove();
    await Promise.all(releases);
    URL.createObjectURL = oldCreate;
    URL.revokeObjectURL = oldRevoke;
    HTMLAnchorElement.prototype.click = oldClick;
    base.close();
    revisions.close();
  });
  const home = () => {
    const el = view.querySelector<HTMLElement>(
      '[aria-label="Manuscript download"]',
    );
    assert(el);
    return el;
  };
  const input = () => {
    const el = view.querySelector<HTMLInputElement>(
      `input[aria-label="${kind === "scene" ? "Title" : kind === "book" ? "Book title" : "Chapter title"}"]`,
    );
    assert(el);
    return el;
  };
  const waitSaved = async () => {
    await until(() =>
      kind === "scene"
        ? !services.bible.edits.pending() &&
          (!services.titleDrafts.of("ten").hasPending() ||
            services.titleDrafts.of("ten").state.get().problem !== null)
        : !services.manuscriptPages
            .field(kind, kind === "book" ? "first" : "lamp", "title")
            .state.get().saving,
    );
    await settle();
  };
  const save = async (wait = true) => {
    await act(async () => {
      if (kind === "scene") {
        input().focus();
        input().blur();
      } else button(view, `Save ${kind} title`).click();
    });
    await settle();
    if (wait) await waitSaved();
  };
  return {
    services,
    workspace,
    view,
    storage,
    urls,
    input,
    open,
    save,
    home,
    writeStarted,
    writeRelease,
    readStarted,
    readRelease,
    versionStarted,
    versionRelease,
    waitSaved,
    holdVersion: () => {
      versionChecks = 0;
      holdVersion = 3;
    },
    writes: () => writes,
    refuse: (value: boolean) => {
      refuse = value;
    },
    holdWrite: () => {
      holdWrite = true;
    },
    holdRead: (which: number) => {
      readCount = 0;
      holdRead = which;
    },
    download: async (wait = true, focus = false) => {
      await act(async () => {
        const trigger = button(home(), "Download manuscript");
        if (focus) trigger.focus();
        trigger.click();
      });
      await settle();
      if (wait)
        await until(
          () =>
            button(home(), "Download manuscript").getAttribute(
              "aria-disabled",
            ) === "false",
        );
    },
    close: async () => {
      await act(async () => {
        await workspace.commands.closeTab(
          kind === "scene"
            ? "ten"
            : containerTab(kind, kind === "book" ? "first" : "lamp"),
        );
      });
      await settle();
    },
    discard: async () => {
      await act(async () => {
        if (kind === "scene") services.titleDrafts.of("ten").discard();
        else button(view, `Discard ${kind} title`).click();
      });
    },
  };
}

for (const adapter of ["memory", "indexeddb"] as const) {
  for (const kind of ["scene", "book", "chapter"] as const) {
    for (const scenario of [
      "dirty",
      "failed",
      "held",
      "late",
      "version",
      "closed",
      ...(kind !== "scene" ? ["closed-dirty" as const] : []),
      ...(kind === "scene" ? ["blur" as const] : []),
    ] as const) {
      test(`${adapter}: ${kind} ${scenario} title refuses mounted split download; fresh save produces the complete file`, async () => {
        const f = await fixture(adapter, kind, false, scenario === "version");
        if (scenario === "late") {
          f.holdRead(2);
          await f.download(false);
          await f.readStarted.promise;
        }
        if (scenario === "version") {
          f.holdVersion();
          await f.download(false);
          await f.versionStarted.promise;
          await f.open();
        }
        await type(f.input(), "New title");
        if (scenario === "failed" || scenario === "closed") {
          f.refuse(true);
          await f.save();
          expect(f.view.querySelector(".save-problem")).not.toBeNull();
        }
        if (scenario === "held") {
          f.holdWrite();
          await f.save(false);
          await f.writeStarted.promise;
        }
        if (scenario === "closed" || scenario === "closed-dirty")
          await f.close();
        if (scenario === "blur") {
          f.refuse(true);
          await act(async () => f.input().focus());
        }
        const writes = f.writes();
        if (scenario === "late") {
          await act(async () => f.readRelease.resolve());
          await until(
            () =>
              button(f.home(), "Download manuscript").getAttribute(
                "aria-disabled",
              ) === "false",
          );
        } else if (scenario === "version") {
          await act(async () => f.versionRelease.resolve());
          await until(
            () =>
              button(f.home(), "Download manuscript").getAttribute(
                "aria-disabled",
              ) === "false",
          );
        } else await f.download(true, scenario === "blur");
        expect(f.urls).toHaveLength(0);
        expect(f.home().querySelector('[role="alert"]')?.textContent).toMatch(
          /title.*save|title.*saving/i,
        );
        if (scenario === "blur") {
          await f.waitSaved();
          expect(f.view.querySelector(".save-problem")).not.toBeNull();
          expect(f.writes()).toBeGreaterThan(writes);
        } else expect(f.writes()).toBe(writes);
        if (scenario === "closed" || scenario === "closed-dirty")
          await f.open();
        expect(f.input().value).toBe("New title");
        f.refuse(false);
        if (scenario === "held") {
          await act(async () => f.writeRelease.resolve());
          await f.waitSaved();
        } else await f.save();
        expect(f.urls).toHaveLength(0);
        await f.download();
        expect(f.urls).toHaveLength(1);
        expect(await f.urls[0]?.text()).toBe(replacement(kind, "New title"));
        expect(f.input().value).toBe("New title");
      });
    }
    test(`${adapter}: ${kind} discard allows only a fresh complete download`, async () => {
      const f = await fixture(adapter, kind);
      await type(f.input(), "Discard me");
      await f.download();
      expect(f.urls).toHaveLength(0);
      await f.discard();
      expect(f.urls).toHaveLength(0);
      await f.download();
      expect(await f.urls[0]?.text()).toBe(expected);
    });
    test(`${adapter}: ${kind} edit and discard during the last await invalidates only that attempt`, async () => {
      const f = await fixture(adapter, kind);
      f.holdVersion();
      await f.download(false);
      await f.versionStarted.promise;
      await type(f.input(), "Discard before handoff");
      await f.discard();
      await act(async () => f.versionRelease.resolve());
      await until(
        () =>
          button(f.home(), "Download manuscript").getAttribute(
            "aria-disabled",
          ) === "false",
      );
      expect(f.urls).toHaveLength(0);
      expect(f.home().querySelector('[role="alert"]')?.textContent).toContain(
        "title",
      );
      await f.download();
      expect(await f.urls[0]?.text()).toBe(expected);
    });
  }
  test(`${adapter}: unrelated owners, fields and omitted headings do not block or enter the file`, async () => {
    const f = await fixture(adapter, "book");
    await act(async () => {
      for (const key of ["notes", "synopsis", "summary", "wordTarget"] as const)
        f.services.manuscriptPages
          .field("book", "first", key)
          .type("UNRELATED DRAFT");
      f.services.manuscriptPages
        .field("book", "second", "title")
        .type("EMPTY BOOK");
      f.services.manuscriptPages
        .field("chapter", "empty", "title")
        .type("EMPTY CHAPTER");
      for (const key of [
        "four",
        "plan",
        "draft",
        articleDraftKey({ kind: "entity", id: "wiki" }),
      ])
        f.services.titleDrafts.of(key).type("UNRELATED TITLE");
    });
    const before = f.writes();
    await f.download();
    expect(await f.urls[0]?.text()).toBe(expected);
    expect(f.writes()).toBe(before);
    expect(f.services.manuscriptPages.hasPending()).toBe(true);
    expect(f.services.titleDrafts.hasPending()).toBe(true);
  });
  test(`${adapter}: reader ignores local heading drafts and downloads saved-only without writes`, async () => {
    const f = await fixture(adapter, "chapter", true);
    await act(async () => {
      f.services.titleDrafts.of("ten").type("UNSAVED SCENE");
      f.services.manuscriptPages
        .field("book", "first", "title")
        .type("UNSAVED BOOK");
      f.services.manuscriptPages
        .field("chapter", "lamp", "title")
        .type("UNSAVED CHAPTER");
    });
    const before = f.writes();
    await f.download();
    expect(await f.urls[0]?.text()).toBe(expected);
    expect(f.writes()).toBe(before);
    expect(f.input().readOnly).toBe(true);
  });
  test(`${adapter}: discarding unrelated fields during preparation does not invent a title edit`, async () => {
    const f = await fixture(adapter, "book");
    f.holdVersion();
    await f.download(false);
    await f.versionStarted.promise;
    await act(async () => {
      f.services.manuscriptPages
        .field("book", "first", "notes")
        .type("Discard notes only");
      f.services.manuscriptPages.discard("book", "first");
    });
    await act(async () => f.versionRelease.resolve());
    await until(
      () =>
        button(f.home(), "Download manuscript").getAttribute(
          "aria-disabled",
        ) === "false",
    );
    expect(await f.urls[0]?.text()).toBe(expected);
  });
  for (const refused of [false, true]) {
    test(`${adapter}: queued scene renames ${refused ? "fail and retry" : "succeed"} without losing the latest title`, async () => {
      const f = await fixture(adapter, "scene");
      f.holdWrite();
      await type(f.input(), "First queued");
      await f.save(false);
      await f.writeStarted.promise;
      await type(f.input(), "Latest queued");
      await f.save(false);
      await f.download();
      expect(f.urls).toHaveLength(0);
      f.refuse(refused);
      await act(async () => f.writeRelease.resolve());
      await f.waitSaved();
      expect(f.urls).toHaveLength(0);
      expect(f.input().value).toBe("Latest queued");
      if (refused) {
        expect(f.view.querySelector(".save-problem")).not.toBeNull();
        await f.download();
        expect(f.urls).toHaveLength(0);
        f.refuse(false);
        await f.save();
      }
      await f.download();
      expect(await f.urls[0]?.text()).toBe(
        replacement("scene", "Latest queued"),
      );
    });
  }
  test(`${adapter}: discarding an in-flight scene rename still refuses until settlement`, async () => {
    const f = await fixture(adapter, "scene");
    f.holdWrite();
    await type(f.input(), "Still on its way");
    await f.save(false);
    await f.writeStarted.promise;
    await f.discard();
    await f.download();
    expect(f.urls).toHaveLength(0);
    await act(async () => f.writeRelease.resolve());
    await f.waitSaved();
    expect(f.urls).toHaveLength(0);
    await f.download();
    expect(await f.urls[0]?.text()).toBe(
      replacement("scene", "Still on its way"),
    );
  });
}
