/**
 * Nothing the writer typed or deleted goes without a word: names edited in
 * the sidebar, in a list and on two pages at once, words on a record's page,
 * and what a deletion takes with it.
 */
import { afterEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync, okAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import type { StoryCommand } from "~/story/commands";
import { loadStory } from "~/story/store";
import { createTalk } from "~/talk/talk";
import {
  chooseMenuItem,
  openMenu,
  press,
  railLines,
  railRow,
} from "~/test/rail";
import { createStorageConnection } from "~/workspace/connection";
import { createWorkspace } from "~/workspace/workspace";
import { preventSwitch } from "./history-control";
import { AppProviders } from "./hooks";
import { createLayerSource } from "./layers";
import { pendingPageFields } from "./page-field";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
import { protectBrowserUnload } from "./work-guards";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
let view: HTMLElement;
afterEach(() => {
  act(() => root?.unmount());
  view.remove();
});

const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 10)));
async function until(done: () => boolean, what = "condition") {
  for (let i = 0; i < 80 && !done(); i++) await settle();
  if (!done()) throw new Error(`Timed out waiting for ${what}`);
}

const SEED: readonly StoryCommand[] = [
  { type: "addBook", id: "b", title: "Book" },
  { type: "addChapter", id: "one", title: "I", bookId: "b" },
  { type: "addChapter", id: "two", title: "II", bookId: "b" },
  { type: "addScene", id: "storm", title: "Storm", summary: "" },
  { type: "moveScene", id: "storm", index: 0, bookId: "b", chapterId: "one" },
  { type: "addFolder", id: "coast", name: "Coast", parentId: null },
  { type: "addEvent", id: "wreck", label: "The wreck", summary: "" },
];

