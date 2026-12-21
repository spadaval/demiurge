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
import { draft, Repository } from "~/history/repository";
import { openIndexedDbStorage, openRevisionStorage } from "~/storage/indexeddb";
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
    (b) => b.textContent?.trim() === text,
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
    width?: number;
  } = {},
) {
  const factory = new IDBFactory(),
    name = crypto.randomUUID();
  const storage =
    options.storage ??
    (options.idb
      ? (await openIndexedDbStorage({ name, factory }))._unsafeUnwrap()
      : createMemoryStorage());
  const store = options.idb
    ? (
        await openRevisionStorage({ name, factory, create: false })
      )._unsafeUnwrap()
    : undefined;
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
    ...(store ? { history: { store, active: "main", name: "Main" } } : {}),
  });
  const view = document.createElement("div");
  document.body.append(view);
  const root = createRoot(view);
  const router = createAppRouter(
    workspace,
    createMemoryHistory({ initialEntries: [options.path ?? "/overview"] }),
  );
  const original = HTMLElement.prototype.getBoundingClientRect;
  HTMLElement.prototype.getBoundingClientRect = function () {
    const rect = original.call(this);
    return this.classList.contains("panes")
      ? ({
          ...rect,
          toJSON: () => ({}),
          width: options.width ?? 1600,
          right: options.width ?? 1600,
        } as DOMRect)
      : rect;
  };
  cleanups.push(() => {
    act(() => root.unmount());
    view.remove();
    HTMLElement.prototype.getBoundingClientRect = original;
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
  return { services, workspace, storage, view, root, router, store };
}

test("saved review opens offline, focuses the heading, shows exact relationships and clears, and reopens after reload", async () => {
  const storage = createMemoryStorage();
  await seedChoices(storage);
  const f = await render({ storage });
  expect(f.services.models.agent.get()).toBeNull();
  await click(f.view, "Open review");
  await until(() => Boolean(f.view.querySelector(".review-effects")));
  expect(document.activeElement?.textContent).toBe("Review story changes");
  const effects = f.view.querySelector(".review-effects");
  expect(effects?.textContent).toContain("Keeper (actor: keeper/2)");
  expect(effects?.textContent).toContain("Empty text (cleared)");
  expect(effects?.textContent).toContain(
    "Keeps  the ledger.\nReturns tomorrow.",
  );
  const compared = [
    ...f.view.querySelectorAll('.comparison-text[aria-label="After"]'),
  ];
  const ledger = compared.find(
    (side) => side.textContent === "Keeps  the ledger.\nReturns tomorrow.",
  );
  expect(ledger?.querySelector("ins")).not.toBeNull();
  expect(f.view.querySelector(".review-effects del")).not.toBeNull();
  expect(
    f.view.querySelector(
      '.review-text-field .comparison-text[aria-label="Before"]',
    )?.textContent,
  ).toBe("Keeps the light.");
  const updates = [...f.view.querySelectorAll(".review-effects > li")].filter(
    (row) => row.querySelector("h4")?.textContent?.startsWith("Update"),
  );
  const created = [...f.view.querySelectorAll(".review-effects > li")].find(
    (row) => row.querySelector("h4")?.textContent === "Create actor: Guild",
  );
  expect(created).toBeDefined();
  expect(created?.textContent).toContain("Empty text");
  expect(created?.textContent).not.toContain("(cleared)");
  const notes = [...(created?.querySelectorAll(".review-field") ?? [])].find(
    (row) => row.querySelector("dt")?.textContent === "Notes",
  );
  expect(notes?.textContent).not.toContain("No text changes.");
  expect(
    [...(notes?.querySelectorAll(".review-value") ?? [])].map(
      (v) => v.textContent,
    ),
  ).toEqual(["Not set", "Empty text"]);
  expect(updates).toHaveLength(2);
  for (const row of updates)
    expect(
      [...row.querySelectorAll(".review-field > dt")].map((e) => e.textContent),
    ).toEqual(["Notes"]);
  expect(f.view.textContent).toContain("Requires steps");
  expect(preventSwitch(f.services)).toContain("Close the story review");
  const section = f.view.querySelector(".story-review");
  await act(async () =>
    section?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  expect(document.activeElement?.textContent).toBe("Open review");
  expect(f.services.reviewWork.open.pending()).toBe(false);
  await click(f.view, "Open review");
  await until(() => Boolean(f.view.querySelector(".review-effects")));
  await click(f.view, "Accept all changes");
  expect(
    f.view.querySelector(".story-review [role=alert]")?.textContent,
  ).toBeUndefined();
  await until(() => Boolean(f.view.textContent?.includes("Already applied")));
  expect(document.activeElement?.getAttribute("role")).toBe("status");
  const story = (await loadStory(storage))._unsafeUnwrap();
  expect(story.memberships[0]?.member).toBe("keeper/2");
  await act(async () => f.root.unmount());
  f.view.remove();
  const copy = createMemoryStorage();
  (await copy.restore((await storage.dump())._unsafeUnwrap()))._unsafeUnwrap();
  const again = await render({ storage: copy, path: "/scratchpad" });
  await click(again.view, "Open review");
  await until(() =>
    Boolean(again.view.textContent?.includes("Already applied")),
  );
  expect(again.view.querySelector(".story-review .review-actions")).toBeNull();
});

test("text-only fact changes retain named subjects, including the exact answer within its question", async () => {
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
  await click(f.view, "Open review");
  await until(() => Boolean(f.view.querySelector(".review-effects")));
  const effects = f.view.querySelector(".review-effects");
  expect(effects?.textContent).toContain("Create event: Coronation Dawn");
  const fact = [...(effects?.children ?? [])].find((row) =>
    row.querySelector("h4")?.textContent?.startsWith("Update fact"),
  );
  const related = fact?.querySelector(".review-related")?.textContent;
  expect(fact?.querySelector("del")?.textContent).toBe("light");
  expect(fact?.querySelector("ins")?.textContent).toBe("beacon");
  for (const text of [
    "Who lit the beacon?",
    "The night watch",
    "light/1",
    "one",
    "Is anyone alive?",
    "Boats left",
    "Harbor Fire",
  ])
    expect(related).toContain(text);
  expect(fact?.querySelector(".review-fields")?.textContent).not.toContain(
    "About",
  );
});

test("invalidated open controls show how to recover instead of accepting stale clicks", async () => {
  const storage = createMemoryStorage();
  await seedReview(storage);
  const f = await render({ storage });
  await click(f.view, "Open review");
  await until(() => Boolean(f.view.querySelector(".review-actions")));
  await act(async () => f.services.reviews.invalidate());
  expect(
    f.view.querySelector(".story-review [role=alert]")?.textContent,
  ).toContain("reopen");
  expect(f.view.querySelector(".review-actions")).toBeNull();
  await click(f.view, "Close review");
  await click(f.view, "Open review");
  await until(() => Boolean(f.view.querySelector(".review-actions")));
  expect((await loadProposal(storage, "review"))._unsafeUnwrap().state).toBe(
    "pending",
  );
});

test("Scratchpad reviews stay in the writing column in both panes", async () => {
  const storage = createMemoryStorage();
  await seedReview(storage);
  const f = await render({ storage, path: "/scratchpad", width: 1600 });
  await click(f.view, "Open review");
  await until(() => Boolean(f.view.querySelector(".review-effects")));
  await act(async () => f.workspace.commands.splitRight());
  await until(() => f.view.querySelectorAll(".saved-reviews").length === 2);
  const panes = f.view.querySelectorAll(".pane");
  expect(panes).toHaveLength(2);
  for (const pane of panes) {
    // A direct child of .sheet auto-flows into the narrow margin on desktop.
    expect(pane.querySelector(".sheet-head .saved-reviews")).not.toBeNull();
    expect(pane.querySelector(".sheet > .article-prose")).not.toBeNull();
  }
});

for (const [action, outcome] of [
  ["Accept all changes", "Already applied"],
  ["Decline changes", "Declined. No changes"],
] as const)
  test(`${action} settles the same review in both panes without moving focus`, async () => {
    const storage = createMemoryStorage();
    await seedReview(storage);
    const f = await render({ storage, width: 1600 });
    await act(async () => f.workspace.commands.splitRight());
    const [left, right] = f.view.querySelectorAll<HTMLElement>(".pane");
    if (!left || !right) throw Error("Missing split panes");
    await click(left, "Open review");
    await click(right, "Open review");
    await until(() => f.view.querySelectorAll(".review-actions").length === 2);
    await click(right, action);
    await until(() => right.querySelector(".review-outcome") !== null);
    for (const pane of [left, right]) {
      expect(pane.querySelector(".review-state")?.textContent).toContain(
        outcome,
      );
      expect(pane.querySelector(".review-actions")).toBeNull();
    }
    expect(document.activeElement).toBe(right.querySelector(".review-outcome"));
    expect(f.services.reviewWork.open.pending()).toBe(true);
  });

for (const width of [320, 860, 1600])
  test(`reviews remain usable with keyboard controls and split panes at ${width}px`, async () => {
    const storage = createMemoryStorage();
    await seedReview(storage);
    const happy = window as unknown as {
      happyDOM: { setViewport(size: { width: number; height: number }): void };
    };
    happy.happyDOM.setViewport({ width, height: 900 });
    cleanups.push(() =>
      happy.happyDOM.setViewport({ width: 1024, height: 900 }),
    );
    const f = await render({ storage, width });
    await click(f.view, "Open review");
    await until(() => Boolean(f.view.querySelector(".review-actions")));
    button(f.view, "Accept all changes").focus();
    expect(document.activeElement).toBe(button(f.view, "Accept all changes"));
    await act(async () => f.workspace.commands.splitRight());
    const panes = f.view.querySelectorAll(".pane");
    expect(panes).toHaveLength(width <= 860 ? 1 : 2);
    if (width > 860) {
      await click(panes[1] ?? f.view, "Open review");
      await until(() => f.view.querySelectorAll(".story-review").length === 2);
      await click(panes[0] ?? f.view, "Close review");
      expect(f.services.reviewWork.open.pending()).toBe(true);
      await click(panes[1] ?? f.view, "Decline changes");
      await until(() =>
        Boolean(panes[1]?.textContent?.includes("Declined. No changes")),
      );
      await click(panes[0] ?? f.view, "Open review");
      await until(() =>
        Boolean(panes[0]?.textContent?.includes("Declined. No changes")),
      );
    } else {
      await click(f.view, "Open review");
      await until(() => Boolean(f.view.querySelector(".review-actions")));
      await click(f.view, "Decline changes");
      await until(() =>
        Boolean(f.view.textContent?.includes("Declined. No changes")),
      );
    }
    expect((await loadStory(storage))._unsafeUnwrap().actors).toHaveLength(0);
  });

test("readers inspect proposals but get no decision controls", async () => {
  const storage = createMemoryStorage();
  await seedReview(storage);
  const f = await render({ storage, reader: true });
  await click(f.view, "Open review");
  await until(() => Boolean(f.view.querySelector(".review-effects")));
  expect(f.view.textContent).toContain(
    "Decide in the tab that holds this world",
  );
  expect(f.view.querySelector(".review-actions")).toBeNull();
  const handle = f.services.reviews.open("review");
  await handle.ready;
  expect((await handle.accept()).isErr()).toBe(true);
  handle.close();
});

test("an unavailable imported review does not hide valid siblings", async () => {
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
        version: 2,
        id: "bad",
      },
    })
  )._unsafeUnwrap();
  const f = await render({ storage });
  expect(f.view.textContent).toContain("Unavailable review");
  await click(f.view, "Open review");
  await until(() => Boolean(f.view.querySelector(".review-effects")));
  expect(f.view.textContent).toContain("Ada");
});

