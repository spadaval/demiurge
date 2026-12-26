import { afterEach, expect, spyOn, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {
  createProposalService,
  loadProposal,
  proposalRecord,
} from "~/agent/proposals";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { loadStory, transactStory } from "~/story/store";
import { createStorageConnection } from "~/workspace/connection";
import { createWorkspace } from "~/workspace/workspace";
import { preventSwitch } from "./history-control";
import { AppProviders } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
import {
  reviewCall,
  reviewProfile,
  seedChoices,
  seedReview,
} from "./story-review-fixtures";
import { inFlightWork } from "./work-guards";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});
const deferred = () => Promise.withResolvers<void>();
async function until(check: () => boolean) {
  for (let i = 0; i < 100 && !check(); i++)
    await act(() => new Promise((r) => setTimeout(r, 5)));
  expect(check()).toBe(true);
}
function button(view: ParentNode, text: string) {
  const found = [...view.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) =>
      b.textContent?.trim() === text || b.getAttribute("aria-label") === text,
  );
  if (!found) throw Error(`Missing button: ${text}`);
  return found;
}
const click = async (view: ParentNode, text: string) => {
  await act(async () => button(view, text).click());
};
async function render(
  options: {
    storage?: StorageAdapter;
    reader?: boolean;
    path?: string;
    idb?: boolean;
  } = {},
) {
  const factory = new IDBFactory(),
    name = crypto.randomUUID();
  const storage =
    options.storage ??
    (options.idb
      ? (await openIndexedDbStorage({ name, factory }))._unsafeUnwrap()
      : createMemoryStorage());
  const data = new Map<string, string>();
  const workspace = createWorkspace({
    worldId: "review-world",
    connection: createStorageConnection(storage, () => okAsync(storage)),
    readOnly: options.reader ?? false,
    tabStore: {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => {
        data.set(key, value);
      },
    },
  });
  const services = await createAppServices({
    workspace,
    keyValue: { getItem: () => null, setItem: () => {} },
    layerSource: createLayerSource(),
    environment: {
      role: options.reader ? "reader" : "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: "Review world",
    },
    history: { active: "main", name: "Prime", tabs: "main" },
  });
  const view = document.createElement("div");
  document.body.append(view);
  const root = createRoot(view);
  const router = createAppRouter(
    workspace,
    createMemoryHistory({ initialEntries: [options.path ?? "/overview"] }),
  );
  cleanups.push(() => {
    act(() => root.unmount());
    view.remove();
  });
  await act(async () => {
    root.render(
      <StrictMode>
        <AppProviders services={services}>
          <RouterProvider router={router} />
        </AppProviders>
      </StrictMode>,
    );
    await router.load();
  });
  await until(() => !services.reviews.inventory.get().loading);
  return { services, workspace, storage, view, root, router };
}

const dock = (view: ParentNode) => view.querySelector(".review-dock");
const text = (node: ParentNode | null | undefined) => node?.textContent ?? "";
const menuItem = async (label: string) => {
  const item = [...document.querySelectorAll<HTMLElement>(".menu-item")].find(
    (each) => each.textContent === label,
  );
  if (!item) throw Error(`Missing in the menu: ${label}`);
  await act(async () => item.click());
};
const menuLabels = () =>
  [...document.querySelectorAll(".menu-item")].map((each) => each.textContent);
/** Opens the review that waits from where the writer is: Home's row, or the
 * menu of the Scratchpad's Process button. */
