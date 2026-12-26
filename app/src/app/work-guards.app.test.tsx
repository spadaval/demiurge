import { afterEach, expect, spyOn, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { okAsync, ResultAsync } from "neverthrow";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { createProposalService, loadProposal } from "~/agent/proposals";
import { streamed } from "~/agent/stub-llm";
import { nextTurnDraft } from "~/generate/agent-slip";
import type { BackendProfile } from "~/llm/types";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import {
  addSceneWithDocument,
  executeStoryCommand,
  loadStory,
} from "~/story/store";
import { inTrash } from "~/story/trash";
import { createTalk } from "~/talk/talk";
import { createStorageConnection } from "~/workspace/connection";
import { createWorkspace } from "~/workspace/workspace";
import {
  HistoryControl,
  HistoryTrigger,
  preventSwitch,
} from "./history-control";
import { AppProviders, type AppServices } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppServices } from "./services";
import { inFlightWork } from "./work-guards";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});
function deferred() {
  let release = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}
const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 5)));
async function until(done: () => boolean) {
  for (let i = 0; i < 100 && !done(); i++) await settle();
  expect(done()).toBe(true);
}
const PROFILE: BackendProfile = {
  name: "test",
  kind: "generic",
  baseUrl: "https://model.invalid/v1",
  model: "stub-model",
  sampler: {},
};
const ACTOR = { kind: "actor", id: "person" } as const;

/** Hold just the next read, leaving later reads and refreshes usable. */
function readGate(base: StorageAdapter) {
  let armed = false;
  let entered = false;
  let gate = deferred();
  const wait = <T, E>(read: () => ResultAsync<T, E>) => {
    if (!armed) return read();
    armed = false;
    entered = true;
    return ResultAsync.fromSafePromise(gate.promise).andThen(read);
  };
  return {
    storage: {
      ...base,
      storyRecords: {
        ...base.storyRecords,
        list: () => wait(() => base.storyRecords.list()),
      },
      talkRecords: {
        ...base.talkRecords,
        load: (id) => wait(() => base.talkRecords.load(id)),
      },
    } satisfies StorageAdapter,
    arm() {
      entered = false;
      gate = deferred();
      armed = true;
    },
    entered: () => entered,
    release: () => {
      armed = false;
      gate.release();
    },
  };
}