test("stale story fields refuse acceptance and closing then reopening does not retarget them", async () => {
  const storage = createMemoryStorage();
  await seedChoices(storage);
  const f = await render({ storage });
  await click(f.view, "Open review");
  await until(() => Boolean(f.view.querySelector(".review-effects")));
  await act(async () => {
    (
      await f.services.bible.execute({
        type: "updateActor",
        id: "keeper/1",
        notes: "New writer notes",
      })
    )._unsafeUnwrap();
  });
  await click(f.view, "Accept all changes");
  await until(() =>
    Boolean(f.view.querySelector(".story-review [role=alert]")),
  );
  expect(f.view.textContent).toContain("Decision refused");
  expect(document.activeElement?.getAttribute("role")).toBe("alert");
  expect((await loadStory(storage))._unsafeUnwrap().memberships).toHaveLength(
    0,
  );
  await click(f.view, "Close review");
  await click(f.view, "Open review");
  await until(() => Boolean(f.view.querySelector(".review-effects")));
  await click(f.view, "Decline changes");
  await until(() =>
    Boolean(f.view.textContent?.includes("Declined. No changes")),
  );
  expect(
    (await loadStory(storage))
      ._unsafeUnwrap()
      .actors.find((a) => a.id === "keeper/1")?.notes,
  ).toBe("New writer notes");
});