async function render(
  path = "/overview",
  seed: readonly StoryCommand[] = [],
  base: StorageAdapter = createMemoryStorage(),
) {
  let refusing = false;
  let hold: Promise<void> | null = null;
  const storage: StorageAdapter = {
    ...base,
    // A failed save reopens the store, which is this same one.
    close() {},
    batch: (writes) => {
      if (refusing && writes.some((w) => w.kind === "saveStoryRecord"))
        return errAsync({
          kind: "failure",
          operation: "save",
          message: "Disk full.",
          cause: null,
        });
      const waiting = hold;
      return waiting
        ? okAsync(undefined)
            .map(() => waiting)
            .andThen(() => base.batch(writes))
        : base.batch(writes);
    },
  };
  const data = new Map<string, string>();
  const keyValue = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
  const workspace = createWorkspace({
    worldId: "real",
    connection: createStorageConnection(storage, () => okAsync(storage)),
    tabStore: keyValue,
    readOnly: false,
    saveDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  const services = await createAppServices({
    workspace,
    keyValue,
    layerSource: createLayerSource(),
    environment: {
      role: "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: "Harbour",
    },
  });
  for (const command of [...SEED, ...seed])
    (await services.bible.execute(command))._unsafeUnwrap();
  await services.bible.refresh();
  const router = createAppRouter(
    workspace,
    createMemoryHistory({ initialEntries: [path] }),
  );
  view = document.createElement("div");
  document.body.append(view);
  const target = createRoot(view);
  root = target;
  await act(async () =>
    target.render(
      <AppProviders services={services}>
        <RouterProvider router={router} />
      </AppProviders>,
    ),
  );
  await until(() => railLines(view).length > 0, "the sidebar");
  return {
    services,
    go: async (to: string) => {
      await act(async () => router.navigate({ to }));
      await settle();
    },
    refuse: (on: boolean) => {
      refusing = on;
    },
    hold: () => {
      let release = () => {};
      hold = new Promise((resolve) => {
        release = resolve;
      });
      return () => {
        hold = null;
        release();
      };
    },
    run: (...commands: StoryCommand[]) =>
      act(async () => {
        for (const command of commands)
          (await services.bible.execute(command))._unsafeUnwrap();
        await services.bible.refresh();
      }),
    stored: async () => (await loadStory(base))._unsafeUnwrap(),
  };
}

const page = () => view.querySelector<HTMLElement>(".page") ?? view;
const railField = () =>
  view.querySelector<HTMLInputElement>(".rail .inline-rename");
const pageField = () =>
  page().querySelector<HTMLInputElement>(".inline-rename");
const railProblem = () =>
  view.querySelector(".rail .rename-problem")?.textContent ?? "";
const toasts = () =>
  [...document.querySelectorAll(".toast")].map((t) => t.textContent ?? "");
const dialog = () => document.querySelector<HTMLElement>("dialog.confirm");

function must<T>(found: T | null | undefined, what = "it"): T {
  if (found === null || found === undefined) throw new Error(`No ${what}`);
  return found;
}
const button = (scope: ParentNode, text: string) =>
  must(
    [...scope.querySelectorAll("button")].find((b) => b.textContent === text),
    text,
  );
const click = (element: HTMLElement) => act(async () => element.click());

async function type(
  field: HTMLInputElement | HTMLTextAreaElement | null,
  text: string,
) {
  const input = must(field, "field");
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(input),
      "value",
    )?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const objectRow = (name: string) =>
  must(
    [...page().querySelectorAll<HTMLElement>(".object-row")].find((r) =>
      r.querySelector(".object-name")?.textContent?.startsWith(name),
    ),
    `row ${name}`,
  );
const unfinished = () =>
  page().querySelector('[aria-label="Unfinished"]')?.textContent ?? "";

test("a sidebar name isn't saved over one stored elsewhere since typing began, until the writer says so", async () => {
  const f = await render();
  const title = async () =>
    (await f.stored()).chapters.find((c) => c.id === "one")?.title;
  await press(railRow(view, "I"), "F2");
  await type(railField(), "Mine");
  await f.run({ type: "updateChapter", id: "one", title: "Theirs" });
  await press(must(railField()), "Enter");
  await until(() => railField()?.getAttribute("aria-invalid") === "true");
  expect(await title()).toBe("Theirs");
  expect(railField()?.value).toBe("Mine");
  expect(railProblem()).toContain("“Theirs”");
  expect(railProblem()).toContain("“Mine”");
  await press(must(railField()), "Enter");
  await until(() => railField() === null);
  expect(await title()).toBe("Mine");

  // Escape keeps the other one.
  await press(railRow(view, "Mine"), "F2");
  await type(railField(), "Again");
  await f.run({ type: "updateChapter", id: "one", title: "Theirs" });
  await press(must(railField()), "Enter");
  await until(() => railField()?.getAttribute("aria-invalid") === "true");
  await press(must(railField()), "Escape");
  expect(railField()).toBeNull();
  expect(await title()).toBe("Theirs");
});

test("a name is compared in the transaction, not with what the app last read", async () => {
  const f = await render();
  await press(railRow(view, "I"), "F2");
  await type(railField(), "Mine");
  const release = f.hold();
  // Still on its way when Enter is pressed.
  const theirs = f.services.bible.execute({
    type: "updateChapter",
    id: "one",
    title: "Theirs",
  });
  await press(must(railField()), "Enter");
  release();
  await act(async () => void (await theirs));
  await until(() => railField()?.getAttribute("aria-invalid") === "true");
  expect((await f.stored()).chapters[0]?.title).toBe("Theirs");
});

test("a refused name on a page's row survives leaving it, holds the world, and is finished on Home", async () => {
  const f = await render("/book?id=b");
  await press(objectRow("I"), "F2");
  await type(pageField(), "First light");
  expect(preventSwitch(f.services)).toContain("unfinished names");
  f.refuse(true);
  await press(must(pageField()), "Enter");
  await until(() => pageField()?.getAttribute("aria-invalid") === "true");
  // Its own field shows the refusal; the sidebar doesn't open one as well.
  expect(railField()).toBeNull();
  await f.go("/overview");
  expect(pendingPageFields(f.services)).toBe("names");
  expect(unfinished()).toContain("“First light”, a new name for I");
  f.refuse(false);
  await click(button(page(), "Finish"));
  await press(must(pageField()), "Enter");
  await until(() => pendingPageFields(f.services) === null);
  expect((await f.stored()).chapters[0]?.title).toBe("First light");
  expect(unfinished()).toBe("");
});

test("a half-typed name is on its row again when the page comes back", async () => {
  const f = await render("/book?id=b");
  await press(objectRow("II"), "F2");
  await type(pageField(), "Second li");
  await f.go("/overview");
  expect(preventSwitch(f.services)).not.toBeNull();
  await act(async () => f.services.workspace.commands.showTab("sheet:book/b"));
  await until(() => pageField() !== null, "the row's field");
  expect(pageField()?.value).toBe("Second li");
  await press(must(pageField()), "Escape");
  expect(preventSwitch(f.services)).toBeNull();
});

test("one thing renamed in the sidebar and on a page at once is one draft", async () => {
  const f = await render("/book?id=b");
  await press(objectRow("I"), "F2");
  await type(pageField(), "Both");
  f.refuse(true);
  await press(must(pageField()), "Enter");
  await until(() => pageField()?.getAttribute("aria-invalid") === "true");
  f.refuse(false);
  await press(railRow(view, "I"), "F2");
  expect(railField()?.value).toBe("Both");
  expect(railProblem()).toContain("Not renamed. This browser is out of space.");
  await type(pageField(), "Both of them");
  expect(railField()?.value).toBe("Both of them");
  await press(must(railField()), "Enter");
  await until(() => railField() === null && pageField() === null);
  expect((await f.stored()).chapters[0]?.title).toBe("Both of them");
  expect(pendingPageFields(f.services)).toBeNull();
});

test("a discussion's name typed in the list survives leaving it", async () => {
  const base = createMemoryStorage();
  const talk = createTalk({ storage: base, model: () => null });
  (
    await talk.raise({
      title: "Who keeps the light?",
      scope: { kind: "world" },
      body: "Two keepers are named.",
      author: {
        kind: "model",
        profile: "Planner",
        model: "reasoner",
        session: null,
        requestId: null,
        trace: [],
      },
    })
  )._unsafeUnwrap();
  const f = await render("/overview", [], base);
  const { coAuthor } = f.services;
  await act(async () => coAuthor.show(null));
  const list = () => must(view.querySelector<HTMLElement>(".co-author"));
  const field = () =>
    view.querySelector<HTMLInputElement>(".co-author .inline-rename");
  await click(
    must(
      list().querySelector<HTMLElement>(".conversation-row [aria-haspopup]"),
    ),
  );
  await click(
    must(
      [...document.querySelectorAll<HTMLElement>(".menu .menu-item")].find(
        (i) => i.textContent?.startsWith("Rename"),
      ),
    ),
  );
  await type(field(), "The keepers");
  await act(async () => coAuthor.setOpen(false));
  expect(preventSwitch(f.services)).toContain("names");
  await act(async () => coAuthor.show(null));
  await until(() => field() !== null);
  expect(field()?.value).toBe("The keepers");
  await press(must(field()), "Enter");
  await until(() => field() === null);
  expect(list().querySelector(".conversation-title")?.textContent).toBe(
    "The keepers",
  );
  expect(preventSwitch(f.services)).toBeNull();
});

test("an unsaved name is said aloud when what it names goes, and holds nothing back", async () => {
  const f = await render();
  const { renames } = f.services.objects;
  await press(railRow(view, "1.1 Storm, planned"), "F2");
  await type(railField(), "The great storm");
  await f.run({ type: "removeScene", id: "storm" });
  expect(railField()).toBeNull();
  expect(toasts().join()).toContain("“The great storm” was not saved");
  expect(preventSwitch(f.services)).toBeNull();

  // The same for a story tree and a draft, which no story record names.
  const tree = must(await act(() => f.services.trees.create()));
  await act(async () => renames.of(`tree:${tree}`).type("Ideas"));
  expect(preventSwitch(f.services)).toContain("names");
  await act(async () => void (await f.services.trees.remove(tree)));
  expect(preventSwitch(f.services)).toBeNull();
  expect(toasts().join()).toContain("“Ideas” was not saved");

  const { documentId: id } = await act(async () =>
    (await f.services.workspace.commands.createDocument())._unsafeUnwrap(),
  );
  await act(async () => renames.of(`draft:${id}`).type("Loose end"));
  expect(preventSwitch(f.services)).toContain("names");
  await f.run({ type: "removeDocument", id });
  expect(preventSwitch(f.services)).toBeNull();
  expect(toasts().join()).toContain("“Loose end” was not saved");
});

test("moving a thing with an unsaved name to Trash waits for the name", async () => {
  const f = await render();
  await act(async () =>
    f.services.objects.renames.of("scene:storm").type("Gale"),
  );
  await act(() => f.services.objects.remove({ kind: "scene", id: "storm" }));
  expect(toasts().join()).toContain("Save or discard the new name “Gale”");
  expect((await f.stored()).trash ?? []).toEqual([]);
});

const summary = () =>
  page().querySelector<HTMLTextAreaElement>("textarea[aria-label='Summary']");

test("a record's words refused after its page has gone are kept, guarded, listed and said", async () => {
  const f = await render("/world?at=event:wreck");
  const events = new EventTarget();
  const stop = protectBrowserUnload(f.services, events);
  const unload = () => {
    const event = new Event("beforeunload", { cancelable: true });
    events.dispatchEvent(event);
    return event.defaultPrevented;
  };
  await until(() => summary() !== null);
  expect(unload()).toBe(false);
  // Half typed counts.
  await type(summary(), "Three days of wind.");
  expect(preventSwitch(f.services)).toContain("record fields");
  expect(unload()).toBe(true);
  // The page goes without the field losing focus first.
  f.refuse(true);
  await f.go("/overview");
  await until(() => toasts().length > 0, "the toast");
  expect(toasts().join()).toContain(
    "Summary for The wreck was not saved. This browser is out of space.",
  );
  expect(preventSwitch(f.services)).toContain("record fields");
  expect(unload()).toBe(true);
  expect(unfinished()).toContain("Summary for The wreck");
  f.refuse(false);
  await click(
    must(page().querySelector<HTMLElement>('[aria-label="Unfinished"] a')),
  );
  await until(() => summary() !== null);
  expect(summary()?.value).toBe("Three days of wind.");
  await click(button(page(), "Try again"));
  await until(() => preventSwitch(f.services) === null);
  expect(unload()).toBe(false);
  expect((await f.stored()).timeline.events[0]?.summary).toBe(
    "Three days of wind.",
  );
  stop();
});

test("a record's words typed while it saves are saved too, and only then called saved", async () => {
  const f = await render("/world?at=event:wreck");
  await until(() => summary() !== null);
  const leave = () =>
    act(async () => {
      must(summary()).focus();
      must(summary()).blur();
    });
  const report = () => page().querySelector(".edit-report")?.textContent ?? "";
  await type(summary(), "One.");
  const release = f.hold();
  await leave();
  await type(summary(), "One and two.");
  await leave();
  expect(report()).toBe("");
  release();
  await until(() => report().startsWith("Saved summary"));
  expect((await f.stored()).timeline.events[0]?.summary).toBe("One and two.");
  await until(() => preventSwitch(f.services) === null);
  expect(summary()?.value).toBe("One and two.");
});

test("deleting an empty heading or folder asks when something is written on it, by name", async () => {
  const f = await render("/overview", [
    {
      type: "updateChapter",
      id: "two",
      synopsis: "They part.",
      wordTarget: 900,
    },
    { type: "addBook", id: "bare", title: "Bare" },
    { type: "setBookMetadata", id: "bare", genre: "Gothic" },
    { type: "setFolderMetadata", id: "coast", description: "Salt." },
    { type: "addFolder", id: "blank", name: "Blank", parentId: null },
  ]);
  const { objects } = f.services;
  const remove = (kind: "book" | "chapter" | "folder", id: string) =>
    act(() => objects.remove({ kind, id }));
  await remove("chapter", "two");
  expect(dialog()?.textContent).toContain(
    "Its synopsis and word target are deleted.",
  );
  await click(button(must(dialog()), "Cancel"));
  expect((await f.stored()).chapters).toHaveLength(2);
  await remove("book", "bare");
  expect(dialog()?.textContent).toContain("Its genre is deleted.");
  await click(button(must(dialog()), "Cancel"));
  await remove("folder", "coast");
  expect(dialog()?.textContent).toContain("Its description is deleted.");
  await click(button(must(dialog()), "Cancel"));
  await remove("folder", "blank");
  expect(dialog()).toBeNull();
  await until(() => toasts().join().includes("Deleted “Blank”"));
});

test("Undo outlives errors and later deletions, and Ctrl+Z in the tree takes back the latest", async () => {
  const f = await render("/overview", [
    { type: "addChapter", id: "three", title: "III", bookId: "b" },
  ]);
  const { objects } = f.services;
  const chapters = async () =>
    (await f.stored()).chapters.map((c) => c.id).sort();
  await act(() => objects.remove({ kind: "chapter", id: "two" }));
  await until(() => toasts().length === 1);
  await act(() => objects.remove({ kind: "chapter", id: "three" }));
  await until(() => toasts().join().includes("“III”"));
  await act(async () => objects.notice.set({ text: "No.", error: true }));
  expect(toasts()).toEqual(["No.", "Deleted “III”.Undo"]);
  expect(await chapters()).toEqual(["one"]);
  await press(railRow(view, "I"), "z", { ctrlKey: true });
  await until(() => railLines(view).includes("  III"));
  expect(await chapters()).toEqual(["one", "three"]);
  // Its toast was replaced, but the one before is still there to take back.
  expect(toasts()).toEqual(["No."]);
  await press(railRow(view, "I"), "z", { ctrlKey: true });
  await until(() => railLines(view).includes("  II"));
  expect(await chapters()).toEqual(["one", "three", "two"]);
  expect(toasts()).toEqual(["No."]);
  // Nothing left: the key does nothing, and typing a name keeps its own undo.
  await press(railRow(view, "I"), "z", { ctrlKey: true });
  expect(await chapters()).toEqual(["one", "three", "two"]);
});

test("Ctrl+Z after a move takes back the move, not an older deletion", async () => {
  const f = await render();
  const { objects } = f.services;
  await act(() => objects.remove({ kind: "folder", id: "coast" }));
  await until(() => toasts().length === 1);
  await act(
    async () =>
      void (await objects.step({ kind: "scene", id: "storm" }, "down")),
  );
  expect((await f.stored()).scenes[0]?.chapterId).toBe("two");
  await press(railRow(view, "I"), "z", { metaKey: true });
  await settle();
  const story = await f.stored();
  expect(story.scenes[0]?.chapterId).toBe("one");
  expect(story.folders.some((x) => x.id === "coast")).toBe(false);
});

test("Undo of a folder's deletion refiles an article that was in Trash", async () => {
  const f = await render("/overview", [
    { type: "addActor", id: "mara", name: "Mara", kind: "person", notes: "" },
    { type: "addActor", id: "tom", name: "Tom", kind: "person", notes: "" },
    ...(["mara", "tom"] as const).map((id) => ({
      type: "fileArticle" as const,
      ref: { kind: "actor" as const, id },
      folderId: "coast",
    })),
    { type: "removeActor", id: "mara" },
  ]);
  await act(() => f.services.objects.remove({ kind: "folder", id: "coast" }));
  await click(button(must(dialog()), "Delete folder"));
  await until(() => toasts().length === 1);
  await click(button(document, "Undo"));
  await until(() => toasts().length === 0);
  expect(
    (await f.stored()).actors.map((a) => [a.id, a.folderId ?? null]),
  ).toEqual([
    ["mara", "coast"],
    ["tom", "coast"],
  ]);
});

test("editing another name changes that name, even when the list has changed under the form", async () => {
  const set = (...aliases: string[]): StoryCommand => ({
    type: "setArticleMetadata",
    ref: { kind: "actor", id: "mara" },
    aliases,
  });
  const f = await render("/world?at=actor:mara", [
    { type: "addActor", id: "mara", name: "Mara", kind: "person", notes: "" },
    set("Quay", "Keeper"),
  ]);
  await until(() => page().textContent?.includes("Keeper") ?? false);
  await click(
    must(
      page().querySelector<HTMLElement>(
        'button[aria-label="More actions for Keeper"]',
      ),
    ),
  );
  await click(
    must(
      [...document.querySelectorAll<HTMLElement>(".menu [role=menuitem]")].find(
        (i) => i.textContent === "Edit",
      ),
    ),
  );
  const field = () =>
    page().querySelector<HTMLInputElement>(
      'input[aria-label="Edit the name “Keeper”"]',
    );
  await type(field(), "Light-keeper");
  await f.run(set("Harbour girl", "Quay", "Keeper"));
  expect(field()?.value).toBe("Light-keeper");
  await click(button(page(), "Save"));
  await until(() => field() === null);
  expect((await f.stored()).actors[0]?.aliases).toEqual([
    "Harbour girl",
    "Quay",
    "Light-keeper",
  ]);
});

const field = (label: string) =>
  view.querySelector<HTMLInputElement>(`.page input[aria-label="${label}"]`);

const labelled = (name: string) =>
  must(page().querySelector<HTMLElement>(`button[aria-label="${name}"]`));

test("a form half filled in is there again after its page was left, listed on Home and guarded", async () => {
  const f = await render("/world?at=actor:mara", [
    { type: "addActor", id: "mara", name: "Mara", kind: "person", notes: "" },
  ]);
  await until(() => page().querySelector(".dossier") !== null);
  await openMenu(page(), "Add to the story in Mara");
  await chooseMenuItem("Fact");
  const fact = "A new fact about “Mara”";
  await type(field(fact), "She counts the bells");
  // Another form beside it puts nothing away.
  await openMenu(page(), "Add to the story in Mara");
  await chooseMenuItem("Motivation");
  const drive = "What does Mara want?";
  expect(field(fact)?.value).toBe("She counts the bells");

  await f.go("/world?at=timeline");
  await until(() => field(fact) === null);
  await click(button(page(), "Add event"));
  await type(field("Event name"), "The tide");
  await f.go("/overview");
  await until(() => unfinished().includes("She counts the bells"));
  expect(unfinished()).toContain(fact);
  expect(unfinished()).toContain("The tide");
  expect(preventSwitch(f.services)).toContain("forms");

  await f.go("/world?at=actor:mara");
  await until(() => field(fact) !== null);
  expect(field(fact)?.value).toBe("She counts the bells");
  // The other had nothing in it to keep.
  expect(field(drive)).toBeNull();
  await click(button(page(), "Add"));
  await until(() => field(fact) === null);
  expect((await f.stored()).facts[0]?.text).toBe("She counts the bells");

  await f.go("/overview");
  await until(() => unfinished().includes("The tide"));
  expect(unfinished()).not.toContain("She counts the bells");
  await click(labelled("Discard Add event"));
  expect(unfinished()).toBe("");
  expect(preventSwitch(f.services)).toBeNull();
});

test("a record form refused by the storage keeps its words, and one saving takes no more", async () => {
  const f = await render("/world?at=timeline");
  await until(() => page().textContent?.includes("The wreck") ?? false);
  await click(button(page(), "Add event"));
  await type(field("Event name"), "The tide");
  f.refuse(true);
  await click(button(page(), "Add"));
  await until(() => field("Event name")?.readOnly === false);
  expect(field("Event name")?.value).toBe("The tide");
  f.refuse(false);
  const release = f.hold();
  await click(button(page(), "Add"));
  expect(field("Event name")?.readOnly).toBe(true);
  release();
  await until(() => field("Event name") === null);
  expect(JSON.stringify(await f.stored())).toContain("The tide");
});

test("a form changed back to what it was keeps nothing, so it opens again with what is stored then", async () => {
  const f = await render("/world?at=actor:mara", [
    { type: "addActor", id: "mara", name: "Mara", kind: "person", notes: "" },
  ]);
  await until(() => page().querySelector(".dossier") !== null);
  const label = "A new fact about “Mara”";
  await openMenu(page(), "Add to the story in Mara");
  await chooseMenuItem("Fact");
  await type(field(label), "S");
  expect(f.services.forms.hasPending()).toBe(true);
  await type(field(label), "");
  expect(f.services.forms.all.get().size).toBe(0);
});

test("a first note refused by the storage is on its page when the writer comes back from Home", async () => {
  // Beside a text: without one, notes are the text.
  const f = await render("/world?at=actor:mara", [
    { type: "addActor", id: "mara", name: "Mara", kind: "person", notes: "" },
    {
      type: "setArticleDocument",
      ref: { kind: "actor", id: "mara" },
      documentId: "hers",
    },
  ]);
  const stored = async () => (await f.stored()).actors[0]?.notes;
  const notes = () => [
    ...page().querySelectorAll<HTMLTextAreaElement>(
      "textarea[aria-label='Notes']",
    ),
  ];
  await until(() => page().querySelector(".dossier") !== null);
  expect(notes()).toHaveLength(0);
  await openMenu(page(), "Add to the story in Mara");
  await chooseMenuItem("Notes");
  await type(must(notes()[0]), "She counts the bells.");
  f.refuse(true);
  await f.go("/overview");
  await until(() => unfinished().includes("Notes for Mara"));
  expect(preventSwitch(f.services)).toContain("record fields");

  await click(
    must(page().querySelector<HTMLElement>('[aria-label="Unfinished"] a')),
  );
  await until(() => page().querySelector(".dossier") !== null);
  expect(notes().map((field) => field.value)).toEqual([
    "She counts the bells.",
  ]);
  expect(page().querySelector(".record-problem")?.textContent).toContain(
    "Not saved. This browser is out of space.",
  );
  expect(await stored()).toBe("");

  // One field throughout: emptied, written in again, saving and saved.
  const field = notes()[0];
  await type(must(field), "");
  expect(notes()).toEqual([must(field)]);
  await type(must(field), "She counts the bells twice.");
  f.refuse(false);
  const release = f.hold();
  await click(button(page(), "Try again"));
  expect(notes()).toEqual([must(field)]);
  release();
  await until(() => preventSwitch(f.services) === null);
  expect(notes()).toEqual([must(field)]);
  expect(field?.value).toBe("She counts the bells twice.");
  expect(page().querySelector(".record-problem")).toBeNull();
  expect(await stored()).toBe("She counts the bells twice.");
  await f.go("/overview");
  expect(unfinished()).toBe("");
});