async function fixture(
  adapter: "memory" | "indexeddb" = "indexeddb",
  reader = false,
) {
  const factory = new IDBFactory();
  const name = crypto.randomUUID();
  const base =
    adapter === "memory"
      ? createMemoryStorage()
      : (await openIndexedDbStorage({ factory, name }))._unsafeUnwrap();
  cleanups.push(() => base.close());
  (
    await executeStoryCommand(base, {
      type: "addActor",
      id: "person",
      name: "Before",
      kind: "person",
      notes: "",
    })
  )._unsafeUnwrap();
  (
    await addSceneWithDocument(base, {
      id: "scene",
      title: "Scene",
      updatedAt: 1,
      content: [
        { type: "p", id: "p", children: [{ text: "The story begins." }] },
      ],
    })
  )._unsafeUnwrap();
  (
    await createTalk({ storage: base, model: () => null }).raise({
      id: "topic",
      title: "Before",
      scope: { kind: "world" },
      body: "A question",
      author: {
        kind: "model",
        profile: "test",
        model: "stub-model",
        session: null,
        requestId: null,
        trace: [],
      },
    })
  )._unsafeUnwrap();
  const gate = readGate(base);
  cleanups.push(() => gate.release());
  const data = new Map<string, string>([
    ["worldcrafter:guard-test:backend-profile", JSON.stringify(PROFILE)],
  ]);
  const keyValue = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
  const workspace = createWorkspace({
    worldId: "guard-test",
    connection: createStorageConnection(gate.storage, () =>
      okAsync(gate.storage),
    ),
    tabStore: keyValue,
    readOnly: reader,
    saveDelayMs: 60000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  (await workspace.commands.openDocument("scene"))._unsafeUnwrap();
  cleanups.push(async () => {
    await workspace.commands.closeTab("scene");
  });
  let calls = 0;
  const services = await createAppServices({
    workspace,
    keyValue,
    layerSource: createLayerSource(),
    environment: {
      role: reader ? "reader" : "writer",
      storage: "indexeddb",
      persistence: "granted",
      worldName: null,
    },
    history: { name: "Prime", active: "main", tabs: "main" },
    fetch: async () => {
      calls++;
      return streamed(["A reply."])({});
    },
  });
  return { base, gate, services, workspace, calls: () => calls };
}
function proposal(services: AppServices) {
  let step = 0;
  return createProposalService({
    storage: services.bible.storage,
    binding: { profile: PROFILE },
    complete: () =>
      okAsync({
        text: step === 0 ? "" : "Ready for review.",
        toolCalls:
          step++ === 0
            ? [
                {
                  id: "person",
                  type: "function",
                  function: {
                    name: "addActor",
                    arguments: JSON.stringify({
                      id: "proposed-person",
                      name: "A proposed person",
                      kind: "person",
                      notes: "",
                    }),
                  },
                },
              ]
            : [],
        logprobs: null,
        model: null,
        finishReason: step === 1 ? "tool_calls" : "stop",
      }),
  });
}

type Fixture = Awaited<ReturnType<typeof fixture>>;
const operations = [
  "bible",
  "discussion",
  "removal",
  "restore",
  "scene",
  "planned prose",
  "generation",
  "request",
  "review",
  "proposal",
] as const;
type Operation = (typeof operations)[number];
async function prepare(f: Fixture, operation: Operation) {
  if (operation === "planned prose") {
    (
      await f.services.bible.execute({
        type: "addScene",
        id: "planned",
        title: "Planned",
        summary: "",
      })
    )._unsafeUnwrap();
    await f.services.bible.refresh();
  }
  if (operation === "restore") {
    expect((await f.services.trash.remove(ACTOR, "Before")).ok).toBe(true);
    await f.services.bible.refresh();
  }
}
function start(f: Fixture, operation: Operation) {
  const { services: s, gate } = f;
  if (operation === "review") {
    const release = s.reviewWork.open.hold();
    cleanups.push(release);
    return { done: Promise.resolve(), release };
  }
  gate.arm();
  const done =
    operation === "planned prose"
      ? s.manuscript.startProse("planned").then((r) => {
          r._unsafeUnwrap();
        })
      : operation === "proposal"
        ? s.reviewWork.operations
            .track(
              proposal(s).stage({
                id: "staged",
                source: { kind: "test", text: "Offer a person." },
              }),
            )
            .then((r) => {
              expect(r._unsafeUnwrap().state).toBe("pending");
            })
        : operation === "bible"
          ? s.bible
              .edit({ type: "updateActor", id: "person", name: "After" })
              .then((r) => {
                r._unsafeUnwrap();
              })
          : operation === "discussion"
            ? s.talk.rename("topic", "After")
            : operation === "removal"
              ? s.trash.remove(ACTOR, "Before").then((r) => {
                  expect(r.ok).toBe(true);
                })
              : operation === "restore"
                ? s.trash.restore(ACTOR).then((r) => {
                    expect(r.ok).toBe(true);
                  })
                : operation === "scene"
                  ? s.manuscript.createScene().then((r) => {
                      r._unsafeUnwrap();
                    })
                  : operation === "request"
                    ? s.generation.openRequest("scene")
                    : s.generation.generateNext("scene");
  return { done, release: gate.release };
}
async function completed(f: Fixture, operation: Operation) {
  await f.services.bible.refresh();
  const story = (await loadStory(f.base))._unsafeUnwrap();
  if (operation === "bible")
    expect(story.actors.find((a) => a.id === "person")?.name).toBe("After");
  if (operation === "discussion")
    expect(
      f.services.talk.topics.get().find((t) => t.id === "topic")?.title,
    ).toBe("After");
  if (operation === "removal" || operation === "restore")
    expect(inTrash(story, ACTOR)).toBe(operation === "removal");
  if (operation === "scene") expect(story.scenes).toHaveLength(2);
  if (operation === "planned prose")
    expect(
      story.scenes.find((scene) => scene.id === "planned")?.documentId,
    ).toBeDefined();
  if (operation === "generation") expect(f.calls()).toBe(1);
  if (operation === "proposal")
    expect((await loadProposal(f.base, "staged"))._unsafeUnwrap().state).toBe(
      "pending",
    );
  if (operation === "request")
    expect(f.services.generation.slip.get()?.record).toBeDefined();
  expect(inFlightWork(f.services)).toBeNull();
  expect(preventSwitch(f.services)).toBeNull();
}
for (const adapter of ["memory", "indexeddb"] as const) {
  for (const operation of operations) {
    for (const timing of ["before", "during"] as const) {
      test(`${adapter}: real ${operation} blocks world departure ${timing} flush and releases`, async () => {
        const f = await fixture(adapter);
        await prepare(f, operation);
        let held: ReturnType<typeof start> | undefined;
        let flushes = 0;
        f.services.appUpdate.setPersistence({
          async flush() {
            flushes++;
            await f.workspace.flushAll();
            if (timing === "during") held = start(f, operation);
          },
          hasUnsavedChanges: () => f.workspace.hasUnsavedChanges(),
        });
        if (timing === "before") held = start(f, operation);
        let left = false;
        try {
          expect(
            await f.services.appUpdate.leave(() => {
              left = true;
              return true;
            }),
          ).toBe(false);
          expect(left).toBe(false);
          expect(flushes).toBe(timing === "before" ? 0 : 1);
          expect(preventSwitch(f.services)).not.toBeNull();
          if (operation !== "review" && operation !== "proposal") {
            await until(f.gate.entered);
            if (operation === "generation") {
              expect(f.services.generation.active("scene").get()).toBeNull();
              expect(f.calls()).toBe(0);
            }
          }
        } finally {
          held?.release();
          await held?.done;
        }
        await completed(f, operation);
        f.services.appUpdate.setPersistence({
          flush: () => f.workspace.flushAll(),
          hasUnsavedChanges: () => f.workspace.hasUnsavedChanges(),
        });
        expect(await f.services.appUpdate.leave(() => undefined)).toBe(true);
      });
    }
  }
}
async function mount(f: Fixture) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  await act(async () =>
    root.render(
      <AppProviders services={f.services}>
        <HistoryControl>
          <HistoryTrigger />
        </HistoryControl>
      </AppProviders>,
    ),
  );
  return container;
}
async function click(scope: ParentNode, text: string) {
  const button = [...scope.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => (b.getAttribute("aria-label") ?? b.textContent)?.trim() === text,
  );
  if (!button) throw new Error(`Missing ${text}`);
  await act(async () => button.click());
}
async function openVersions(container: HTMLElement) {
  await click(container, "Worldlines, Prime");
  await until(
    () => !!document.querySelector(".versions-dialog .versions-body"),
  );
  const dialog = document.querySelector<HTMLDialogElement>(".versions-dialog");
  if (!dialog) throw new Error("Missing dialog");
  return dialog;
}
async function chooseOther(dialog: HTMLElement) {
  await click(dialog, "Other");
  await until(() => !dialog.querySelector("progress"));
  await click(dialog, "Switch to this worldline");
}
async function openSwitch(f: Fixture, container: HTMLElement) {
  (
    await f.services.bible.storage.versions.create({
      id: "other",
      name: "Other",
      from: { version: "main" },
    })
  )._unsafeUnwrap();
  const dialog = await openVersions(container);
  await chooseOther(dialog);
  return dialog;
}
for (const operation of operations) {
  for (const timing of ["before", "during"] as const) {
    test(`Versions refuses real ${operation} ${timing} flush, then rechecks the saved version`, async () => {
      const f = await fixture();
      await prepare(f, operation);
      const container = await mount(f);
      const dialog = await openSwitch(f, container);
      const replace = spyOn(location, "replace").mockImplementation(() => {});
      cleanups.push(() => replace.mockRestore());
      let held: ReturnType<typeof start> | undefined;
      const flushAll = f.workspace.flushAll.bind(f.workspace);
      const flush = spyOn(f.workspace, "flushAll").mockImplementation(
        async () => {
          await flushAll();
          if (timing === "during" && !held) held = start(f, operation);
        },
      );
      try {
        if (timing === "before") held = start(f, operation);
        await click(dialog, "Switch");
        await until(() => !dialog.querySelector("progress"));
        expect(dialog.querySelector('[role="alert"]')).not.toBeNull();
        expect(replace.mock.calls).toHaveLength(0);
        expect(flush.mock.calls).toHaveLength(timing === "before" ? 0 : 1);
        expect(preventSwitch(f.services)).not.toBeNull();
      } finally {
        flush.mockRestore();
        held?.release();
        await held?.done;
      }
      await completed(f, operation);
      await click(dialog, "Switch");
      await until(() => !dialog.querySelector("progress"));
      if (!replace.mock.calls.length) {
        expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
          "New work was saved",
        );
        await click(dialog, "Refresh");
        await until(() => !dialog.querySelector("progress"));
        await chooseOther(dialog);
        await click(dialog, "Switch");
        await until(() => !dialog.querySelector("progress"));
      }
      expect(replace.mock.calls).toHaveLength(1);
      const url = new URL(String(replace.mock.calls[0]?.[0]));
      expect(url.hash).toBe("#/overview");
      expect(url.searchParams.get("world")).toBe("guard-test");
      sessionStorage.removeItem(
        `worldcrafter:checkout:${url.searchParams.get("checkout")}`,
      );
    });
  }
}