for (const choice of ["Accept all changes", "Decline changes"])
  test(`held ${choice} keeps both departure guards after closing controls`, async () => {
    const storage = createMemoryStorage();
    await seedReview(storage);
    const f = await render({ storage });
    await click(f.view, "Open review");
    await until(() => Boolean(f.view.querySelector(".review-actions")));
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
    await click(f.view, choice);
    expect(f.view.textContent).toContain(
      choice === "Accept all changes" ? "Applying…" : "Declining…",
    );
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
    const f = await render({ idb: true });
    await seedReview(f.services.bible.storage);
    await act(async () => f.services.reviews.refresh());
    if (!f.store) throw Error("missing history");
    const repo = new Repository(f.store, f.services.bible.storage, f.workspace);
    const first = (await repo.checkpoint())._unsafeUnwrap();
    (
      await repo.change(first, {
        kind: "fork",
        name: "Other",
        from: draft(first.catalog).head,
      })
    )._unsafeUnwrap();
    await click(f.view, "Versions Main");
    await until(() =>
      Boolean(document.querySelector(".history-dialog .history-body")),
    );
    const dialog = document.querySelector<HTMLDialogElement>(".history-dialog");
    if (!dialog) throw Error("missing dialog");
    await click(dialog, "Other");
    await until(() => !dialog.querySelector("progress"));
    await click(dialog, "Switch version");
    const replace = spyOn(location, "replace").mockImplementation(() => {});
    cleanups.push(() => replace.mockRestore());
    const original = f.workspace.flushAll.bind(f.workspace);
    const flush = spyOn(f.workspace, "flushAll").mockImplementation(
      async () => {
        await original();
        if (timing === "during") button(f.view, "Open review").click();
      },
    );
    cleanups.push(() => flush.mockRestore());
    if (timing === "before") await click(f.view, "Open review");
    await click(dialog, "Continue");
    await until(() => !dialog.querySelector("progress"));
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
      "Close the story review",
    );
    expect(replace).toHaveBeenCalledTimes(0);
    expect(flush).toHaveBeenCalledTimes(timing === "before" ? 0 : 1);
    flush.mockRestore();
    await click(f.view, "Close review");
    await click(dialog, "Continue");
    await until(() => !dialog.querySelector("progress"));
    expect(replace).toHaveBeenCalledTimes(1);
  });

test("failed and interrupted collection stay inspection-only and empty app ships no proposals", async () => {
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
  await click(f.view, "Open review");
  await until(() => Boolean(f.view.textContent?.includes("Collection failed")));
  expect(f.view.querySelector(".review-actions")).toBeNull();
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
    expect(empty.view.querySelector(".saved-reviews")).toBeNull();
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
  const f = await render({ storage });
  await click(f.view, "Open review");
  await until(() => Boolean(f.view.querySelector(".review-actions")));
  fail = true;
  await click(f.view, "Accept all changes");
  await until(() =>
    Boolean(f.view.querySelector(".story-review [role=alert]")),
  );
  expect(document.activeElement?.getAttribute("role")).toBe("alert");
  expect((await loadProposal(base, "review"))._unsafeUnwrap().state).toBe(
    "pending",
  );
  expect((await loadStory(base))._unsafeUnwrap().actors).toHaveLength(0);
  fail = false;
  await click(f.view, "Try applying again");
  await until(() => Boolean(f.view.textContent?.includes("Already applied")));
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
