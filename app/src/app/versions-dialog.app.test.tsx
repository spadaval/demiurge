/** The Versions screen over a real store (DESIGN.md, Versions). */
import { afterEach, expect, spyOn, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { FormData as DOMFormData } from "happy-dom";
import { okAsync } from "neverthrow";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { recordedAs } from "~/storage/origin";
import type { StorageAdapter } from "~/storage/types";
import { addSceneWithDocument, executeStoryCommand } from "~/story/store";
import { createStorageConnection } from "~/workspace/connection";
import { createWorkspace } from "~/workspace/workspace";
import { HistoryControl, HistoryTrigger } from "./history-control";
import { AppProviders } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppServices } from "./services";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  sessionStorage.clear();
});
const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 5)));
async function until(done: () => boolean, what: string) {
  for (let i = 0; i < 200 && !done(); i++) await settle();
  if (!done())
    throw new Error(
      `Timed out waiting for ${what}: ${document.body.textContent}`,
    );
}

const p = (id: string, text: string) => ({
  type: "p",
  id,
  children: [{ text }],
});

async function newStorage() {
  const storage = (
    await openIndexedDbStorage({
      factory: new IDBFactory(),
      name: crypto.randomUUID(),
    })
  )._unsafeUnwrap();
  cleanups.push(() => storage.close());
  const writer = recordedAs(storage, { who: "writer" });
  (
    await addSceneWithDocument(writer, {
      id: "scene",
      title: "Harbour",
      updatedAt: 1,
      content: [p("a", "Rain on the quay.")],
    })
  )._unsafeUnwrap();
  return storage;
}
const prose = async (storage: StorageAdapter, id = "scene") => {
  const { content } = (await storage.documents.load(id))._unsafeUnwrap();
  return JSON.stringify(content);
};
const seqOf = async (storage: StorageAdapter) =>
  (await storage.sync.place())._unsafeUnwrap().last;

