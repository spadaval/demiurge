/**
 * Trash in a real world, not the demo (item `worldcrafter-u9cg`): moving a
 * scene, each kind of article and a loose draft to Trash through the UI,
 * restoring each from the Trash sheet, and what the editors, tabs, focus and
 * other views do meanwhile: held or failed refreshes, failed writes,
 * competing work, stale lists and reloads.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  type AnyRouter,
  createMemoryHistory,
  RouterProvider,
} from "@tanstack/react-router";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { gatherBibleContext } from "~/context/gather";
import { isEditorSuspended } from "~/editor/document-editor";
import { createMemoryStorage } from "~/storage/memory";
import type { BatchWrite, StorageAdapter } from "~/storage/types";
import type { StoryCommand } from "~/story/commands";
import {
  addSceneWithDocument,
  executeStoryCommand,
  loadStory,
} from "~/story/store";
import { activeStory, inTrash } from "~/story/trash";
import { pickMenu } from "~/test/menu";

import { railLines, railRow, rowMenu, showHalf } from "~/test/rail";
import { createStorageConnection } from "~/workspace/connection";
import { type KeyValueStore, worldTab } from "~/workspace/tabs";
import { createWorkspace } from "~/workspace/workspace";
import { articleDraftKey, documentDraftKey } from "./draft-key";
import { preventSwitch } from "./history-control";
import { homeRecents } from "./home-recents";
import { AppProviders, type AppServices } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
import { TRASH_TAB } from "./tab-routes";
import { entryNames } from "./world";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let container: HTMLElement | undefined;
const realRect = HTMLElement.prototype.getBoundingClientRect;

beforeEach(() => {
  // Room for two panes side by side.
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const rect = realRect.call(this);
    if (!this.classList.contains("panes")) return rect;
    return { ...rect.toJSON(), width: 1600, right: 1600 } as DOMRect;
  };
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  HTMLElement.prototype.getBoundingClientRect = realRect;
});

const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 10)));

async function until(done: () => boolean, what: string) {
  for (let i = 0; i < 80 && !done(); i++) await settle();
  if (!done()) throw new Error(`timed out waiting for ${what}`);
}

const keyValue = (): KeyValueStore => {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
};

const paragraph = (text: string, id = "p1") => [
  { type: "p", id, children: [{ text }] },
];

const MARA = { kind: "actor", id: "mara" } as const;
const GUILD = { kind: "actor", id: "guild" } as const;
const LAMP = { kind: "object", id: "lamp" } as const;
const PLACE = { kind: "entity", id: "saltcombe" } as const;

/** A world with each kind of article, a planned and a written scene and a draft. */
async function seed(storage: StorageAdapter) {
  const run = async (command: StoryCommand) =>
    (await executeStoryCommand(storage, command))._unsafeUnwrap();
  await run({
    type: "addActor",
    id: "mara",
    name: "Mara",
    kind: "person",
    notes: "",
  });
  await run({
    type: "addActor",
    id: "guild",
    name: "Salt Guild",
    kind: "organization",
    notes: "",
  });
  await run({ type: "addObject", id: "lamp", name: "Brass lamp", notes: "" });
  await run({
    type: "addEntity",
    id: "saltcombe",
    name: "Saltcombe",
    kind: "place",
    notes: "",
  });
  (
    await storage.documents.save({
      id: "doc-mara",
      title: "Mara",
      content: paragraph("A ferrywoman."),
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  await run({ type: "setArticleDocument", ref: MARA, documentId: "doc-mara" });
  (
    await addSceneWithDocument(storage, {
      id: "harbour",
      title: "Harbour",
      content: paragraph("Mara rows out."),
      updatedAt: 2,
    })
  )._unsafeUnwrap();
  await run({ type: "addScene", id: "storm", title: "Storm", summary: "" });
  await run({ type: "setSceneActors", id: "harbour", actors: ["mara"] });
  (
    await storage.documents.save({
      id: "loose",
      title: "Loose notes",
      content: paragraph("Unfiled thoughts."),
      updatedAt: 3,
    })
  )._unsafeUnwrap();
}

interface Render {
  readonly view: HTMLElement;
  readonly services: AppServices;
  readonly router: AnyRouter;
}

async function renderWorld(
  storage: StorageAdapter,
  options: {
    readOnly?: boolean;
    tabs?: KeyValueStore;
    path?: string;
  } = {},
): Promise<Render> {
  act(() => root?.unmount());
  container?.remove();
  const readOnly = options.readOnly ?? false;
  const workspace = createWorkspace({
    worldId: "real",
    connection: createStorageConnection(storage, () => okAsync(storage)),
    tabStore: options.tabs ?? keyValue(),
    readOnly,
    saveDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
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
  });
  const router = createAppRouter(
    workspace,
    createMemoryHistory({ initialEntries: [options.path ?? "/"] }),
  );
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
  return { view: container, services, router };
}

const buttons = (view: ParentNode) => [
  ...view.querySelectorAll<HTMLButtonElement>("button"),
];
const button = (view: ParentNode, text: string) => {
  const found = buttons(view).find((b) => b.textContent?.trim() === text);
  if (!found) throw new Error(`No ${text} button`);
  return found;
};
const labelled = (view: ParentNode, label: string) => {
  const found = view.querySelector<HTMLElement>(`[aria-label="${label}"]`);
  if (!found) throw new Error(`Nothing labelled ${label}`);
  return found;
};
const click = (element: HTMLElement) =>
  act(async () => {
    element.click();
  });

const trashLink = (view: HTMLElement) => {
  const link = view.querySelector<HTMLAnchorElement>(
    '.rail-foot a[href$="/trash"]',
  );
  if (!link) throw new Error("No Trash link in the sidebar");
  return link;
};
const manuscript = (view: HTMLElement) => railLines(view, "Manuscript");
const rows = (view: HTMLElement) =>
  [...view.querySelectorAll(".trash-row")].map(
    (row) =>
      `${row.querySelector(".trash-kind")?.textContent} ${row.querySelector(".trash-title")?.textContent}`,
  );
const stored = async (storage: StorageAdapter) =>
  (await loadStory(storage))._unsafeUnwrap();

async function openTrash(view: HTMLElement) {
  await click(trashLink(view));
  await until(
    () => view.querySelector(".trash-sheet .page-title") !== null,
    "the Trash sheet",
  );
  await until(
    () => view.querySelector(".trash-sheet output.empty") === null,
    "Trash read",
  );
}

/** Confirms the open Move to Trash confirmation. */
async function _confirmRemoval(view: HTMLElement, name: string) {
  await click(labelled(view, `Move ${name} to Trash`));
}

const titleOf = (view: HTMLElement) =>
  view.querySelector<HTMLInputElement>(
    '.pane[data-focused="true"] input[aria-label="Title"]',
  );

const failure = (message: string) =>
  errAsync({
    kind: "failure" as const,
    operation: "save" as const,
    message,
    cause: null,
  });

const writesMarker = (writes: readonly BatchWrite[]) =>
  writes.some(
    (w) =>
      (w.kind === "saveStoryRecord" && w.record.kind === "trash") ||
      (w.kind === "deleteStoryRecord" && w.id.startsWith("trash/")),
  );

/**
 * Memory storage whose writes a test may replace, and which a failed write
 * reconnects to, as a durable store would be.
 */
function reopenable(): StorageAdapter & {
  batch: StorageAdapter["batch"];
  storyRecords: StorageAdapter["storyRecords"];
} {
  const memory = createMemoryStorage();
  return {
    ...memory,
    storyRecords: { ...memory.storyRecords },
    close: () => {},
  };
}

/**
 * Holds (or fails) every read of the bible after the first marker write,
 * until released.
 */
function heldAfterMarker(
  memory: StorageAdapter,
  mode: "held" | "failed" = "held",
) {
  let paused = false;
  let wrote = false;
  let open: () => void = () => {};
  let gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  const storage: StorageAdapter = {
    ...memory,
    close: () => {},
    storyRecords: {
      ...memory.storyRecords,
      list: () =>
        !paused
          ? memory.storyRecords.list()
          : mode === "held"
            ? ResultAsync.fromSafePromise(gate).andThen(() =>
                memory.storyRecords.list(),
              )
            : errAsync({
                kind: "failure",
                operation: "list",
                collection: "storyRecords",
                message: "the refresh failed",
                cause: null,
              }),
    },
    batch: (writes) =>
      memory.batch(writes).map((result) => {
        if (!wrote && writesMarker(writes)) {
          wrote = true;
          paused = true;
        }
        return result;
      }),
  };
  return {
    storage,
    release() {
      paused = false;
      open();
      gate = new Promise<void>((resolve) => {
        open = resolve;
      });
    },
  };
}

test("Undo from the toast brings the thing and its tab back, and one restored elsewhere takes its toast away", async () => {
  const storage = createMemoryStorage();
  await seed(storage);
  const { view, services, router } = await renderWorld(storage);
  await act(() =>
    router.navigate({
      to: "/doc/$documentId",
      params: { documentId: "harbour" },
    }),
  );
  await until(() => titleOf(view)?.value === "Harbour", "the scene");
  const target = { kind: "scene", id: "harbour" } as const;
  const open = () =>
    services.workspace.tabs.get().panes[0]?.open.includes("harbour");
  const toast = () => document.querySelector<HTMLElement>(".toast");
  const remove = async () => {
    await act(async () => {
      await services.trash.remove(target, "Harbour");
    });
    await until(() => !open() && toast() !== null, "the removal");
  };

  await remove();
  const undo = [...(toast()?.querySelectorAll("button") ?? [])].find(
    (b) => b.textContent === "Undo",
  );
  undo?.focus();
  await act(async () => undo?.click());
  await until(() => open() === true && toast() === null, "the tab back");
  expect(inTrash(await stored(storage), target)).toBe(false);
  await until(() => titleOf(view)?.value === "Harbour", "the scene again");
  expect(document.activeElement).not.toBe(document.body);

  await remove();
  await openTrash(view);
  await click(labelled(view, "Restore Harbour"));
  await until(() => toast() === null, "the toast to go");
  expect(inTrash(await stored(storage), target)).toBe(false);
});

test("Trash is a permanent workspace control: remove a scene, close Trash, reload and restore it from the link", async () => {
  const storage = createMemoryStorage();
  await seed(storage);
  const tabs = keyValue();
  let { view, services, router } = await renderWorld(storage, { tabs });
  // There while Trash is empty, as a link a keyboard reaches.
  expect(trashLink(view).getAttribute("aria-label")).toBe("Trash");
  expect(trashLink(view).tabIndex).toBe(0);
  await openTrash(view);
  expect(view.textContent).toContain("Nothing here.");

  await act(() =>
    router.navigate({
      to: "/doc/$documentId",
      params: { documentId: "harbour" },
    }),
  );
  await until(() => titleOf(view)?.value === "Harbour", "the scene");
  await act(async () => {
    await services.trash.remove({ kind: "scene", id: "harbour" }, "Harbour");
  });
  await until(
    () => !services.workspace.tabs.get().panes[0]?.open.includes("harbour"),
    "the scene's tab to close",
  );
  expect(document.querySelector(".toasts")?.textContent).toContain(
    "Moved “Harbour” to Trash.",
  );
  expect(inTrash(await stored(storage), { kind: "scene", id: "harbour" })).toBe(
    true,
  );
  expect(
    activeStory(await stored(storage)).scenes.map((s) => s.id),
  ).not.toContain("harbour");

  await openTrash(view);
  expect(rows(view)).toEqual(["Scene Harbour"]);
  expect(view.querySelector(".trash-sheet .page-meta")?.textContent).toBe(
    "1 item",
  );
  await click(labelled(view, "Close Trash"));
  await until(
    () =>
      !services.workspace.tabs
        .get()
        .panes.some((p) => p.open.includes(TRASH_TAB)),
    "Trash to close",
  );

  // Reload: the Trash tab stays closed; the link is still there.
  ({ view, services, router } = await renderWorld(storage, { tabs }));
  expect(
    services.workspace.tabs.get().panes.some((p) => p.open.includes(TRASH_TAB)),
  ).toBe(false);
  await openTrash(view);
  expect(router.state.location.pathname).toBe("/trash");
  await click(labelled(view, "Restore Harbour"));
  await until(() => rows(view).length === 0, "the scene to leave Trash");
  expect(view.querySelector(".trash-outcome")?.textContent).toContain(
    "Restored “Harbour”.",
  );
  const after = activeStory(await stored(storage));
  expect(after.scenes.map((s) => s.id)).toEqual(["harbour", "storm"]);
  expect(after.scenes[0]?.documentId).toBe("harbour");
  expect(view.querySelector("#sidebar")?.textContent).toContain("Harbour");
});

test("the Trash sheet keeps its saved tab and covers loading, failure, missing owners and late prose without opening an editor", async () => {
  const memory = createMemoryStorage();
  await seed(memory);
  (
    await executeStoryCommand(memory, { type: "removeActor", id: "mara" })
  )._unsafeUnwrap();
  (
    await executeStoryCommand(memory, { type: "removeEntity", id: "saltcombe" })
  )._unsafeUnwrap();
  (
    await executeStoryCommand(memory, { type: "removeDocument", id: "loose" })
  )._unsafeUnwrap();
  // Markers delivered ahead of what they name, as a partial sync leaves them.
  (
    await memory.storyRecords.save({
      id: "trash/scene/ghost",
      kind: "trash",
      data: { kind: "scene", id: "ghost" },
      updatedAt: 9,
    })
  )._unsafeUnwrap();
  (
    await memory.storyRecords.save({
      id: "trash/document/late",
      kind: "trash",
      data: { kind: "document", id: "late" },
      updatedAt: 10,
    })
  )._unsafeUnwrap();
  let reads: "pass" | "hold" | "fail" = "pass";
  let open = () => {};
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  const storage: StorageAdapter = {
    ...memory,
    close: () => {},
    storyRecords: {
      ...memory.storyRecords,
      list: () =>
        reads === "pass"
          ? memory.storyRecords.list()
          : reads === "hold"
            ? ResultAsync.fromSafePromise(gate).andThen(() =>
                memory.storyRecords.list(),
              )
            : errAsync({
                kind: "failure",
                operation: "list",
                collection: "storyRecords",
                message: "the disk is unavailable",
                cause: null,
              }),
    },
  };
  const tabs = keyValue();
  let { view, services } = await renderWorld(storage, { tabs });
  reads = "hold";
  await click(trashLink(view));
  await until(
    () => view.querySelector(".trash-sheet") !== null,
    "the Trash sheet",
  );
  expect(view.querySelector(".trash-sheet")?.textContent).toContain(
    "Reading Trash…",
  );
  reads = "pass";
  open();
  await until(() => rows(view).length === 5, "the list");
  expect(rows(view)).toEqual([
    "Draft Loose notes",
    "Person Mara",
    "Place Saltcombe",
    "Draft Unknown draft",
    "Scene Unknown scene",
  ]);
  const restoreOf = (title: string) =>
    labelled(view, `Restore ${title}`) as HTMLButtonElement;
  expect(restoreOf("Unknown scene").disabled).toBe(true);
  // Even a stale caller cannot clear a marker whose owner is missing.
  await act(async () => {
    expect(
      (await services.trash.restore({ kind: "scene", id: "ghost" })).ok,
    ).toBe(false);
  });
  expect(inTrash(await stored(memory), { kind: "scene", id: "ghost" })).toBe(
    true,
  );
  expect(restoreOf("Unknown draft").disabled).toBe(true);
  expect(view.querySelector(".trash-sheet")?.textContent).toContain(
    "Not on this device yet",
  );
  expect(restoreOf("Mara").disabled).toBe(false);
  // Listing opens no editor of the removed prose.
  expect(services.workspace.loaded.get().size).toBe(0);

  reads = "fail";
  await act(() => services.trash.refresh());
  expect(view.querySelector(".trash-problem")?.textContent).toContain(
    "Trash could not be read. the disk is unavailable",
  );
  reads = "pass";
  await click(button(view, "Try again"));
  await until(() => rows(view).length === 5, "the list again");

  // Late prose: the draft arrives, and can be restored.
  (
    await memory.documents.save({
      id: "late",
      title: "Arrived later",
      content: paragraph("Here now."),
      updatedAt: 11,
    })
  )._unsafeUnwrap();
  await act(async () => {
    await services.workspace.refreshDocuments();
  });
  await until(
    () => rows(view).includes("Draft Arrived later"),
    "the late draft",
  );
  expect(restoreOf("Arrived later").disabled).toBe(false);

  // The tab is saved: a reload shows Trash again, still listing.
  ({ view, services } = await renderWorld(storage, { tabs }));
  await until(() => rows(view).length === 5, "Trash after reload");
  expect(services.workspace.tabs.get().panes[0]?.active).toBe(TRASH_TAB);
  expect(view.querySelector(".tab[data-active=true]")?.textContent).toContain(
    "Trash",
  );

  // A reader tab lists Trash but restores nothing and offers no removal.
  ({ view, services } = await renderWorld(storage, {
    readOnly: true,
    path: "/trash",
  }));
  await until(() => rows(view).length === 5, "Trash in a reader tab");
  expect(view.textContent).toContain(
    "This tab is read-only. Restore from the tab that holds this world.",
  );
  expect(restoreOf("Mara").disabled).toBe(true);
  await act(() => services.workspace.commands.showTab(worldTab("object:lamp")));
  await until(
    () => view.textContent?.includes("Brass lamp") ?? false,
    "the lamp",
  );
  expect(buttons(view).some((b) => b.textContent?.includes("to Trash"))).toBe(
    false,
  );
});

for (const [subject, name, label] of [
  [MARA, "Mara", "Person"],
  [GUILD, "Salt Guild", "Organization"],
  [LAMP, "Brass lamp", "Object"],
  [PLACE, "Saltcombe", "Place"],
] as const)
  test(`a ${label.toLowerCase()} article open on its sheet moves to Trash and back, keeping prose, links and folder`, async () => {
    const storage = createMemoryStorage();
    await seed(storage);
    const before = await stored(storage);
    const { view, services, router } = await renderWorld(storage);
    await act(() =>
      router.navigate({
        to: "/world",
        search: { at: `${subject.kind}:${subject.id}` },
      }),
    );
    await until(
      () =>
        view.querySelector<HTMLInputElement>(".article-title")?.value === name,
      "the article",
    );
    await act(async () => {
      expect((await services.trash.remove(subject, name)).ok).toBe(true);
    });
    await until(
      () =>
        view
          .querySelector(".inspector-head")
          ?.textContent?.includes("In Trash") ?? false,
      "the sheet to show Trash",
    );
    expect(view.querySelector(".inspector-head a")?.textContent).toBe(
      "Open Trash",
    );
    await openTrash(view);
    expect(rows(view)).toEqual([`${label} ${name}`]);
    await click(labelled(view, `Restore ${name}`));
    await until(() => rows(view).length === 0, "the restore");
    const after = await stored(storage);
    const records = (story: typeof after) =>
      subject.kind === "actor"
        ? story.actors
        : subject.kind === "object"
          ? story.objects
          : story.entities;
    expect(records(after).find((r) => r.id === subject.id)).toEqual(
      records(before).find((r) => r.id === subject.id),
    );
    expect(after.scenes).toEqual(before.scenes);
    expect(after.trash ?? []).toEqual([]);
    await act(() => services.bible.refresh());
    expect(view.querySelector(".trash-outcome a")?.textContent).toBe("Open it");
  });

test("a planned scene and a loose draft move to Trash from their pages; Scratchpad and owned prose offer no loose removal", async () => {
  const storage = createMemoryStorage();
  await seed(storage);
  const { view, services, router } = await renderWorld(storage);
  await act(() =>
    router.navigate({ to: "/world", search: { at: "scene:storm" } }),
  );
  await until(
    () => buttons(view).some((b) => b.textContent === "Start writing"),
    "the planned scene",
  );
  await act(async () => {
    const removed = await services.trash.remove(
      { kind: "scene", id: "storm" },
      "Storm",
    );
    expect(removed.ok).toBe(true);
  });
  await until(
    () =>
      view
        .querySelector(".inspector-head")
        ?.textContent?.includes("In Trash") ?? false,
    "the planned scene in Trash",
  );

  await act(() =>
    router.navigate({
      to: "/doc/$documentId",
      params: { documentId: "loose" },
    }),
  );
  await until(() => titleOf(view)?.value === "Loose notes", "the draft");
  expect(manuscript(view)).toContain("  Loose notes");
  await pickMenu(view, "Draft actions", "Move to Trash");
  await until(() => !manuscript(view).includes("Drafts"), "Drafts to drop it");

  // An article's own document offers its article, never a loose removal.
  await act(() =>
    router.navigate({
      to: "/doc/$documentId",
      params: { documentId: "doc-mara" },
    }),
  );
  await until(() => titleOf(view)?.value === "Mara", "the article's document");
  expect(view.querySelector('[aria-label="Article actions"]')).not.toBeNull();
  expect(view.querySelector('[aria-label="Draft actions"]')).toBeNull();
  await act(() => router.navigate({ to: "/scratchpad" }));
  await settle();
  expect(buttons(view).some((b) => b.textContent?.includes("to Trash"))).toBe(
    false,
  );

  await openTrash(view);
  expect(rows(view)).toEqual(["Draft Loose notes", "Planned scene Storm"]);
  await click(labelled(view, "Restore Loose notes"));
  await until(
    () => manuscript(view).includes("  Loose notes"),
    "the draft back in Drafts",
  );
  await click(labelled(view, "Restore Storm"));
  await until(() => rows(view).length === 0, "Trash empty");
  // Only the loose document returned to Drafts.
  const lines = manuscript(view);
  expect(lines.slice(lines.indexOf("Drafts"))).toEqual([
    "Drafts",
    "  Loose notes",
  ]);
  expect(activeStory(await stored(storage)).scenes.map((s) => s.id)).toEqual([
    "harbour",
    "storm",
  ]);
  expect(services.workspace.loaded.get().has("loose")).toBe(false);
});

for (const resolution of ["save", "discard"] as const)
  test(`a refused summary on a closed article shows retry progress and failure until ${resolution}`, async () => {
    const memory = reopenable();
    await seed(memory);
    const { view, services, router } = await renderWorld(memory);
    await act(() =>
      router.navigate({ to: "/world", search: { at: "entity:saltcombe" } }),
    );
    await until(
      () => view.querySelector(".article-summary textarea") !== null,
      "the summary",
    );
    const summary = view.querySelector<HTMLTextAreaElement>(
      ".article-summary textarea",
    );
    if (!summary) throw new Error("No summary");
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )?.set;
    await act(async () => {
      setter?.call(summary, "A harbour town");
      summary.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const batch = memory.batch;
    memory.batch = () => failure("summary rejected");
    await click(button(view, "Save summary"));
    await until(
      () => services.articles.summary(PLACE).state.get().problem !== null,
      "the refusal",
    );
    memory.batch = batch;
    await click(labelled(view, "Close Saltcombe"));
    await until(
      () => view.querySelector(".article-summary") === null,
      "the tab to close",
    );

    // From the Wiki tree, with nothing of the article open.
    await until(() => railLines(view, "World").length > 0, "the tree");
    await rowMenu(view, "Saltcombe", "Move to Trash");
    // What blocks it is asked about in a dialog, and settled there.
    const form = document.querySelector<HTMLElement>(
      "dialog.confirm .trash-confirm",
    );
    if (!form) throw new Error("No question");
    expect(form.querySelector(".save-problem")?.textContent).toContain(
      "summary rejected",
    );
    expect(inTrash(await stored(memory), PLACE)).toBe(false);
    // Focus stays on the confirmation, now Try again.
    expect(document.activeElement?.textContent).toBe("Try again");
    const gate = Promise.withResolvers<void>();
    memory.batch = () =>
      ResultAsync.fromSafePromise(gate.promise).andThen(() =>
        failure("retry refused"),
      );
    await click(button(form, "Save summary"));
    expect(form.textContent).toContain("Saving");
    expect(button(form, "Discard summary").disabled).toBe(true);
    gate.resolve();
    await until(
      () => form.textContent?.includes("retry refused") ?? false,
      "inline retry failure",
    );
    expect(services.articles.hasPending()).toBe(true);
    memory.batch = batch;
    const settleDraft = button(
      form,
      resolution === "save" ? "Save summary" : "Discard summary",
    );
    settleDraft.focus();
    await click(settleDraft);
    await until(() => !services.articles.hasPending(), "summary settled");
    expect(form.querySelector('[role="alert"]')).toBeNull();
    expect(form.textContent).not.toContain("Discard summary");
    expect(document.activeElement).toBe(button(form, "Try again"));
    expect(
      (await stored(memory)).entities.find((e) => e.id === "saltcombe")
        ?.summary,
    ).toBe(resolution === "save" ? "A harbour town" : undefined);
    expect(services.articles.hasPending()).toBe(false);
    await click(button(form, "Try again"));
    await until(
      () =>
        document
          .querySelector(".toasts")
          ?.textContent?.includes("Moved “Saltcombe” to Trash") ?? false,
      "the removal",
    );
    expect(document.querySelector("dialog.confirm")).toBeNull();
    expect(inTrash(await stored(memory), PLACE)).toBe(true);
    expect(preventSwitch(services)).toBeNull();
    expect(services.workspace.hasUnsavedChanges()).toBe(false);
  });

for (const mode of ["held", "failed"] as const)
  test(`with the refresh after a removal ${mode}, no editor of the article accepts writing in any pane, and nothing blocks departure`, async () => {
    const memory = createMemoryStorage();
    await seed(memory);
    const held = heldAfterMarker(memory, mode);
    const { view, services, router } = await renderWorld(held.storage);
    const { workspace } = services;
    await act(() =>
      router.navigate({ to: "/world", search: { at: "actor:mara" } }),
    );
    await until(
      () => view.querySelector('[aria-label="Article text"]') !== null,
      "the article's prose",
    );
    await act(async () => workspace.commands.keepTab(worldTab("actor:mara")));
    // The same prose in a second pane, as its own document tab.
    await act(async () => workspace.commands.splitRight());
    await act(async () => {
      await workspace.commands.openDocument("doc-mara");
    });
    await until(
      () => workspace.session("doc-mara") !== undefined,
      "the session",
    );
    const session = workspace.session("doc-mara");
    if (!session) throw new Error("No session");

    await act(async () => {
      const result = await services.trash.remove(MARA, "Mara");
      expect(result.ok).toBe(true);
    });
    // Written; the bible's read of it is held or failed.
    expect(inTrash(await stored(memory), MARA)).toBe(true);
    if (mode === "failed") await act(() => services.bible.refresh());
    expect(services.bible.state.get().kind).toBe("ready");
    expect(
      workspace.tabs.get().panes.some((p) => p.open.includes("doc-mara")),
    ).toBe(false);
    // The sheet still shows the article, and nothing there takes writing.
    const prose = view.querySelector<HTMLElement>(
      '[aria-label="Article text"]',
    );
    expect(prose?.getAttribute("contenteditable")).not.toBe("true");
    expect(
      view.querySelector<HTMLInputElement>(".article-title")?.readOnly,
    ).toBe(true);
    expect(
      view.querySelector<HTMLTextAreaElement>(".article-summary textarea")
        ?.readOnly,
    ).toBe(true);
    expect(isEditorSuspended(session.editor)).toBe(true);
    session.editor.tf.select({ path: [0, 0], offset: 0 });
    session.editor.tf.insertText("Lost words ");
    expect(session.editor.api.string([])).toBe("A ferrywoman.");
    expect(workspace.hasUnsavedChanges()).toBe(false);
    expect(preventSwitch(services)).toBeNull();
    expect(services.appUpdate.state.get().reloading).toBe(false);
    held.release();
    if (mode === "failed") await act(() => services.bible.refresh());
    await until(
      () =>
        view
          .querySelector(".inspector-head")
          ?.textContent?.includes("In Trash") ?? false,
      "the sheet to show Trash",
    );
    expect(workspace.hasUnsavedChanges()).toBe(false);
    // Restored: its prose is as it was, and takes writing again.
    await act(async () => {
      expect((await services.trash.restore(MARA)).ok).toBe(true);
    });
    await until(
      () =>
        view.querySelector<HTMLInputElement>(".article-title")?.value ===
        "Mara",
      "the article again",
    );
    expect(
      (await memory.documents.load("doc-mara"))._unsafeUnwrap().content,
    ).toEqual(paragraph("A ferrywoman."));
    await until(
      () =>
        view
          .querySelector('[aria-label="Article text"]')
          ?.getAttribute("contenteditable") === "true",
      "the prose to take writing",
    );
  });

test("after a failed marker read, a restore elsewhere releases both the held editor and future sessions", async () => {
  const memory = createMemoryStorage();
  await seed(memory);
  const held = heldAfterMarker(memory, "failed");
  const { services } = await renderWorld(held.storage);
  const { workspace, trash, bible } = services;
  const lease = workspace.hold("doc-mara");
  const original = (await lease.session)._unsafeUnwrap();
  await act(async () => {
    expect((await trash.remove(MARA, "Mara")).ok).toBe(true);
    await bible.refresh();
  });
  expect(bible.error.get()).not.toBeNull();
  expect(isEditorSuspended(original.editor)).toBe(true);
  (
    await executeStoryCommand(memory, { type: "restoreActor", id: "mara" })
  )._unsafeUnwrap();
  held.release();
  await act(() => bible.refresh());
  expect(trash.suspended.get().size).toBe(0);
  expect(isEditorSuspended(original.editor)).toBe(false);
  expect(services.objects.undos.get()).toEqual([]);
  await act(() => lease.release());
  await act(async () => {
    const current = (
      await workspace.commands.openDocument("doc-mara")
    )._unsafeUnwrap();
    expect(current).not.toBe(original);
    expect(isEditorSuspended(current.editor)).toBe(false);
    current.editor.tf.select({ path: [0, 0], offset: 0 });
    current.editor.tf.insertText("Back. ");
    await current.flush();
  });
  expect(
    (await memory.documents.load("doc-mara"))._unsafeUnwrap().content,
  ).toEqual(paragraph("Back. A ferrywoman."));
});

test("a failed removal rolls back with the kept article tab, its selected document preview, content, editing and focus", async () => {
  const memory = reopenable();
  await seed(memory);
  const { view, services, router } = await renderWorld(memory);
  const { workspace } = services;
  await act(() =>
    router.navigate({ to: "/world", search: { at: "actor:mara" } }),
  );
  await until(
    () => view.querySelector(".article-title") !== null,
    "the article",
  );
  await act(async () => workspace.commands.keepTab(worldTab("actor:mara")));
  // Its document opens as a preview, selected in the same pane.
  await act(() =>
    router.navigate({
      to: "/doc/$documentId",
      params: { documentId: "doc-mara" },
    }),
  );
  await until(() => titleOf(view)?.value === "Mara", "the document preview");
  const before = workspace.tabs.get();
  expect(before.panes[0]?.active).toBe("doc-mara");
  expect(before.panes[0]?.preview).toBe("doc-mara");

  // Both ways a marker can be written fail.
  const batch = memory.batch;
  const save = memory.storyRecords.save;
  memory.batch = (writes) =>
    writesMarker(writes) ? failure("marker refused") : batch(writes);
  memory.storyRecords.save = (record) =>
    record.kind === "trash" ? failure("marker refused") : save(record);

  // From the Wiki tree, with the preview still selected in the page.
  await until(() => railLines(view, "World").length > 0, "the tree");
  await rowMenu(view, "Mara", "Move to Trash");
  const toast = () => document.querySelector(".toast")?.textContent ?? "";
  await until(() => toast() !== "", "the refusal");
  expect(toast()).toContain("“Mara” was not moved.");
  expect(toast()).toContain("marker refused");
  expect(workspace.tabs.get()).toEqual(before);
  // Back on the row's menu, where it was asked for.
  expect(railRow(view, "Mara").contains(document.activeElement)).toBe(true);
  const session = workspace.session("doc-mara");
  if (!session) throw new Error("No session");
  expect(isEditorSuspended(session.editor)).toBe(false);
  expect(
    view
      .querySelector('[aria-label="Document text"]')
      ?.getAttribute("contenteditable"),
  ).toBe("true");
  expect(titleOf(view)?.readOnly).toBe(false);
  session.editor.tf.select({ path: [0, 0], offset: 0 });
  session.editor.tf.insertText("Still writing. ");
  await act(() => session.flush());
  expect(
    (await memory.documents.load("doc-mara"))._unsafeUnwrap().content,
  ).toEqual(paragraph("Still writing. A ferrywoman."));

  memory.batch = batch;
  memory.storyRecords.save = save;
  await rowMenu(view, "Mara", "Move to Trash");
  await until(
    () => !workspace.tabs.get().panes[0]?.open.includes("doc-mara"),
    "the removal",
  );
  expect(inTrash(await stored(memory), MARA)).toBe(true);
  expect(workspace.tabs.get().panes[0]?.open).toContain(worldTab("actor:mara"));
});

test("competing work refuses a removal without counting the removal itself, then an ordinary removal succeeds", async () => {
  const memory = createMemoryStorage();
  await seed(memory);
  const { services } = await renderWorld(memory);
  const { trash } = services;
  const refused = async () => {
    const result = await trash.remove(LAMP, "Brass lamp");
    return result.ok ? null : result.problem.message;
  };
  const generation = services.generation as { isBusy(): boolean };
  const isBusy = generation.isBusy;
  generation.isBusy = () => true;
  expect(await refused()).toBe(
    "Finish or stop generation before moving writing to Trash.",
  );
  generation.isBusy = isBusy;
  const running = services.talk.running as unknown as {
    set(next: ReadonlyMap<string, unknown>): void;
  };
  running.set(new Map([["topic", {}]]));
  expect(await refused()).toBe(
    "Wait for the answer in the discussion, or stop it, first.",
  );
  running.set(new Map());
  const talk = services.talk as { hasPendingEdits(): boolean };
  const pendingTalk = talk.hasPendingEdits;
  talk.hasPendingEdits = () => true;
  expect(await refused()).toBe(
    "An edit is still saving. Try again once it finishes.",
  );
  talk.hasPendingEdits = pendingTalk;

  // A simultaneous bible edit: refused while it saves, then retried.
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const batch = memory.batch;
  memory.batch = (writes) =>
    ResultAsync.fromSafePromise(gate).andThen(() => batch(writes));
  const rename = services.bible.execute({
    type: "updateObject",
    id: "lamp",
    name: "Old brass lamp",
  });
  expect(await refused()).toBe(
    "An edit is still saving. Try again once it finishes.",
  );
  memory.batch = batch;
  release();
  expect((await rename).isOk()).toBe(true);
  await act(async () => {
    expect((await trash.remove(LAMP, "Old brass lamp")).ok).toBe(true);
  });
  const after = await stored(memory);
  expect(inTrash(after, LAMP)).toBe(true);
  expect(after.objects.find((o) => o.id === "lamp")?.name).toBe(
    "Old brass lamp",
  );

  generation.isBusy = () => true;
  expect((await trash.restore(LAMP)).ok).toBe(false);
  expect(inTrash(await stored(memory), LAMP)).toBe(true);
  generation.isBusy = isBusy;

  // An agent's removal runs inside its own Talk turn: the guard allows it.
  running.set(new Map([["topic", {}]]));
  const agent = await services.bible.edit({
    type: "removeEntity",
    id: "saltcombe",
  });
  running.set(new Map());
  expect(agent._unsafeUnwrap().ok).toBe(true);
  expect(inTrash(await stored(memory), PLACE)).toBe(true);
});

test("an article's first prose is saved before its removal, and an unsaved title refuses it until discarded", async () => {
  const memory = reopenable();
  await seed(memory);
  const { view, services, router } = await renderWorld(memory);
  await act(() =>
    router.navigate({ to: "/world", search: { at: "object:lamp" } }),
  );
  await until(
    () => view.querySelector('[aria-label="Article text"]') !== null,
    "the lamp's prose",
  );
  // First prose, typed and not stored yet.
  const draft = services.articleDrafts.editor(LAMP);
  await act(async () => {
    draft.tf.select({ path: [0, 0], offset: 0 });
    draft.tf.insertText("It never goes out.");
  });
  // A title typed and refused.
  const title = services.titleDrafts.of(
    articleDraftKey({ kind: "object", id: "lamp" }),
  );
  await act(async () => {
    title.type("");
    title.commit(() => errAsync({ kind: "read_only" as const }));
  });
  await settle();
  expect(title.hasPending()).toBe(true);
  const first = await services.trash.remove(LAMP, "Brass lamp");
  expect(first.ok).toBe(false);
  if (!first.ok) {
    expect(first.problem.message).toBe(
      "Save or discard its edited title first.",
    );
    expect(first.problem.blockers).toEqual([
      { kind: "title", key: articleDraftKey(LAMP) },
    ]);
  }
  await rowMenu(view, "Brass lamp", "Move to Trash");
  // The refusal opens as a question, over the whole page.
  const { body } = document;
  await until(
    () => body.textContent?.includes("Discard edited title") ?? false,
    "title refusal",
  );
  await click(button(body, "Discard edited title"));
  expect(body.querySelector(".trash-confirm [role=alert]")).toBeNull();
  expect(body.textContent).not.toContain("Discard edited title");
  // Escape while it moves keeps the question; a failure offers the retry.
  const gate = Promise.withResolvers<void>();
  const batch = memory.batch;
  memory.batch = (writes) =>
    writesMarker(writes)
      ? ResultAsync.fromSafePromise(gate.promise).andThen(() =>
          failure("marker denied"),
        )
      : batch(writes);
  await click(button(body, "Try again"));
  const escapeKey = new KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
  });
  await act(async () => {
    button(body, "Moving…").dispatchEvent(escapeKey);
  });
  expect(escapeKey.defaultPrevented).toBe(true);
  gate.resolve();
  await until(
    () =>
      body
        .querySelector(".trash-confirm")
        ?.textContent?.includes("marker denied") ?? false,
    "rollback error",
  );
  expect(document.activeElement).toBe(button(body, "Try again"));
  memory.batch = batch;
  await act(async () => {
    expect((await services.trash.remove(LAMP, "Brass lamp")).ok).toBe(true);
  });
  const after = await stored(memory);
  const documentId = after.objects.find((o) => o.id === "lamp")?.documentId;
  expect(documentId).toBeDefined();
  expect(inTrash(after, LAMP)).toBe(true);
  const prose = (await memory.documents.load(documentId ?? ""))._unsafeUnwrap();
  expect(JSON.stringify(prose.content)).toContain("It never goes out.");
  expect(services.workspace.hasUnsavedChanges()).toBe(false);
});

test("restore is one typed command against current storage: stale lists, repeated clicks, remote changes, retries and untouched neighbours", async () => {
  const memory = reopenable();
  await seed(memory);
  for (const command of [
    { type: "removeScene", id: "harbour" },
    { type: "removeObject", id: "lamp" },
    { type: "removeActor", id: "guild" },
  ] satisfies StoryCommand[])
    (await executeStoryCommand(memory, command))._unsafeUnwrap();
  const writes: BatchWrite[][] = [];
  const batch = memory.batch;
  memory.batch = (list) => {
    writes.push([...list]);
    return batch(list);
  };
  const { view, services } = await renderWorld(memory, { path: "/trash" });
  await until(() => rows(view).length === 3, "the list");

  // Restored elsewhere since the list was read: nothing is written.
  memory.batch = batch;
  (
    await executeStoryCommand(memory, { type: "restoreObject", id: "lamp" })
  )._unsafeUnwrap();
  memory.batch = (list) => {
    writes.push([...list]);
    return batch(list);
  };
  writes.length = 0;
  await click(labelled(view, "Restore Brass lamp"));
  await until(
    () =>
      view
        .querySelector(".trash-outcome")
        ?.textContent?.includes("already restored") ?? false,
    "the stale restore",
  );
  expect(writes).toEqual([]);
  const reading = services.bible.state.get();
  expect(
    reading.kind === "ready" &&
      reading.story.objects.some((o) => o.id === "lamp"),
  ).toBe(true);

  // Two clicks, one restore, and only its marker is written.
  const before = (await memory.storyRecords.list())._unsafeUnwrap();
  const restore = labelled(view, "Restore Harbour");
  await act(async () => {
    restore.click();
    restore.click();
  });
  await until(() => !rows(view).includes("Scene Harbour"), "the scene");
  const markerWrites = writes.filter(writesMarker);
  expect(markerWrites.length).toBe(1);
  const after = (await memory.storyRecords.list())._unsafeUnwrap();
  expect(after.filter((r) => r.id !== "trash/scene/harbour")).toEqual(
    before.filter((r) => r.id !== "trash/scene/harbour"),
  );
  expect(activeStory(await stored(memory)).scenes.map((s) => s.id)).toEqual([
    "harbour",
    "storm",
  ]);
  expect(
    activeStory(await stored(memory)).scenes.find((s) => s.id === "harbour")
      ?.actors,
  ).toEqual(["mara"]);

  // A failed restore says so and keeps focus; a retry restores.
  memory.batch = () => failure("restore refused");
  await click(labelled(view, "Restore Salt Guild"));
  await until(
    () =>
      view
        .querySelector(".trash-outcome")
        ?.textContent?.includes("was not restored") ?? false,
    "the failure",
  );
  expect(document.activeElement).toBe(labelled(view, "Restore Salt Guild"));
  memory.batch = batch;
  await click(labelled(view, "Restore Salt Guild"));
  await until(() => rows(view).length === 0, "the retry");

  // A removal elsewhere shows up on the next read.
  (
    await executeStoryCommand(memory, { type: "removeEntity", id: "saltcombe" })
  )._unsafeUnwrap();
  await act(() => services.bible.refresh());
  await until(
    () => rows(view).includes("Place Saltcombe"),
    "the remote removal",
  );
});

test("removed writing leaves stale links, Drafts, recents, folder and chapter pages, lookup and model context, and returns on restore", async () => {
  const memory = createMemoryStorage();
  await seed(memory);
  const { view, services, router } = await renderWorld(memory);
  const surfaces = async () => {
    const reading = services.bible.state.get();
    if (reading.kind !== "ready") throw new Error("bible not ready");
    const story = reading.story;
    const { writing, articles } = homeRecents(
      story,
      services.workspace.documents.get(),
      new Map(),
    );
    const recents = [
      ...writing.map((r) => r.title),
      ...articles.map((a) => a.record.name),
    ];
    const context = await gatherBibleContext(memory, "harbour");
    await showHalf(view, "Manuscript");
    return {
      lookup: entryNames(story).map((n) => n.name),
      recents,
      context: JSON.stringify(context._unsafeUnwrap()),
      drafts: manuscript(view).join("\n"),
    };
  };
  const people = (await stored(memory)).folders.find(
    (f) => f.name === "People",
  );
  if (!people) throw new Error("No People folder");
  const marasFolder = (await stored(memory)).actors.find(
    (a) => a.id === "mara",
  )?.folderId;
  if (marasFolder !== people.id)
    (
      await executeStoryCommand(memory, {
        type: "fileArticle",
        ref: MARA,
        folderId: people.id,
      })
    )._unsafeUnwrap();
  await act(() => services.bible.refresh());
  await act(() =>
    router.navigate({ to: "/folder", search: { id: people.id } }),
  );
  const folderPage = () =>
    view.querySelector(".collection-page")?.textContent ?? "";
  await until(() => folderPage().includes("Mara"), "the folder page");
  // A chapter holding the planned scene.
  for (const command of [
    { type: "addChapter", id: "one", title: "One", bookId: null },
    {
      type: "moveScene",
      id: "storm",
      index: 1,
      bookId: null,
      chapterId: "one",
    },
  ] satisfies StoryCommand[])
    (await executeStoryCommand(memory, command))._unsafeUnwrap();
  await act(() => services.bible.refresh());
  const chapterPage = async () => {
    await act(() => router.navigate({ to: "/chapter", search: { id: "one" } }));
    await until(
      () => view.querySelector(".manuscript-page") !== null,
      "the chapter page",
    );
    return view.querySelector(".manuscript-page")?.textContent ?? "";
  };
  expect(await chapterPage()).toContain("Storm");
  await act(() =>
    router.navigate({ to: "/folder", search: { id: people.id } }),
  );
  await until(() => folderPage().includes("Mara"), "the folder page");
  const shown = await surfaces();
  expect(shown.lookup).toContain("Mara");
  expect(shown.context).toContain("Mara");
  expect(shown.drafts).toContain("Loose notes");

  await act(async () => {
    expect((await services.trash.remove(MARA, "Mara")).ok).toBe(true);
    expect(
      (
        await services.trash.remove(
          { kind: "document", id: "loose" },
          "Loose notes",
        )
      ).ok,
    ).toBe(true);
    expect(
      (await services.trash.remove({ kind: "scene", id: "storm" }, "Storm")).ok,
    ).toBe(true);
  });
  await act(() => services.bible.refresh());
  await settle();
  await until(
    () => !folderPage().includes("Mara"),
    "the folder page to drop her",
  );
  const hidden = await surfaces();
  expect(hidden.lookup).not.toContain("Mara");
  expect(hidden.context).not.toContain("Mara");
  expect(hidden.recents).not.toContain("Mara");
  expect(hidden.recents).not.toContain("Loose notes");
  expect(hidden.drafts).not.toContain("Loose notes");
  expect(await chapterPage()).not.toContain("Storm");

  // Stale links say where the writing went, without its prose.
  await act(() =>
    router.navigate({ to: "/world", search: { at: "actor:mara" } }),
  );
  await until(
    () =>
      view
        .querySelector(".inspector-head")
        ?.textContent?.includes("In Trash") ?? false,
    "the stale article link",
  );
  expect(view.querySelector(".pane .page")?.textContent).not.toContain(
    "A ferrywoman",
  );
  await act(() =>
    router.navigate({
      to: "/doc/$documentId",
      params: { documentId: "doc-mara" },
    }),
  );
  await until(
    () => view.querySelector(".in-trash") !== null,
    "the stale document link",
  );
  expect(view.querySelector(".in-trash")?.textContent).toContain(
    "This writing is in Trash.",
  );

  await act(async () => {
    expect((await services.trash.restore(MARA)).ok).toBe(true);
    expect(
      (await services.trash.restore({ kind: "document", id: "loose" })).ok,
    ).toBe(true);
    expect(
      (await services.trash.restore({ kind: "scene", id: "storm" })).ok,
    ).toBe(true);
  });
  await act(() => services.bible.refresh());
  await settle();
  const back = await surfaces();
  expect(back.lookup).toContain("Mara");
  expect(back.context).toContain("Mara");
  expect(back.recents).toContain("Loose notes");
  expect(back.drafts).toContain("Loose notes");
  expect(await chapterPage()).toContain("Storm");
  await act(() =>
    router.navigate({ to: "/folder", search: { id: people.id } }),
  );
  await until(() => folderPage().includes("Mara"), "the folder page again");
  await act(() =>
    router.navigate({
      to: "/doc/$documentId",
      params: { documentId: "doc-mara" },
    }),
  );
  await until(() => titleOf(view)?.value === "Mara", "the article's document");
});

for (const looseId of [
  "article:actor:mara",
  articleDraftKey(MARA),
  documentDraftKey(articleDraftKey(MARA)),
]) {
  test(`Trash title blockers keep the imported loose ID ${looseId} separate from the article`, async () => {
    const memory = createMemoryStorage();
    await seed(memory);
    (
      await memory.documents.save({
        id: looseId,
        title: "Unrelated loose",
        content: paragraph("Loose prose"),
        updatedAt: 1,
      })
    )._unsafeUnwrap();
    const { services } = await renderWorld(memory);
    const article = services.titleDrafts.of(articleDraftKey(MARA));
    const loose = services.titleDrafts.of(documentDraftKey(looseId));
    await act(async () => article.type("Unsaved article"));
    await act(async () => {
      expect(
        (
          await services.trash.remove(
            { kind: "document", id: looseId },
            "Unrelated loose",
          )
        ).ok,
      ).toBe(true);
      expect((await services.trash.remove(MARA, "Mara")).ok).toBe(false);
      expect(
        (await services.trash.restore({ kind: "document", id: looseId })).ok,
      ).toBe(true);
      article.discard();
      loose.type("Unsaved loose");
      expect(
        (
          await services.trash.remove(
            { kind: "document", id: looseId },
            "Unrelated loose",
          )
        ).ok,
      ).toBe(false);
      expect((await services.trash.remove(MARA, "Mara")).ok).toBe(true);
    });
    expect(loose.state.get().text).toBe("Unsaved loose");
  });
  test(`an article Trash hold never suspends an unrelated editor with ID ${looseId}`, async () => {
    const memory = createMemoryStorage();
    await seed(memory);
    (
      await memory.documents.save({
        id: looseId,
        title: "Unrelated loose",
        content: paragraph("Loose prose"),
        updatedAt: 1,
      })
    )._unsafeUnwrap();
    const held = heldAfterMarker(memory, "failed");
    const { services } = await renderWorld(held.storage);
    const ownerLease = services.workspace.hold("doc-mara");
    const looseLease = services.workspace.hold(looseId);
    const owner = (await ownerLease.session)._unsafeUnwrap();
    const loose = (await looseLease.session)._unsafeUnwrap();
    try {
      await act(async () => {
        expect((await services.trash.remove(MARA, "Mara")).ok).toBe(true);
        await services.bible.refresh();
      });
      expect(isEditorSuspended(owner.editor)).toBe(true);
      expect(isEditorSuspended(loose.editor)).toBe(false);
      expect(services.trash.suspended.get().has(articleDraftKey(MARA))).toBe(
        true,
      );
      expect(
        services.trash.suspended.get().has(documentDraftKey("doc-mara")),
      ).toBe(true);
      expect(
        services.trash.suspended.get().has(documentDraftKey(looseId)),
      ).toBe(false);
      loose.editor.tf.select({ path: [0, 0], offset: 0 });
      await act(async () => loose.editor.tf.insertText("Still editable. "));
      expect(loose.editor.api.string([])).toBe("Still editable. Loose prose");
    } finally {
      held.release();
      await act(async () => {
        await services.bible.refresh();
        await looseLease.release();
        await ownerLease.release();
      });
    }
  });
}

test("a Trash hold blocks document tools only on its own prose until rollback", async () => {
  const memory = createMemoryStorage();
  await seed(memory);
  // Imported document IDs can themselves look like keys in the hold set.
  const lookalikes = [articleDraftKey(MARA), documentDraftKey("doc-mara")];
  for (const id of lookalikes) {
    (
      await memory.documents.save({
        id,
        title: "Unrelated loose",
        content: paragraph("Loose prose"),
        updatedAt: 1,
      })
    )._unsafeUnwrap();
  }
  const { services } = await renderWorld(memory);
  const allowed = (id: string) =>
    services.documentWork
      .slot(id, "probe", {
        title: "Test operation",
        initial: () => null,
        pending: () => false,
      })
      .operate(async (session) => session.documentId);
  await act(async () => {
    expect(await allowed("doc-mara")).toBe("doc-mara");
    const hold = (
      await services.trash.prepare({ type: "removeActor", id: MARA.id })
    )._unsafeUnwrap();
    try {
      expect(await allowed("doc-mara")).toBeUndefined();
      for (const id of lookalikes) expect(await allowed(id)).toBe(id);
    } finally {
      await hold.rollback();
    }
    expect(await allowed("doc-mara")).toBe("doc-mara");
  });
});

test("a removed story tree waits in Trash with the writing, and right-click restores it too", async () => {
  const storage = createMemoryStorage();
  await seed(storage);
  const { view, services } = await renderWorld(storage);
  let id: string | null = null;
  await act(async () => {
    id = await services.trees.create();
  });
  if (!id) throw new Error("No tree");
  const tree: string = id;
  await act(async () => {
    expect(await services.trees.remove(tree)).toBeNull();
  });
  await openTrash(view);
  const kinds = () =>
    [...view.querySelectorAll(".trash-kind")].map((k) => k.textContent);
  expect(kinds()).toEqual(["Story tree"]);
  const row = view.querySelector<HTMLElement>(".trash-row");
  await act(async () => {
    row?.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
    );
  });
  const restore = document.querySelector<HTMLElement>(".menu .menu-item");
  if (!restore) throw new Error("No menu");
  expect(restore.textContent).toBe("Restore");
  await click(restore);
  await until(() => kinds().length === 0, "the tree to leave Trash");
  const state = services.trees.state.get();
  expect(
    state.kind === "ready" &&
      state.trees.trees.find((t) => t.id === tree)?.removed,
  ).toBe(false);
  expect(view.querySelector(".trash-outcome a")?.textContent).toBe("Open it");
});