for (const adapter of ["memory", "indexeddb"] as const) {
  test(`${adapter}: edited next requests and unsent drafts survive refused departure, then explicit discard releases`, async () => {
    const f = await fixture(adapter);
    const { services: s } = f;
    const id = s.talk.draft({ kind: "world" });
    s.talk.showSlip(id, { kind: "next" });
    await until(() => s.talk.nextTurns.get().get(id)?.kind === "ready");
    const next = s.talk.nextTurns.get().get(id);
    if (next?.kind !== "ready") throw new Error("Missing next request");
    const edited = {
      ...next.draft,
      systemPrompt: "Keep my edited instructions.",
    };
    for (const timing of ["before", "during"] as const) {
      s.talk.setNextDraft(id, nextTurnDraft(next.base));
      s.appUpdate.setPersistence({
        async flush() {
          await f.workspace.flushAll();
          if (timing === "during") s.talk.setNextDraft(id, edited);
        },
        hasUnsavedChanges: () => false,
      });
      if (timing === "before") s.talk.setNextDraft(id, edited);
      expect(await s.appUpdate.leave(() => true)).toBe(false);
      expect(preventSwitch(s)).toContain("edits to what the co-author is sent");
      expect(s.talk.nextTurns.get().get(id)).toMatchObject({ draft: edited });
    }
    s.talk.setNextDraft(id, nextTurnDraft(next.base));
    expect(preventSwitch(s)).toBeNull();
    s.talk.setUnsent(id, { text: "Unsent question" });
    expect(preventSwitch(s)).toContain("unsent messages");
    s.talk.discardDraft(id);
    expect(preventSwitch(s)).toBeNull();
    s.appUpdate.setPersistence({
      flush: () => f.workspace.flushAll(),
      hasUnsavedChanges: () => false,
    });
    expect(await s.appUpdate.leave(() => undefined)).toBe(true);
  });
}