async function open(storage: StorageAdapter) {
  const workspace = createWorkspace({
    worldId: "w",
    connection: createStorageConnection(storage, () => okAsync(storage)),
    tabStore: { getItem: () => null, setItem: () => undefined },
    readOnly: false,
    saveDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  const services = await createAppServices({
    workspace,
    keyValue: { getItem: () => null, setItem: () => undefined },
    layerSource: createLayerSource(),
    environment: {
      role: "writer",
      storage: "indexeddb",
      persistence: "granted",
      worldName: null,
    },
    history: { name: "Prime", active: "main", tabs: "main" },
    fetch: async () => {
      throw new Error("No external calls permitted");
    },
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  await act(async () =>
    root.render(
      <AppProviders services={services}>
        <HistoryControl>
          <HistoryTrigger />
        </HistoryControl>
      </AppProviders>,
    ),
  );
  await click(container, "Worldlines, Prime");
  await until(() => !!document.querySelector(".versions-body"), "the screen");
  await idle();
  const dialog = document.querySelector<HTMLElement>(".versions-dialog");
  if (!dialog) throw new Error("Missing dialog");
  return { dialog, services, workspace, container };
}
const idle = async () => {
  await settle();
  await until(
    () => !document.querySelector(".versions-dialog progress"),
    "the work",
  );
};
async function click(scope: ParentNode, text: string, nth = 0) {
  const found = [...scope.querySelectorAll<HTMLButtonElement>("button")].filter(
    (b) => (b.getAttribute("aria-label") ?? b.textContent)?.trim() === text,
  )[nth];
  if (!found) throw new Error(`Missing ${text}: ${scope.textContent}`);
  // A browser focuses what is pressed.
  await act(async () => {
    found.focus();
    found.click();
  });
}
/** An item of a "⋯". */
async function choose(scope: ParentNode, menu: string, item: string) {
  await click(scope, `Actions for ${menu}`);
  await click(scope, item);
}
async function submit(dialog: HTMLElement, name: string) {
  const input = dialog.querySelector<HTMLInputElement>('input[name="name"]');
  if (!input) throw new Error("Missing name");
  input.value = name;
  const native = globalThis.FormData;
  // happy-dom form elements require its FormData implementation.
  Object.assign(globalThis, { FormData: DOMFormData });
  try {
    await act(async () =>
      input.form?.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      ),
    );
  } finally {
    Object.assign(globalThis, { FormData: native });
  }
  await idle();
}
const rowsOf = (dialog: HTMLElement) => [
  ...dialog.querySelectorAll<HTMLButtonElement>(".versions-row"),
];
const press = async (button: HTMLElement | undefined) => {
  if (!button) throw new Error("Missing button");
  await act(async () => button.click());
};

test("from one place: read a moment, name it, restore it as one change, and undo that", async () => {
  const storage = await newStorage();
  const moment = await seqOf(storage);
  await Bun.sleep(2);
  const writer = recordedAs(storage, { who: "writer" });
  (
    await writer.documents.save({
      id: "scene",
      title: "Harbour",
      content: [p("a", "Snow on the quay.")],
      updatedAt: 2,
    })
  )._unsafeUnwrap();
  (
    await executeStoryCommand(writer, {
      type: "addActor",
      id: "mara",
      name: "Mara",
      kind: "person",
      notes: "",
    })
  )._unsafeUnwrap();
  const before = (await storage.history.changes())._unsafeUnwrap().changes;
  const { dialog } = await open(storage);
  // Opening the world made its first folders.
  expect(
    [...dialog.querySelectorAll(".versions-group h5")].map(
      (h) => h.textContent,
    ),
  ).toEqual(["Demiurge", "You"]);
  const at = before.findIndex(({ lastSeq }) => lastSeq === moment);
  const index = rowsOf(dialog).length - (before.length - at);
  await press(rowsOf(dialog)[index]);
  await click(dialog, "See the world then");
  await idle();
  expect(document.activeElement?.textContent).toContain("The world on");
  expect(
    [...dialog.querySelectorAll(".versions-kind")].map((kind) =>
      kind.getAttribute("aria-label"),
    ),
  ).toEqual(["Scene"]);
  const scene = [...dialog.querySelectorAll("details")].find((each) =>
    each.textContent?.includes("Harbour"),
  );
  await act(async () => {
    if (scene) scene.open = true;
    scene?.dispatchEvent(new Event("toggle"));
  });
  expect(scene?.textContent).toContain("Rain on the quay.");

  await click(dialog, "Name this moment");
  await submit(dialog, "First rain");
  expect(dialog.querySelector(".versions-moments")?.textContent).toContain(
    "First rain",
  );
  expect(dialog.querySelector(".versions-row-name")?.textContent).toContain(
    "First rain",
  );

  await click(dialog, "See the world then: First rain");
  await idle();
  await click(dialog, "Restore this moment");
  expect(document.activeElement?.textContent).toBe("Restore");
  await click(dialog, "Restore");
  await idle();
  expect(dialog.querySelector('[role="alert"]')).toBeNull();
  expect(await prose(storage)).toContain("Rain on the quay.");
  const after = (await storage.history.changes())._unsafeUnwrap().changes;
  // The first folders, then the one change.
  expect(after).toHaveLength(before.length + 2);
  expect(after[0]?.label).toBe("restoreWorld");

  // The list says so, and takes it back where it is.
  await press(rowsOf(dialog)[0]);
  await until(() => !!dialog.querySelector(".run-change-actions"), "Undo");
  await click(dialog, "Undo");
  await until(
    () =>
      dialog
        .querySelector(".run-change-count")
        ?.textContent?.endsWith("undone") ?? false,
    "the undo",
  );
  expect(await prose(storage)).toContain("Snow on the quay.");

  await choose(dialog, "First rain", "Rename");
  await submit(dialog, "The rain");
  expect(dialog.querySelector(".versions-moments")?.textContent).toContain(
    "The rain",
  );
  await choose(dialog, "The rain", "Remove name");
  await idle();
  expect(dialog.querySelector(".versions-moments")).toBeNull();
});

test("the changes can be narrowed to the agent's", async () => {
  const storage = await newStorage();
  (
    await executeStoryCommand(
      recordedAs(storage, { who: "agent", change: "agent-run:s/1" }),
      { type: "addActor", id: "ivo", name: "Ivo", kind: "person", notes: "" },
    )
  )._unsafeUnwrap();
  const { dialog } = await open(storage);
  expect(rowsOf(dialog).length).toBeGreaterThan(1);
  await click(dialog, "Only the agent's");
  await idle();
  expect(rowsOf(dialog)).toHaveLength(1);
  expect(dialog.querySelector(".versions-group h5")?.textContent).toBe("Agent");
  expect(rowsOf(dialog)[0]?.textContent).toContain("Ivo");
  await click(dialog, "Only the agent's");
  await idle();
  expect(rowsOf(dialog).length).toBeGreaterThan(1);
});

test("start a worldline from a moment, compare, rename, archive, and use it as Prime", async () => {
  const storage = await newStorage();
  (
    await storage.documents.save(
      {
        id: "scene",
        title: "Harbour",
        content: [p("a", "Snow on the quay.")],
        updatedAt: 2,
      },
      { who: "writer" },
    )
  )._unsafeUnwrap();
  const { dialog } = await open(storage);
  await press(rowsOf(dialog).at(-1));
  await click(dialog, "See the world then");
  await idle();
  await click(dialog, "New worldline from here");
  await submit(dialog, "");
  const [, made] = (await storage.versions.list())._unsafeUnwrap().versions;
  expect(made?.name).toBe("Worldline 2");
  expect((await storage.versions.list())._unsafeUnwrap().active).toBe("main");
  expect(dialog.querySelector(".versions-summary h2")?.textContent).toBe(
    "Worldline 2",
  );

  // The form is gone, so the version's own actions have focus.
  expect(document.activeElement?.closest(".versions-head")).not.toBeNull();

  await choose(dialog, "Worldline 2", "Rename");
  await submit(dialog, "Wetter");
  expect(dialog.querySelector(".versions-summary h2")?.textContent).toBe(
    "Wetter",
  );
  await click(dialog, "Compare with current");
  await idle();
  expect(
    dialog.querySelector('.versions-kind[aria-label="Scene"]')?.textContent,
  ).toContain("Harbour Changed");
  await click(dialog, "Changes");
  await choose(dialog, "Wetter", "Archive");
  await idle();
  expect(dialog.querySelector(".versions-status")?.textContent).toBe(
    "Archived worldline",
  );
  await choose(dialog, "Wetter", "Reopen");
  await idle();

  await choose(dialog, "Wetter", "Use this worldline as Prime…");
  await idle();
  const question = () => dialog.querySelector(".versions-question");
  expect(question()?.textContent).toContain("Prime has changed once since");
  await click(dialog, "Cancel");
  await choose(dialog, "Wetter", "Use this worldline as Prime…");
  await idle();
  await click(dialog, "Use as Prime");
  await idle();
  expect(await prose(storage)).not.toContain("Snow");
  expect(dialog.querySelector(".versions-output")?.textContent).not.toBe("");
  // They agree as of now, so counting starts again.
  await choose(dialog, "Wetter", "Use this worldline as Prime…");
  await idle();
  expect(question()?.textContent).toContain("Prime hasn't changed");
  await click(dialog, "Cancel");

  await click(dialog, "Prime");
  await idle();
  await press(rowsOf(dialog)[0]);
  await until(() => !!dialog.querySelector(".run-change-actions"), "Undo");
  await click(dialog, "Undo");
  await until(
    () =>
      dialog
        .querySelector(".run-change-count")
        ?.textContent?.endsWith("undone") ?? false,
    "the undo",
  );
  expect(await prose(storage)).toContain("Snow on the quay.");

  // Undoing here is the writer's own work, so it doesn't stop a switch.
  await press(
    [...dialog.querySelectorAll<HTMLElement>("nav button")].find((b) =>
      b.textContent?.includes("Wetter"),
    ),
  );
  await idle();
  await click(dialog, "Switch to this worldline");
  const replace = spyOn(location, "replace").mockImplementation(() => {});
  cleanups.push(() => replace.mockRestore());
  await click(dialog, "Switch");
  await until(() => replace.mock.calls.length === 1, "the switch");
});

test("a worldline can't take the default's name, and what was typed stays to be changed", async () => {
  const storage = await newStorage();
  const { dialog } = await open(storage);
  await click(dialog, "New worldline");
  await idle();
  await submit(dialog, "Prime");
  expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
    "Choose another name",
  );
  expect(
    dialog.querySelector<HTMLInputElement>(".versions-form input")?.value,
  ).toBe("Prime");
  await submit(dialog, "Prime suspect");
  expect(dialog.querySelector('[role="alert"]')).toBeNull();
  const { versions } = (await storage.versions.list())._unsafeUnwrap();
  expect(versions.map(({ name }) => name)).toEqual(["Main", "Prime suspect"]);
  const listed = [...dialog.querySelectorAll("nav button")].map(
    (button) => button.textContent,
  );
  expect(listed).toEqual(["Prime", "Prime suspect", "New worldline"]);
});

test("what is no longer kept is said once, and an older version says what it can't count", async () => {
  const storage = await newStorage();
  (
    await storage.versions.create({
      id: "v",
      name: "Older",
      from: { version: "main" },
    })
  )._unsafeUnwrap();
  const { versions } = storage;
  const list = versions.list.bind(versions);
  let read = false;
  // As the upgrade leaves a world with versions the log never met.
  spyOn(versions, "list").mockImplementation(() =>
    list().map((found) => ({
      ...found,
      versions: found.versions.map((v) => ({ ...v, base: null })),
      dropped: read ? null : { names: ["Darker", "The long way"] },
    })),
  );
  spyOn(versions, "dismissDropped").mockImplementation(() => {
    read = true;
    return okAsync(undefined);
  });
  const { dialog } = await open(storage);
  expect(dialog.querySelector(".versions-dropped p")?.textContent).toBe(
    "Checkpoints from before Demiurge recorded every change are no longer kept, nor are the worldlines “Darker” and “The long way”, which you hadn't opened since. Every change since is here.",
  );
  await click(dialog, "Got it");
  await idle();
  expect(dialog.querySelector(".versions-dropped")).toBeNull();
  await click(dialog, "Older");
  await idle();
  await choose(dialog, "Older", "Use this worldline as Prime…");
  await idle();
  expect(dialog.querySelector(".versions-question")?.textContent).toContain(
    "can't count what Prime has changed since",
  );
});

test("a version's changes come into Main as one change, and what clashed is listed under Settings", async () => {
  const storage = await newStorage();
  const write = async (id: string, ...content: ReturnType<typeof p>[]) => {
    const { device, last, version } = (
      await storage.sync.place()
    )._unsafeUnwrap();
    if (version !== id)
      (
        await storage.versions.open(id, { device, seq: last, version })
      )._unsafeUnwrap();
    (
      await storage.documents.save(
        { id: "scene", title: "Harbour", content, updatedAt: 2 },
        { who: "writer" },
      )
    )._unsafeUnwrap();
  };
  for (const id of ["v", "w"])
    (
      await storage.versions.create({
        id,
        name: id === "v" ? "Wetter" : "Drier",
        from: { version: "main" },
      })
    )._unsafeUnwrap();
  await write("v", p("a", "Hail on the quay."), p("b", "Gulls."));
  await write("main", p("a", "Snow on the quay."));
  const { dialog, services } = await open(storage);
  await click(dialog, "Wetter");
  await idle();
  await click(dialog, "Bring its changes in…");
  await idle();
  const question = dialog.querySelector(".versions-question");
  expect(question?.textContent).toContain(
    "Bring what changed in “Wetter” into “Prime”?",
  );
  await click(dialog, "Bring in");
  await idle();
  expect(dialog.querySelector('[role="alert"]')).toBeNull();
  expect(dialog.querySelector(".versions-output")?.textContent).toBe(
    "Its changes are in. One thing was changed in both worldlines: choose under Settings, Worlds. Undo is beside this change.",
  );
  expect(await prose(storage)).toContain("Hail");
  expect(await prose(storage)).toContain("Gulls.");
  // The change is in the open version's list, with its Undo.
  expect(dialog.querySelector(".versions-summary h2")?.textContent).toBe(
    "Prime",
  );
  expect(rowsOf(dialog)[0]?.textContent).toContain(
    "Brought in another worldline's changes",
  );

  // This world doesn't sync, and the list of clashes has it all the same.
  const [clash] = services.sync.conflicts.get();
  expect(clash).toMatchObject({
    now: "Hail on the quay.",
    texts: [{ said: "Snow on the quay." }],
  });
  if (!clash) throw new Error("no clash");
  await act(() => services.sync.settle(clash, clash.texts[0]?.text ?? null));
  expect(services.sync.conflicts.get()).toEqual([]);
  expect(await prose(storage)).toContain("Snow on the quay.");

  // Again, there is nothing to bring.
  await click(dialog, "Wetter");
  await idle();
  await click(dialog, "Bring its changes in…");
  await idle();
  await click(dialog, "Bring in");
  await idle();
  expect(dialog.querySelector(".versions-output")?.textContent).toBe(
    "There is nothing new to bring in.",
  );
});

test("Main's changes come into a version that is open, and not another version's", async () => {
  const storage = await newStorage();
  for (const id of ["v", "w"])
    (
      await storage.versions.create({ id, name: id, from: { version: "main" } })
    )._unsafeUnwrap();
  (
    await storage.documents.save(
      {
        id: "scene",
        title: "Harbour",
        content: [p("a", "Snow on the quay.")],
        updatedAt: 2,
      },
      { who: "writer" },
    )
  )._unsafeUnwrap();
  const { device, last } = (await storage.sync.place())._unsafeUnwrap();
  (
    await storage.versions.open("v", { device, seq: last, version: "main" })
  )._unsafeUnwrap();
  const { dialog } = await open(storage);
  await click(dialog, "w");
  await idle();
  expect(dialog.querySelector(".versions-head")?.textContent).not.toContain(
    "Bring its changes in",
  );
  await click(dialog, "Prime");
  await idle();
  await click(dialog, "Bring its changes in…");
  await idle();
  await click(dialog, "Bring in");
  await idle();
  expect(await prose(storage)).toContain("Snow on the quay.");
  expect(dialog.querySelector(".versions-summary h2")?.textContent).toBe("v");
});

test("one change of a version that isn't open comes into the open one, with who made it and where it is from", async () => {
  const storage = await newStorage();
  (
    await storage.versions.create({
      id: "v",
      name: "Wetter",
      from: { version: "main" },
    })
  )._unsafeUnwrap();
  const go = async (to: string) => {
    const { device, last, version } = (
      await storage.sync.place()
    )._unsafeUnwrap();
    (
      await storage.versions.open(to, { device, seq: last, version })
    )._unsafeUnwrap();
  };
  const save = async (who: "agent" | "writer", ...content: unknown[]) => {
    const document = { id: "scene", title: "Harbour", content, updatedAt: 2 };
    (
      await storage.documents.save(document as never, {
        who,
        ...(who === "agent" ? { why: { session: "s" }, change: "turn" } : {}),
      })
    )._unsafeUnwrap();
  };
  await go("v");
  await save("agent", p("a", "Hail on the quay."));
  await save("writer", p("a", "Hail on the quay."), p("b", "Gulls."));
  await go("main");
  const { dialog } = await open(storage);

  // Nothing to bring from the version that is open.
  await press(rowsOf(dialog)[0]);
  await idle();
  expect(dialog.textContent).not.toContain("Bring into");

  await click(dialog, "Wetter");
  await idle();
  await press(rowsOf(dialog)[1]);
  await idle();
  await click(dialog, "Bring into “Prime”");
  await idle();
  expect(dialog.querySelector(".versions-alert")).toBeNull();
  expect(dialog.querySelector(".versions-output")?.textContent).toBe(
    "That change is in. Undo is beside this change.",
  );
  expect(await prose(storage)).toContain("Hail");
  expect(await prose(storage)).not.toContain("Gulls.");
  expect(dialog.querySelector(".versions-summary h2")?.textContent).toBe(
    "Prime",
  );
  expect(rowsOf(dialog)[0]?.textContent).toContain("Edited, from “Wetter”");
  expect(dialog.querySelector(".versions-group h5")?.textContent).toBe("Agent");
  await press(rowsOf(dialog)[0]);
  await idle();
  await click(dialog, "Undo");
  await until(
    () =>
      dialog
        .querySelector(".run-change-count")
        ?.textContent?.endsWith("undone") ?? false,
    "the undo",
  );
  expect(await prose(storage)).toContain("Rain on the quay.");
});

test("a change that can't be brought says why, and changes nothing", async () => {
  const storage = await newStorage();
  (
    await storage.versions.create({
      id: "v",
      name: "Wetter",
      from: { version: "main" },
    })
  )._unsafeUnwrap();
  const { device, last } = (await storage.sync.place())._unsafeUnwrap();
  (
    await storage.versions.open("v", { device, seq: last, version: "main" })
  )._unsafeUnwrap();
  const writer = recordedAs(storage, { who: "writer" });
  (
    await addSceneWithDocument(writer, {
      id: "new",
      title: "Lighthouse",
      updatedAt: 2,
      content: [p("n", "The lamp.")],
    })
  )._unsafeUnwrap();
  (
    await storage.documents.save(
      {
        id: "new",
        title: "Lighthouse",
        content: [p("n", "The lamp is out.")],
        updatedAt: 3,
      },
      { who: "writer" },
    )
  )._unsafeUnwrap();
  const place = (await storage.sync.place())._unsafeUnwrap();
  (
    await storage.versions.open("main", {
      device: place.device,
      seq: place.last,
      version: "v",
    })
  )._unsafeUnwrap();
  const { dialog } = await open(storage);
  await click(dialog, "Wetter");
  await idle();
  const before = await seqOf(storage);
  await press(rowsOf(dialog)[0]);
  await idle();
  await click(dialog, "Bring into “Prime”");
  await idle();
  expect(dialog.querySelector(".versions-alert")?.textContent).toContain(
    "That change builds on something this worldline doesn't have",
  );
  expect(await seqOf(storage)).toBe(before);
});