async function openReview(f: Awaited<ReturnType<typeof render>>) {
  if (f.router.state.location.pathname === "/scratchpad") {
    await until(() => f.view.querySelector(".scratchpad-tool") !== null);
    await click(f.view, "Process, changes are waiting");
    await menuItem("Review the changes waiting");
  } else {
    await until(() => f.view.querySelector(HOME_ROW) !== null);
    await act(async () =>
      f.view.querySelector<HTMLAnchorElement>(HOME_ROW)?.click(),
    );
  }
  await until(() => f.view.querySelector(".review-row") !== null);
}
const HOME_ROW = "[aria-label='Ideas to look over'] a";
const add = (view: ParentNode) => {
  const found = view.querySelector<HTMLButtonElement>(".review-foot .button");
  if (!found) throw Error("Nothing to add with");
  return found;
};
async function decline(view: ParentNode) {
  await click(view, "Review actions");
  await menuItem("Decline");
}
const row = (view: ParentNode, name: string) => {
  const found = [...view.querySelectorAll(".review-row")].find((each) =>
    text(each).startsWith(name),
  );
  if (!found) throw Error(`No row: ${name}`);
  return found;
};

test("Home's row opens the review beside the Scratchpad: names and words, never an ID or a Before for what is new", async () => {
  const storage = createMemoryStorage();
  await seedChoices(storage);
  const f = await render({ storage });
  expect(f.services.models.agent.get()).toBeNull();
  const home = f.view.querySelector("[aria-label='Ideas to look over']");
  expect(text(home)).toContain("2 new records and 2 changes");
  expect(text(home)).toContain("From “Two Keepers”");
  expect(text(home)).not.toContain("choices");
  expect(home?.querySelector("button")).toBeNull();
  await openReview(f);
  expect(f.router.state.location.pathname).toBe("/scratchpad");
  expect(document.activeElement?.textContent).toBe("From your ideas");
  const column = dock(f.view);
  expect([...(column?.querySelectorAll("h3") ?? [])].map(text)).toEqual([
    "People and groups",
    "Memberships",
  ]);
  for (const jargon of ["actor", "keeper/", "card", "Create", "Requires"])
    expect(text(column)).not.toContain(jargon);
  const guild = row(f.view, "Guild");
  expect(text(guild)).toBe("Guild");
  expect(guild.querySelector(".text-comparison")).toBeNull();
  expect(text(row(f.view, "Keeper belongs to"))).toBe(
    "Keeper belongs to Guild",
  );
  const [cleared, written] = [
    ...f.view.querySelectorAll(".review-row:has(.text-comparison)"),
  ];
  expect(
    [...(written?.querySelectorAll(".comparison-label") ?? [])].map(text),
  ).toEqual(["Notes before", "Notes after"]);
  expect(text(written?.querySelector("[aria-label='Notes after']"))).toBe(
    "Keeps  the ledger.\nReturns tomorrow.",
  );
  expect(written?.querySelector("ins")).not.toBeNull();
  expect(cleared?.querySelector("del")).not.toBeNull();
  // One that exists can be opened. One that doesn't yet can't.
  expect(written?.querySelector("a")).not.toBeNull();
  expect(guild.querySelector("a")).toBeNull();
  expect(preventSwitch(f.services)).toContain("Close the story review");
});