test("Versions retains an edited next request introduced during flush until explicit discard", async () => {
  const f = await fixture();
  const container = await mount(f);
  const dialog = await openSwitch(f, container);
  const id = f.services.talk.draft({ kind: "world" });
  f.services.talk.showSlip(id, { kind: "next" });
  await until(() => f.services.talk.nextTurns.get().get(id)?.kind === "ready");
  const next = f.services.talk.nextTurns.get().get(id);
  if (next?.kind !== "ready") throw new Error("Missing next request");
  const edited = { ...next.draft, systemPrompt: "Keep my request" };
  const replace = spyOn(location, "replace").mockImplementation(() => {});
  const flushAll = f.workspace.flushAll.bind(f.workspace);
  const flush = spyOn(f.workspace, "flushAll").mockImplementation(async () => {
    await flushAll();
    f.services.talk.setNextDraft(id, edited);
  });
  try {
    await click(dialog, "Switch");
    await until(() => !dialog.querySelector("progress"));
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
      "edits to what the co-author is sent",
    );
    expect(replace.mock.calls).toHaveLength(0);
    flush.mockRestore();
    await click(dialog, "Switch");
    await until(() => !dialog.querySelector("progress"));
    expect(replace.mock.calls).toHaveLength(0);
    f.services.talk.discardDraft(id);
    await click(dialog, "Switch");
    await until(() => replace.mock.calls.length === 1);
    const url = new URL(String(replace.mock.calls[0]?.[0]));
    sessionStorage.removeItem(
      `worldcrafter:checkout:${url.searchParams.get("checkout")}`,
    );
  } finally {
    flush.mockRestore();
    replace.mockRestore();
  }
});