test("the column closes with Escape, gives focus back, and says it was added with Undo", async () => {
  const storage = createMemoryStorage();
  await seedChoices(storage);
  const f = await render({ storage, path: "/scratchpad" });
  await openReview(f);
  await act(async () =>
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  expect(dock(f.view)).toBeNull();
  expect(document.activeElement).toBe(
    button(f.view, "Process, changes are waiting"),
  );
  expect(f.services.reviewWork.open.pending()).toBe(false);
  await openReview(f);
  expect(text(add(f.view))).toBe("Add 4 to the world");
  await act(async () => {
    add(f.view).focus();
    add(f.view).click();
  });
  await until(() => f.view.querySelector(".run-change") !== null);
  expect(text(dock(f.view))).toContain("Added to the world.");
  expect(document.activeElement).toBe(f.view.querySelector(".review-outcome"));
  expect(f.view.querySelector(".review-foot")).toBeNull();
  expect(f.view.querySelector("[aria-label^='Leave out']")).toBeNull();
  // Decided, it holds up nothing.
  expect(preventSwitch(f.services)).toBeNull();
  expect(f.view.querySelector(".waiting-dot")).toBeNull();
  const story = async () => (await loadStory(storage))._unsafeUnwrap();
  expect((await story()).memberships[0]?.member).toBe("keeper/2");
  await until(() => row(f.view, "Guild").querySelector("a") !== null);
  await click(f.view, "Undo");
  await until(() => text(dock(f.view)).includes("Taken back out"));
  expect((await story()).memberships).toHaveLength(0);
  expect((await story()).actors.map(({ name }) => name)).toEqual([
    "Keeper",
    "Keeper",
  ]);
  await until(() => row(f.view, "Guild").querySelector("a") === null);
  await click(f.view, "Redo");
  await until(() => text(dock(f.view)).includes("Added to the world."));
  expect((await story()).memberships).toHaveLength(1);
});

test("a name opens its record, and coming back finds the column as it was, without taking focus", async () => {
  const storage = createMemoryStorage();
  await seedChoices(storage);
  const f = await render({ storage, path: "/scratchpad" });
  await openReview(f);
  await click(f.view, "Leave out Guild");
  await act(async () =>
    f.view
      .querySelector<HTMLAnchorElement>(".review-row:has(.text-comparison) a")
      ?.click(),
  );
  await until(() => f.router.state.location.pathname === "/world");
  expect(dock(f.view)).toBeNull();
  expect(preventSwitch(f.services)).toBeNull();
  await act(async () => f.router.navigate({ to: "/scratchpad" }));
  await until(() => f.view.querySelector(".review-row") !== null);
  expect(text(add(f.view))).toBe("Add 2 to the world");
  expect(dock(f.view)?.contains(document.activeElement)).toBe(false);
});

test("leaving a record out takes what needs it along, says which it needs, and adds only the rest", async () => {
  const storage = createMemoryStorage();
  await seedChoices(storage);
  const f = await render({ storage, path: "/scratchpad" });
  await openReview(f);
  const out = button(f.view, "Leave out Guild");
  await act(async () => {
    out.focus();
    out.click();
  });
  // The same button puts it back, so focus stays where it was.
  expect(document.activeElement).toBe(button(f.view, "Put back Guild"));
  const card = row(f.view, "Keeper belongs to");
  expect(card.getAttribute("data-out")).toBe("true");
  expect(text(card)).toContain("Left out: it needs Guild");
  expect(card.querySelector("button")).toBeNull();
  expect(text(add(f.view))).toBe("Add 2 to the world");
  await click(f.view, "Put back Guild");
  expect(text(add(f.view))).toBe("Add 4 to the world");
  await click(f.view, "Leave out Guild");
  await act(async () => add(f.view).click());
  await until(() => f.view.querySelector(".run-change") !== null);
  const story = (await loadStory(storage))._unsafeUnwrap();
  expect(story.actors).toHaveLength(2);
  expect(story.memberships).toHaveLength(0);
  expect(story.actors.map(({ notes }) => notes)).toEqual([
    "",
    "Keeps  the ledger.\nReturns tomorrow.",
  ]);
  // What was left out is not kept anywhere to come back to.
  expect(text(dock(f.view))).not.toContain("Guild");
  expect(f.services.reviews.leftOut.get().size).toBe(0);
});

test("with everything left out there is nothing to add", async () => {
  const storage = createMemoryStorage();
  await seedReview(storage);
  const f = await render({ storage, path: "/scratchpad" });
  await openReview(f);
  await click(f.view, "Leave out Ada");
  expect(add(f.view).getAttribute("aria-disabled")).toBe("true");
  await act(async () => add(f.view).click());
  expect((await loadProposal(storage, "review"))._unsafeUnwrap().state).toBe(
    "pending",
  );
});

test("a fact names what it is about, down to an answer within its question", async () => {
  const f = await render();
  const { bible, reviews } = f.services;
  const questionId = "light/1";
  await act(async () => {
    for (const command of [
      {
        type: "addOpenQuestion",
        id: questionId,
        question: "Who lit the beacon?",
        about: [],
        conflict: false,
      },
      {
        type: "addCandidate",
        questionId,
        id: "one",
        answer: "The night watch",
        touches: [],
      },
      { type: "addReaderQuestion", id: "reader", question: "Is anyone alive?" },
      { type: "addCount", id: "boats", label: "Boats left", notes: "" },
      { type: "addEvent", id: "fire", label: "Harbor Fire", summary: "" },
      {
        type: "addFact",
        id: "f",
        text: "A light",
        about: [
          { kind: "candidate", questionId, id: "one" },
          { kind: "openQuestion", id: questionId },
          { kind: "readerQuestion", id: "reader" },
          { kind: "count", id: "boats" },
          { kind: "event", id: "fire" },
        ],
      },
    ] satisfies Parameters<typeof bible.execute>[0][]) {
      (await bible.execute(command))._unsafeUnwrap();
    }
    let step = 0;
    const staged = await reviews.stage(
      {
        binding: { profile: reviewProfile },
        complete: () => {
          const toolCalls =
            step++ === 0
              ? [
                  reviewCall("updateFact", { id: "f", text: "A beacon" }),
                  reviewCall("addEvent", {
                    id: "dawn",
                    label: "Coronation Dawn",
                    summary: "",
                  }),
                ]
              : [];
          return okAsync({
            text: "",
            toolCalls,
            logprobs: null,
            model: null,
            finishReason: toolCalls.length ? "tool_calls" : "stop",
          });
        },
      },
      { id: "events", source: { kind: "test", text: "The watch" } },
    );
    expect(staged._unsafeUnwrap().state).toBe("pending");
  });
  await openReview(f);
  expect(text(row(f.view, "Coronation Dawn"))).toBe("Coronation Dawn");
  const fact = f.view.querySelector(".review-row:has(.text-comparison)");
  expect(text(fact?.querySelector("del"))).toBe("light");
  expect(text(fact?.querySelector("ins"))).toBe("beacon");
  expect(text([...(fact?.querySelectorAll(".review-note") ?? [])].at(-1))).toBe(
    "About The night watch, Who lit the beacon?, Is anyone alive?, Boats left, Harbor Fire",
  );
  expect(text(fact)).not.toContain("light/1");
});

test("a review that is no longer valid says how to recover instead of taking a stale press", async () => {
  const storage = createMemoryStorage();
  await seedReview(storage);
  const f = await render({ storage, path: "/scratchpad" });
  await openReview(f);
  await act(async () => f.services.reviews.invalidate());
  expect(text(f.view.querySelector(".review-dock [role=alert]"))).toContain(
    "reopen",
  );
  expect(f.view.querySelector(".review-foot")).toBeNull();
  await click(f.view, "Close review");
  await openReview(f);
  expect(text(add(f.view))).toBe("Add 1 to the world");
  expect((await loadProposal(storage, "review"))._unsafeUnwrap().state).toBe(
    "pending",
  );
});

for (const width of [320, 860, 1600])
  test(`declining is in the menu, closes the column and says so at ${width}px`, async () => {
    const storage = createMemoryStorage();
    await seedReview(storage);
    const happy = window as unknown as {
      happyDOM: { setViewport(size: { width: number; height: number }): void };
    };
    happy.happyDOM.setViewport({ width, height: 900 });
    cleanups.push(() =>
      happy.happyDOM.setViewport({ width: 1024, height: 900 }),
    );
    const f = await render({ storage, path: "/scratchpad" });
    await openReview(f);
    await decline(f.view);
    await until(() => dock(f.view) === null);
    expect(text(f.view.querySelector(".scratchpad-foot"))).toContain(
      "Declined. Nothing was added to the world.",
    );
    expect(document.activeElement).toBe(button(f.view, "Process"));
    expect((await loadStory(storage))._unsafeUnwrap().actors).toHaveLength(0);
    await act(async () => f.router.navigate({ to: "/overview" }));
    expect(f.view.querySelector(HOME_ROW)).toBeNull();
  });

test("What was sent shows the chosen text, and Escape closes only that", async () => {
  const storage = createMemoryStorage();
  await seedReview(storage);
  const f = await render({ storage, path: "/scratchpad" });
  await openReview(f);
  await click(f.view, "Review actions");
  await menuItem("What was sent");
  const dialog = document.querySelector<HTMLDialogElement>("dialog[open]");
  expect(text(dialog?.querySelector("blockquote"))).toBe("Chosen idea only");
  expect(text(dialog)).toContain("fixture");
  await act(async () =>
    dialog?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  expect(document.querySelector("dialog[open]")).toBeNull();
  expect(dock(f.view)).not.toBeNull();
});

test("readers look the review over but get no way to decide", async () => {
  const storage = createMemoryStorage();
  await seedReview(storage);
  const f = await render({ storage, reader: true, path: "/scratchpad" });
  await openReview(f);
  expect(text(row(f.view, "Ada"))).toBe("Ada");
  expect(f.view.querySelector(".review-foot")).toBeNull();
  expect(f.view.querySelector("[aria-label^='Leave out']")).toBeNull();
  await click(f.view, "Review actions");
  expect(menuLabels()).toEqual(["What was sent"]);
  const handle = f.services.reviews.open("review");
  await handle.ready;
  expect((await handle.accept()).isErr()).toBe(true);
  handle.close();
});

test("a saved review this version can't read hides no other", async () => {
  const storage = createMemoryStorage();
  const p = await seedReview(storage);
  (
    await storage.agentRecords.save({
      ...proposalRecord(p),
      id: "bad/proposal",
      sessionId: "bad",
      data: {
        ...(proposalRecord(p).data as Record<
          string,
          import("~/storage/types").JsonValue
        >),
        version: 3,
        id: "bad",
      },
    })
  )._unsafeUnwrap();
  const f = await render({ storage });
  expect(text(f.view)).toContain("One saved review can’t be read");
  await openReview(f);
  expect(text(row(f.view, "Ada"))).toBe("Ada");
});

test("a record changed since refuses the set by name, until what it is part of is left out", async () => {
  const storage = createMemoryStorage();
  await seedChoices(storage);
  const f = await render({ storage, path: "/scratchpad" });
  await openReview(f);
  await act(async () => {
    (
      await f.services.bible.execute({
        type: "updateActor",
        id: "keeper/1",
        notes: "New writer notes",
      })
    )._unsafeUnwrap();
  });
  await act(async () => {
    add(f.view).focus();
    add(f.view).click();
  });
  const alert = () => f.view.querySelector(".review-dock [role=alert]");
  await until(() => alert() !== null);
  expect(text(alert())).toContain(
    "“Keeper” has changed in the world since this was proposed, so nothing was added.",
  );
  expect(document.activeElement).toBe(f.view.querySelector(".review-outcome"));
  const story = async () => (await loadStory(storage))._unsafeUnwrap();
  expect((await story()).memberships).toHaveLength(0);
  // The first Keeper's row is the one with its notes cleared.
  await act(async () =>
    f.view
      .querySelector<HTMLButtonElement>(
        ".review-row:has(.text-comparison) .review-line > button",
      )
      ?.click(),
  );
  await act(async () => add(f.view).click());
  await until(() => f.view.querySelector(".run-change") !== null);
  expect((await story()).memberships).toHaveLength(1);
  expect((await story()).actors.find((a) => a.id === "keeper/1")?.notes).toBe(
    "New writer notes",
  );
});

for (const choice of ["Add", "Decline"])
  test(`a held ${choice} keeps both departure guards after closing the column`, async () => {
    const storage = createMemoryStorage();
    await seedReview(storage);
    const f = await render({ storage, path: "/scratchpad" });
    await openReview(f);
    const gate = deferred(),
      started = deferred();
    const blocking = transactStory(f.services.bible.storage, (story) => {
      started.resolve();
      return ResultAsync.fromSafePromise(gate.promise).map(() => ({
        story,
        alongside: [],
        value: null,
      }));
    });
    await started.promise;
    if (choice === "Add") {
      await act(async () => add(f.view).click());
      expect(text(add(f.view))).toBe("Adding…");
    } else await decline(f.view);
    expect(preventSwitch(f.services)).toContain("still running");
    await click(f.view, "Close review");
    expect(f.services.reviewWork.open.pending()).toBe(false);
    expect(inFlightWork(f.services)).toContain("still running");
    let left = false;
    await act(async () => {
      expect(
        await f.services.appUpdate.leave(() => {
          left = true;
          return true;
        }),
      ).toBe(false);
    });
    expect(left).toBe(false);
    await act(async () => {
      gate.resolve();
      await blocking;
    });
    await until(() => !f.services.reviewWork.operations.pending());
    expect((await loadProposal(storage, "review"))._unsafeUnwrap().state).toBe(
      "pending",
    );
    expect(preventSwitch(f.services)).toBeNull();
  });

for (const timing of ["before", "during"] as const)
  test(`live review blocks Versions ${timing} flush and close permits handoff`, async () => {
    const f = await render({ idb: true, path: "/scratchpad" });
    await seedReview(f.services.bible.storage);
    await act(async () => f.services.reviews.refresh());
    (
      await f.services.bible.storage.versions.create({
        id: "other",
        name: "Other",
        from: { version: "main" },
      })
    )._unsafeUnwrap();
    await click(f.view, "Worldlines, Prime");
    await until(() =>
      Boolean(document.querySelector(".versions-dialog .versions-body")),
    );
    const dialog =
      document.querySelector<HTMLDialogElement>(".versions-dialog");
    if (!dialog) throw Error("missing dialog");
    await click(dialog, "Other");
    await until(() => !dialog.querySelector("progress"));
    await click(dialog, "Switch to this worldline");
    const replace = spyOn(location, "replace").mockImplementation(() => {});
    cleanups.push(() => replace.mockRestore());
    const original = f.workspace.flushAll.bind(f.workspace);
    const flush = spyOn(f.workspace, "flushAll").mockImplementation(
      async () => {
        await original();
        if (timing === "during") f.services.reviews.show("review");
      },
    );
    cleanups.push(() => flush.mockRestore());
    if (timing === "before")
      await act(async () => f.services.reviews.show("review"));
    await click(dialog, "Switch");
    await until(() => !dialog.querySelector("progress"));
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
      "Close the story review",
    );
    expect(replace).toHaveBeenCalledTimes(0);
    expect(flush).toHaveBeenCalledTimes(timing === "before" ? 0 : 1);
    flush.mockRestore();
    await click(f.view, "Close review");
    await click(dialog, "Switch");
    await until(() => !dialog.querySelector("progress"));
    expect(replace).toHaveBeenCalledTimes(1);
  });

test("a failed attempt is listed nowhere, and an empty app shows no reviews", async () => {
  const storage = createMemoryStorage();
  const failed = await createProposalService({
    storage,
    binding: { profile: reviewProfile },
    complete: () =>
      errAsync({
        kind: "network",
        message: "offline",
        url: "https://example.invalid",
        cause: null,
      }),
  }).stage({ id: "failed", source: { kind: "test", text: "Chosen" } });
  expect(failed._unsafeUnwrap().state).toBe("failed");
  const f = await render({ storage });
  expect(f.services.reviews.inventory.get().proposals).toHaveLength(1);
  expect(f.view.querySelector("[aria-label='Ideas to look over']")).toBeNull();
  await act(async () => f.router.navigate({ to: "/scratchpad" }));
  expect(f.view.querySelector(".waiting-dot")).toBeNull();
  const empty = await render();
  expect(empty.services.reviews.inventory.get().proposals).toHaveLength(0);
  const gate = deferred();
  const records = empty.services.bible.storage.agentRecords;
  const list = records.list.bind(records);
  const pending = spyOn(records, "list").mockImplementation(() =>
    ResultAsync.fromSafePromise(gate.promise).andThen(list),
  );
  let read: Promise<void> | undefined;
  try {
    await act(async () => {
      read = empty.services.reviews.refresh();
    });
    expect(empty.services.reviews.inventory.get().loading).toBe(true);
    expect(
      empty.view.querySelector("[aria-label='Ideas to look over']"),
    ).toBeNull();
  } finally {
    gate.resolve();
    await act(async () => await read);
    pending.mockRestore();
  }
});

test("failed local decision keeps its review and supports an offline retry with focus", async () => {
  const base = createMemoryStorage();
  await seedReview(base);
  let fail = false;
  const storage: StorageAdapter = {
    ...base,
    // This fixture reconnects to the same memory data after a failed write.
    close: () => {},
    batch: (writes) =>
      fail &&
      writes.some(
        (w) => w.kind === "saveAgentRecord" && w.record.kind === "proposal",
      )
        ? errAsync({
            kind: "failure",
            operation: "save",
            collection: "agentRecords",
            message: "disk full",
            cause: null,
          })
        : base.batch(writes),
  };
  const f = await render({ storage, path: "/scratchpad" });
  await openReview(f);
  fail = true;
  await act(async () => {
    add(f.view).focus();
    add(f.view).click();
  });
  const alert = () => f.view.querySelector(".review-dock [role=alert]");
  await until(() => alert() !== null);
  expect(text(alert())).toContain("This may not be saved.");
  expect(document.activeElement).toBe(f.view.querySelector(".review-outcome"));
  expect((await loadProposal(base, "review"))._unsafeUnwrap().state).toBe(
    "pending",
  );
  expect((await loadStory(base))._unsafeUnwrap().actors).toHaveLength(0);
  fail = false;
  await act(async () => add(f.view).click());
  await until(() => text(dock(f.view)).includes("Added to the world."));
  expect((await loadStory(base))._unsafeUnwrap().actors).toHaveLength(1);
});

for (const timing of ["before", "during"] as const)
  test(`world departure refuses a live review ${timing} flush, and unmount invalidates its callback`, async () => {
    const storage = createMemoryStorage();
    await seedReview(storage);
    const f = await render({ storage });
    let handle: ReturnType<typeof f.services.reviews.open> | undefined;
    const open = () => {
      handle = f.services.reviews.open("review");
    };
    let flushes = 0,
      left = false;
    f.services.appUpdate.setPersistence({
      flush: async () => {
        flushes++;
        if (timing === "during") {
          open();
          await handle?.ready;
        }
      },
      hasUnsavedChanges: () => false,
    });
    if (timing === "before") open();
    await act(async () => {
      expect(
        await f.services.appUpdate.leave(() => {
          left = true;
          return true;
        }),
      ).toBe(false);
    });
    expect(left).toBe(false);
    expect(flushes).toBe(timing === "before" ? 0 : 1);
    expect(f.services.appUpdate.state.get().blockedReason).toContain(
      "Close the story review",
    );
    if (!handle) throw Error("missing review");
    await handle.ready;
    expect(handle.state.get().busy).toBeNull();
    if (timing === "during")
      expect(handle.state.get().message).toContain("reopen");
    handle.close();
    const stale = handle.accept;
    const newerWorld = await render();
    expect(newerWorld.services.reviews.inventory.get().proposals).toHaveLength(
      0,
    );
    await act(async () => f.root.unmount());
    expect((await stale()).isErr()).toBe(true);
    expect((await loadProposal(storage, "review"))._unsafeUnwrap().state).toBe(
      "pending",
    );
  });