for (const adapter of ["memory", "indexeddb"] as const) {
  test(`${adapter}: Stop cancels the send but keeps the pending request save guarded`, async () => {
    const f = await fixture(adapter);
    const { services } = f;
    const held = start(f, "generation");
    try {
      await until(f.gate.entered);
      await services.generation.stop("scene");
      expect(services.generation.isBusy()).toBe(true);
      expect(preventSwitch(services)).not.toBeNull();
      expect(await services.appUpdate.leave(() => true)).toBe(false);
      expect((await f.base.requests.list())._unsafeUnwrap()).toHaveLength(0);
    } finally {
      held.release();
      await held.done;
    }
    expect(f.calls()).toBe(0);
    expect((await f.base.requests.list())._unsafeUnwrap()).toHaveLength(1);
    expect(preventSwitch(services)).toBeNull();
    expect(await services.appUpdate.leave(() => true)).toBe(true);
  });

  test(`${adapter}: Stop permits a new request while the earlier assembly settles`, async () => {
    const f = await fixture(adapter);
    const { generation } = f.services;
    const held = start(f, "generation");
    await until(f.gate.entered);
    await generation.stop("scene");
    const retry = generation.generateNext("scene");
    held.release();
    await Promise.all([held.done, retry]);
    expect(f.calls()).toBe(1);
    expect(generation.isBusy()).toBe(false);
    expect(preventSwitch(f.services)).toBeNull();
  });
}

for (const operation of operations) {
  for (const timing of ["before", "during"] as const) {
    test(`Restoring a moment refuses real ${operation} ${timing} flush and writes nothing`, async () => {
      const f = await fixture();
      await prepare(f, operation);
      const container = await mount(f);
      const dialog = await openVersions(container);
      await until(() => !!dialog.querySelector(".versions-row"));
      const rows = [
        ...dialog.querySelectorAll<HTMLButtonElement>(".versions-row"),
      ];
      await act(async () => rows.at(-1)?.click());
      await click(dialog, "See the world then");
      await until(() => !dialog.querySelector("progress"));
      await click(dialog, "Restore this moment");
      const batch = spyOn(f.base, "batch");
      const flushAll = f.workspace.flushAll.bind(f.workspace);
      let held: ReturnType<typeof start> | undefined;
      const flush = spyOn(f.workspace, "flushAll").mockImplementation(
        async () => {
          await flushAll();
          if (timing === "during" && !held) held = start(f, operation);
        },
      );
      try {
        if (timing === "before") held = start(f, operation);
        await click(dialog, "Restore");
        await until(() => !dialog.querySelector("progress"));
        expect(dialog.querySelector('[role="alert"]')).not.toBeNull();
        expect(batch.mock.calls).toHaveLength(0);
        expect(flush.mock.calls).toHaveLength(timing === "before" ? 0 : 1);
      } finally {
        flush.mockRestore();
        batch.mockRestore();
        held?.release();
        await held?.done;
      }
      await completed(f, operation);
    });
  }
}

test("idle saved proposals do not trap departure; readers can't open Versions", async () => {
  const f = await fixture();
  const saved = (
    await proposal(f.services).stage({
      id: "staged",
      source: { kind: "test", text: "Offer a person." },
    })
  )._unsafeUnwrap();
  expect(saved.state).toBe("pending");
  await mount(f);
  expect(preventSwitch(f.services)).toBeNull();
  expect(await f.services.appUpdate.leave(() => undefined)).toBe(true);
  const view = await mount(await fixture("indexeddb", true));
  expect(view.querySelector(".versions-open")).toBeNull();
  expect(view.textContent).toContain("Worldlines");
});

test("review registrations overlap, close idempotently, and keep failed operations guarded until settlement", async () => {
  const f = await fixture("memory");
  const work = f.services.reviewWork;
  const one = work.open.hold();
  const two = work.open.hold();
  one();
  one();
  expect(preventSwitch(f.services)).toContain("Close the story review");
  const gate = deferred();
  const operation = work.operations.track(
    ResultAsync.fromSafePromise(gate.promise).map(() => "finished"),
  );
  two();
  expect(preventSwitch(f.services)).toContain("proposal is still running");
  expect(await f.services.appUpdate.leave(() => true)).toBe(false);
  gate.release();
  expect((await operation)._unsafeUnwrap()).toBe("finished");
  expect(preventSwitch(f.services)).toBeNull();
  const rejected = deferred();
  const failed = work.operations.track(
    ResultAsync.fromPromise(
      rejected.promise.then(() => {
        throw new Error("Refused write");
      }),
      () => "failed",
    ),
  );
  expect(inFlightWork(f.services)).not.toBeNull();
  rejected.release();
  expect((await failed)._unsafeUnwrapErr()).toBe("failed");
  expect(preventSwitch(f.services)).toBeNull();
  expect(await f.services.appUpdate.leave(() => undefined)).toBe(true);
  const other = await fixture("memory");
  const close = work.open.hold();
  expect(preventSwitch(other.services)).toBeNull();
  close();
});

for (const adapter of ["memory", "indexeddb"] as const) {
  test(`${adapter}: Start writing stays guarded after commit while its document opens`, async () => {
    const f = await fixture(adapter);
    await prepare(f, "planned prose");
    const gate = deferred();
    const storage = f.base;
    const load = storage.documents.load.bind(storage.documents);
    let entered = false;
    const delayed = spyOn(storage.documents, "load").mockImplementation(
      (id) => {
        if (id === "scene") return load(id);
        entered = true;
        return ResultAsync.fromSafePromise(gate.promise).andThen(() =>
          load(id),
        );
      },
    );
    const opening = f.services.manuscript.startProse("planned");
    try {
      await until(() => entered);
      const story = (await loadStory(f.base))._unsafeUnwrap();
      expect(
        story.scenes.find((scene) => scene.id === "planned")?.documentId,
      ).toBeDefined();
      expect(preventSwitch(f.services)).not.toBeNull();
      expect(await f.services.appUpdate.leave(() => true)).toBe(false);
    } finally {
      gate.release();
      delayed.mockRestore();
      (await opening)._unsafeUnwrap();
    }
    expect(preventSwitch(f.services)).toBeNull();
    expect(await f.services.appUpdate.leave(() => undefined)).toBe(true);
  });
}
