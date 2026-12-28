import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { validateDocument } from "~/content/schema";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter, StorageError } from "~/storage/types";
import type { StoryCommand } from "~/story/commands";
import {
  addSceneWithDocument,
  executeStoryCommand,
  loadStory,
} from "~/story/store";
import { brokenLinks } from "~/test/change-log";
import { createStorageConnection } from "~/workspace/connection";
import { createWorkspace } from "~/workspace/workspace";
import { draftBeat, draftingSlot } from "./beat-drafting";
import { DocumentTools } from "./document-tools";
import { AppProviders } from "./hooks";
import { createLayerSource } from "./layers";
import { getPassagesController } from "./passages-controller";
import { topBlockText, versionPlainText } from "./passages-model";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
import {
  inFlightWork,
  preventDeparture,
  protectBrowserUnload,
} from "./work-guards";
import { writingComparisonSource } from "./writing-comparison";
import {
  applyWriting,
  assignments,
  captureWritingSelection,
  type Job,
  recheckWriting,
  runWriting,
  updateWriting,
  validWritingSelection,
  writingDraftCurrent,
  writingSlot,
} from "./writing-work";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const clean of cleanups.splice(0).reverse()) await clean();
});
const failure: StorageError = {
  kind: "failure",
  operation: "save",
  message: "simulated write failure",
  cause: null,
};
const end = { type: "p", id: "end", children: [{ text: "She waited." }] };
const content = [
  { type: "p", id: "rain", children: [{ text: "Rain tapped the glass." }] },
  end,
];
/** The page once a draft took the first paragraph's words. */
const replaced = [
  { type: "p", id: "rain", children: [{ text: "The rain drummed." }] },
  end,
];
function stream(text = "The rain drummed.") {
  return new Response(
    `data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
  );
}
async function fixture(
  kind: "loose" | "scene" | "article" = "loose",
  indexeddb = false,
  reader = false,
  worldId = "test",
) {
  const base = indexeddb
    ? (
        await openIndexedDbStorage({
          factory: new IDBFactory(),
          name: crypto.randomUUID(),
        })
      )._unsafeUnwrap()
    : createMemoryStorage();
  cleanups.push(() => base.close());
  if (kind === "scene")
    (
      await addSceneWithDocument(base, {
        id: "doc",
        title: "Rain",
        content,
        updatedAt: 1,
      })
    )._unsafeUnwrap();
  else {
    (
      await base.documents.save({
        id: "doc",
        title: "Rain",
        content,
        updatedAt: 1,
      })
    )._unsafeUnwrap();
    if (kind === "article") {
      (
        await executeStoryCommand(base, {
          type: "addActor",
          id: "person",
          name: "Ada",
          kind: "person",
          notes: "",
        })
      )._unsafeUnwrap();
      (
        await executeStoryCommand(base, {
          type: "setArticleDocument",
          ref: { kind: "actor", id: "person" },
          documentId: "doc",
        })
      )._unsafeUnwrap();
    }
  }
  let prepareGate: (() => Promise<void>) | null = null;
  let annotationGate: (() => Promise<void>) | null = null;
  let failing = false;
  let loseAck = false;
  const storage: StorageAdapter = {
    ...base,
    close() {},
    requests: {
      ...base.requests,
      save: (request, origin) =>
        ResultAsync.fromSafePromise(
          prepareGate?.() ?? Promise.resolve(),
        ).andThen(() => base.requests.save(request, origin)),
    },
    annotations: {
      ...base.annotations,
      listForDocument: (id) =>
        ResultAsync.fromSafePromise(
          annotationGate?.() ?? Promise.resolve(),
        ).andThen(() => base.annotations.listForDocument(id)),
    },
    batch: (writes, origin) => {
      if (failing) return errAsync(failure);
      const result = base.batch(writes, origin);
      if (
        loseAck &&
        writes.some(
          (w) =>
            w.kind === "saveAnnotation" && w.record.kind === "ai_provenance",
        )
      ) {
        loseAck = false;
        return result.andThen(() => errAsync(failure));
      }
      return result;
    },
  };
  const data = new Map<string, string>();
  data.set(
    `worldcrafter:${worldId}:backend-profile`,
    JSON.stringify({
      name: "test",
      kind: "generic",
      baseUrl: "https://model.invalid/v1",
      model: "stub",
      sampler: {},
    }),
  );
  const keyValue = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
    },
  };
  const workspace = createWorkspace({
    worldId,
    connection: createStorageConnection(storage, () => okAsync(storage)),
    tabStore: keyValue,
    readOnly: reader,
    saveDelayMs: 60000,
    retryDelayMs: 60000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  const packets: string[] = [];
  let calls = 0;
  let reply = async (_signal?: AbortSignal | null): Promise<Response> =>
    stream();
  const services = await createAppServices({
    workspace,
    keyValue,
    layerSource: createLayerSource(),
    environment: {
      role: reader ? "reader" : "writer",
      storage: "memory",
      persistence: "granted",
      worldName: "Test",
    },
    fetch: async (_url, init) => {
      calls++;
      packets.push(String(init?.body));
      return reply(init?.signal);
    },
  });
  const session = (
    await workspace.commands.openDocument("doc")
  )._unsafeUnwrap();
  const slot = writingSlot(services.documentWork, "doc");
  updateWriting(slot, {
    job: "Describe",
    direction: "Listen closely",
    excerpt: "Rain tapped the glass.",
    selection: {
      kind: "inline",
      blockId: "rain",
      startOffset: 0,
      endOffset: 22,
    },
  });
  cleanups.push(async () => {
    failing = false;
    await workspace.flushAll();
    await workspace.commands.closeTab("doc");
    // Every link the log records must lead to something stored.
    expect(await brokenLinks(base)).toEqual([]);
  });
  return {
    base,
    workspace,
    services,
    session,
    slot,
    calls: () => calls,
    packets,
    gateAssembly: (gate: () => Promise<void>) => {
      prepareGate = gate;
    },
    gateAnnotations: (gate: () => Promise<void>) => {
      annotationGate = gate;
    },
    fail: (on: boolean) => {
      failing = on;
    },
    loseAck: () => {
      loseAck = true;
    },
    reply: (fn: typeof reply) => {
      reply = fn;
    },
  };
}
async function draft(f: Awaited<ReturnType<typeof fixture>>) {
  await runWriting(f.slot, f.services.generation);
  const value = f.slot.state.get().drafts[0];
  if (!value) throw Error(f.slot.state.get().problem || "missing draft");
  return value;
}

for (const indexeddb of [false, true])
  describe(indexeddb ? "IndexedDB" : "memory", () => {
    for (const kind of ["loose", "scene", "article"] as const) {
      test(`${kind}: close, dispose, reopen and insert one request once`, async () => {
        const f = await fixture(kind, indexeddb);
        const d = await draft(f);
        await f.workspace.commands.closeTab("doc");
        expect(f.workspace.session("doc")).toBeUndefined();
        expect(writingSlot(f.services.documentWork, "doc")).toBe(f.slot);
        const reopened = (
          await f.workspace.commands.openDocument("doc")
        )._unsafeUnwrap();
        expect(reopened).not.toBe(f.session);
        await Promise.all([
          applyWriting(f.slot, d, "insert"),
          applyWriting(f.slot, d, "insert"),
        ]);
        await applyWriting(f.slot, d, "insert");
        await reopened.flush();
        expect(f.calls()).toBe(1);
        expect(
          reopened.editor.children.filter((b) => b.type === "ai_segment"),
        ).toHaveLength(1);
        expect(
          (await f.base.annotations.listForDocument("doc"))
            ._unsafeUnwrap()
            .filter((a) => a.kind === "ai_provenance"),
        ).toHaveLength(1);
        await f.workspace.commands.closeTab("doc");
        const again = (
          await f.workspace.commands.openDocument("doc")
        )._unsafeUnwrap();
        expect(
          again.editor.children.filter((b) => b.type === "ai_segment"),
        ).toHaveLength(1);
      });
    }
    for (const action of ["insert", "replace"] as const) {
      for (const change of [
        "same ID edit",
        "deleted block",
        "range split",
        "replace",
        "beat",
        "owner",
      ] as const) {
        test(`${action} refuses ${change} and keeps exact source and request`, async () => {
          const f = await fixture("scene", indexeddb);
          const c = getPassagesController(f.session);
          await c.ready();
          if (change === "beat") {
            const beat = (
              await c.createBeat({ name: "Rain" }, ["rain"])
            )._unsafeUnwrap();
            updateWriting(f.slot, {
              job: "Draft beat",
              beatId: beat.id,
              excerpt: "",
              selection: null,
            });
          }
          const d = await draft(f);
          const original = structuredClone(d.tree);
          if (change === "same ID edit")
            f.session.editor.tf.insertText(" New detail.", {
              at: { path: [0, 0], offset: 22 },
            });
          if (change === "deleted block")
            f.session.editor.tf.removeNodes({ at: [0] });
          if (change === "range split") {
            f.session.editor.tf.select({ path: [0, 0], offset: 5 });
            f.session.editor.tf.insertBreak();
          }
          if (change === "replace")
            await c.branchInline("rain", 0, 4, {
              text: "Snow",
              activate: true,
            });
          if (change === "beat")
            await c.updateBeat(d.beatId ?? "", { summary: "Different intent" });
          if (change === "owner")
            await f.services.bible.execute({
              type: "setSceneDocument",
              id: "doc",
              documentId: null,
            });
          await f.session.flush();
          const before = JSON.stringify(f.session.editor.children);
          await recheckWriting(f.slot, f.session, () => true);
          expect(f.slot.state.get().problem).toContain("changed");
          await applyWriting(f.slot, d, action);
          expect(JSON.stringify(f.session.editor.children)).toBe(before);
          expect(f.slot.state.get().problem).toContain("changed");
          expect(d.tree).toEqual(original);
          expect(d.record.request.body).toBeDefined();
          expect(d.text).toBe("The rain drummed.");
        });
      }
    }
    for (const lost of [false, true])
      test(
        lost
          ? "lost save acknowledgement keeps one ID"
          : "failed save, session retry and Insert again keep one ID",
        async () => {
          const f = await fixture("loose", indexeddb);
          const d = await draft(f);
          if (lost) f.loseAck();
          else f.fail(true);
          await applyWriting(f.slot, d, "insert");
          if (!lost) {
            expect(f.session.hasUnsavedChanges()).toBe(true);
            expect(f.services.documentWork.busy()).toBe(true);
            expect(inFlightWork(f.services)).toContain("document work");
            f.session.editor.tf.insertText(" New detail.", {
              at: { path: [0, 0], offset: 22 },
            });
            await applyWriting(f.slot, d, "insert");
            f.fail(false);
          }
          await f.session.flush();
          await applyWriting(f.slot, d, "insert");
          await f.workspace.commands.closeTab("doc");
          const saved = (
            await f.workspace.commands.openDocument("doc")
          )._unsafeUnwrap();
          expect(
            saved.editor.children.filter((b) => b.type === "ai_segment"),
          ).toHaveLength(1);
          expect(
            (await f.base.annotations.listForDocument("doc"))
              ._unsafeUnwrap()
              .filter((a) => a.kind === "ai_provenance"),
          ).toHaveLength(1);
          expect(f.services.documentWork.busy()).toBe(false);
          if (!lost)
            expect(saved.editor.api.string([0])).toContain("New detail.");
        },
      );
    test("Trash failure preserves work; removal hides it, restoration cannot apply it", async () => {
      const f = await fixture("scene", indexeddb);
      const d = await draft(f);
      f.fail(true);
      expect(
        (await f.services.trash.remove({ kind: "scene", id: "doc" }, "Rain"))
          .ok,
      ).toBe(false);
      expect(f.slot.invalidated.get()).toBe(false);
      expect(f.slot.availability.get()).toBe("available");
      f.fail(false);
      expect(
        (await f.services.trash.remove({ kind: "scene", id: "doc" }, "Rain"))
          .ok,
      ).toBe(true);
      expect(f.slot.availability.get()).toBe("trash");
      expect(f.slot.invalidated.get()).toBe(true);
      expect(f.workspace.session("doc")).toBeUndefined();
      await f.services.trash.restore({ kind: "scene", id: "doc" });
      expect(f.slot.availability.get()).toBe("available");
      await applyWriting(f.slot, d, "insert");
      expect(f.slot.state.get().problem).toContain("changed");
      expect(
        (await f.base.documents.load("doc"))._unsafeUnwrap().content,
      ).toEqual(content);
      f.slot.discard();
      expect(f.services.documentWork.pending()).toBe(false);
    });
  });

test("independent review payload survives remount and independent discard and guards", async () => {
  const f = await fixture();
  await draft(f);
  const options = {
    title: "Bookkeeping",
    initial: () => ({ proposal: "", applying: false }),
    pending: (s: { proposal: string }) => !!s.proposal,
    busy: (s: { applying: boolean }) => s.applying,
  };
  const review = f.services.documentWork.slot("doc", "bookkeeping", options);
  review.state.set({ proposal: "Review summary", applying: false });
  await f.workspace.commands.closeTab("doc");
  expect(f.workspace.loaded.get().size).toBe(0);
  expect(f.services.documentWork.all.get()).toHaveLength(2);
  expect(inFlightWork(f.services)).toBeNull();
  f.slot.discard();
  expect(
    f.services.documentWork.slot("doc", "bookkeeping", options).state.get()
      .proposal,
  ).toBe("Review summary");
  expect(
    writingSlot(f.services.documentWork, "doc").state.get().drafts,
  ).toHaveLength(0);
  review.state.set({ proposal: "Review summary", applying: true });
  expect(inFlightWork(f.services)).toContain("document work");
  review.state.set({ proposal: "Review summary", applying: false });
  expect(preventDeparture(f.services, "leaving this world")).toContain(
    "document work",
  );
  updateWriting(f.slot, { direction: "Independent writing" });
  review.discard();
  expect(f.slot.state.get().direction).toBe("Independent writing");
  f.slot.discard();
  expect(preventDeparture(f.services, "leaving this world")).toBeNull();
});

test("offscreen run and Stop retain browser, departure, checkout and Trash guards", async () => {
  const f = await fixture("scene");
  let opened = false;
  f.reply(
    (signal) =>
      new Promise<Response>((resolve) => {
        opened = true;
        signal?.addEventListener("abort", () => resolve(stream("")));
      }),
  );
  const run = runWriting(f.slot, f.services.generation);
  for (let i = 0; i < 100 && !opened; i++)
    await new Promise((r) => setTimeout(r, 2));
  expect(opened).toBe(true);
  await f.workspace.commands.closeTab("doc");
  expect(f.workspace.session("doc")).toBe(f.session);
  expect(
    (await f.services.trash.remove({ kind: "scene", id: "doc" }, "Rain")).ok,
  ).toBe(false);
  expect(preventDeparture(f.services, "switching worldlines")).toContain(
    "generation",
  );
  const target = new EventTarget();
  cleanups.push(protectBrowserUnload(f.services, target));
  const event = new Event("beforeunload", { cancelable: true });
  target.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  f.slot.state.get().stop?.();
  await run;
  expect(f.calls()).toBe(1);
  expect(f.slot.state.get().pending).toBeNull();
  f.slot.discard();
  const clear = new Event("beforeunload", { cancelable: true });
  target.dispatchEvent(clear);
  expect(clear.defaultPrevented).toBe(false);
});

test("orphan cleanup, world isolation and readers", async () => {
  const f = await fixture();
  await draft(f);
  const other = await fixture("loose", false, false, "other");
  expect(other.slot.state.get().drafts).toHaveLength(0);
  (await f.base.documents.delete("doc"))._unsafeUnwrap();
  await f.workspace.refreshDocuments();
  expect(f.slot.availability.get()).toBe("missing");
  f.slot.discard();
  expect(f.services.documentWork.pending()).toBe(false);
  const reader = await fixture("loose", false, true);
  await runWriting(reader.slot, reader.services.generation);
  expect(reader.calls()).toBe(0);
  await applyWriting(reader.slot, await draft(other), "insert");
  expect(
    (await reader.base.documents.load("doc"))._unsafeUnwrap().content,
  ).toEqual(content);
  expect(reader.session.editor.children).toEqual(content);
});

test("toolbar remount retrieves selection, drafts and action without resending", async () => {
  const f = await fixture();
  await draft(f);
  const host = document.createElement("div");
  document.body.append(host);
  let root = createRoot(host);
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  const render = () =>
    act(() =>
      root.render(
        <AppProviders services={f.services}>
          <DocumentTools session={f.session} />
        </AppProviders>,
      ),
    );
  f.services.documentWork.panels.set(new Map([["doc", "writing"]]));
  await render();
  expect(host.textContent).toContain("The rain drummed.");
  expect(host.querySelector("textarea")?.value).toBe("Listen closely");
  await act(() => root.unmount());
  root = createRoot(host);
  await render();
  expect(host.querySelector("select")?.value).toBe("Describe");
  expect(host.querySelector(".writing-quote q")?.textContent).toBe(
    "Rain tapped the glass.",
  );
  expect(f.calls()).toBe(1);
});

async function until(check: () => boolean) {
  for (let i = 0; i < 100 && !check(); i++)
    await act(() => new Promise((r) => setTimeout(r, 3)));
  expect(check()).toBe(true);
}
for (const kind of ["loose", "scene", "article"] as const) {
  test(`${kind}: World home recovery, then leaving and coming back`, async () => {
    const f = await fixture(kind);
    await draft(f);
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    cleanups.push(() => {
      act(() => root.unmount());
      host.remove();
    });
    const router = createAppRouter(
      f.workspace,
      createMemoryHistory({ initialEntries: ["/doc/doc"] }),
    );
    f.services.documentWork.panels.set(new Map([["doc", "writing"]]));
    await act(() =>
      root.render(
        <AppProviders services={f.services}>
          <RouterProvider router={router} />
        </AppProviders>,
      ),
    );
    await until(() => !!host.querySelector(".writing-body"));
    await act(() => router.navigate({ to: "/overview" }));
    await until(() => !!host.querySelector('[aria-label="Unfinished"]'));
    const recovery = host.querySelector('[aria-label="Unfinished"] button');
    expect(recovery?.getAttribute("aria-label")).toBe("Return to Write");
    expect(recovery?.closest("li")?.textContent).toContain(
      kind === "article" ? "Ada" : "Rain",
    );
    await act(() => (recovery as HTMLButtonElement).click());
    await until(() => !!host.querySelector(".writing-body"));
    if (kind === "article") {
      expect(router.state.location.pathname).toBe("/world");
      expect(router.state.location.search).toEqual({ at: "actor:person" });
    }
    expect(
      host.querySelector(".writing-body textarea")?.getAttribute("placeholder"),
    ).toBe("Optional details or constraints");
    expect(host.textContent).toContain("The rain drummed.");
    await act(async () =>
      f.workspace.commands.keepTab(f.workspace.tabs.get().active ?? ""),
    );
    const recovered = f.workspace.session("doc");
    for (let i = 0; i < 2; i++) {
      await act(() => router.navigate({ to: "/overview" }));
      await until(() => !host.querySelector(".writing-body"));
      await act(() => router.history.back());
      await until(
        () =>
          host.querySelectorAll(
            '[data-slate-editor="true"][contenteditable="true"]',
          ).length === 1,
      );
      expect(host.querySelectorAll(".writing-body").length).toBe(1);
      // A scene's tab keeps its session; an article's goes with its page.
      if (kind !== "article")
        expect(f.workspace.session("doc") === recovered).toBe(true);
      expect(f.slot.state.get().direction).toBe("Listen closely");
    }
    expect(f.calls()).toBe(1);
  });
}

test("errors and partial streaming stay reachable through a toolbar remount", async () => {
  const f = await fixture();
  f.reply(async () => new Response("Unavailable", { status: 500 }));
  await runWriting(f.slot, f.services.generation);
  const problem = f.slot.state.get().problem;
  expect(problem.length).toBeGreaterThan(0);
  await f.workspace.commands.closeTab("doc");
  expect(writingSlot(f.services.documentWork, "doc").state.get().problem).toBe(
    problem,
  );
  let finish = () => {};
  f.reply(
    async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            const encode = new TextEncoder();
            controller.enqueue(
              encode.encode(
                'data: {"choices":[{"delta":{"content":"Partial rain"}}]}\n\n',
              ),
            );
            finish = () => {
              controller.enqueue(encode.encode("data: [DONE]\n\n"));
              controller.close();
            };
          },
        }),
      ),
  );
  const run = runWriting(f.slot, f.services.generation);
  await until(() => f.slot.state.get().pending === "Partial rain");
  await f.workspace.commands.closeTab("doc");
  expect(writingSlot(f.services.documentWork, "doc").state.get().pending).toBe(
    "Partial rain",
  );
  expect(f.slot.state.get().stop).not.toBeNull();
  finish();
  await run;
  expect(f.slot.state.get().drafts[0]?.text).toBe("Partial rain");
});

for (const indexeddb of [false, true]) {
  test(`${indexeddb}: a replacement whose save failed goes in once, over text that is kept`, async () => {
    const f = await fixture("scene", indexeddb);
    const d = await draft(f);
    f.fail(true);
    await Promise.all([
      applyWriting(f.slot, d, "replace"),
      applyWriting(f.slot, d, "replace"),
    ]);
    f.fail(false);
    await f.session.flush();
    await applyWriting(f.slot, d, "replace");
    await f.workspace.commands.closeTab("doc");
    const session = (
      await f.workspace.commands.openDocument("doc")
    )._unsafeUnwrap();
    const c = getPassagesController(session);
    await c.ready();
    expect(c.state.get().branches).toHaveLength(1);
    expect(c.state.get().branches[0]?.versions.map(versionPlainText)).toEqual([
      "Rain tapped the glass.",
      "The rain drummed.",
    ]);
    expect(session.editor.children).toEqual(replaced);
  });
  test(`${indexeddb}: a block range and an anchored beat retain their exact source`, async () => {
    const f = await fixture("scene", indexeddb);
    updateWriting(f.slot, {
      selection: { kind: "blocks", blockIds: ["rain", "end"] },
      excerpt: "Rain tapped the glass.\n\nShe waited.",
    });
    const d = await draft(f);
    f.session.editor.tf.moveNodes({ at: [1], to: [0] });
    await f.session.flush();
    await applyWriting(f.slot, d, "insert");
    expect(d.inserted).toBe(false);
    expect(f.slot.state.get().problem).toContain("changed");
    const c = getPassagesController(f.session);
    await c.ready();
    const beat = (
      await c.createBeat({ name: "Rain arrives" }, ["rain"])
    )._unsafeUnwrap();
    updateWriting(f.slot, {
      job: "Draft beat",
      beatId: beat.id,
      excerpt: "",
      selection: null,
    });
    const anchored = await draft(f);
    expect(anchored.quote).toBe("");
    expect(JSON.stringify(anchored.tree)).toContain("Rain tapped the glass.");
    await applyWriting(f.slot, anchored, "insert");
    expect(anchored.inserted).toBe(true);
    expect(c.state.get().anchors[anchored.insertionId]).toBe(beat.id);
  });
}

test("World home returns directly to Stop during a held request and Trash exposes guidance and discard only", async () => {
  const f = await fixture("scene");
  let entered = false;
  f.reply(
    (signal) =>
      new Promise<Response>((resolve) => {
        entered = true;
        signal?.addEventListener("abort", () => resolve(stream("")));
      }),
  );
  const run = runWriting(f.slot, f.services.generation);
  await until(() => entered);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  const router = createAppRouter(
    f.workspace,
    createMemoryHistory({ initialEntries: ["/overview"] }),
  );
  await act(() =>
    root.render(
      <AppProviders services={f.services}>
        <RouterProvider router={router} />
      </AppProviders>,
    ),
  );
  await until(() => !!host.querySelector('[aria-label="Unfinished"] button'));
  await act(() =>
    (
      host.querySelector(
        '[aria-label="Unfinished"] button',
      ) as HTMLButtonElement
    ).click(),
  );
  await until(() => !!host.querySelector(".writing-body"));
  const stop = [
    ...host.querySelectorAll<HTMLButtonElement>(".writing-body button"),
  ].find((b) => b.textContent === "Stop");
  expect(!!stop).toBe(true);
  await act(() => stop?.click());
  await run;
  await act(async () => {
    await f.services.trash.remove({ kind: "scene", id: "doc" }, "Rain");
  });
  await act(() => router.navigate({ to: "/overview" }));
  await until(() => !!host.querySelector('[aria-label="Unfinished"]'));
  const recovery = host.querySelector('[aria-label="Unfinished"]');
  expect(recovery?.textContent).toContain("Its source is in Trash");
  expect(recovery?.textContent).not.toContain("Listen closely");
  expect(recovery?.querySelectorAll("button").length).toBe(1);
  expect(recovery?.querySelector("button")?.getAttribute("aria-label")).toBe(
    "Discard Write",
  );
});

async function writingView(
  f: Awaited<ReturnType<typeof fixture>>,
  waitForReady = true,
) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  await act(async () => {
    f.services.documentWork.panels.set(new Map([["doc", "writing"]]));
    root.render(
      <AppProviders services={f.services}>
        <DocumentTools session={f.session} />
      </AppProviders>,
    );
    if (waitForReady) await getPassagesController(f.session).ready();
  });
  const button = (name: string) => {
    const found = [...host.querySelectorAll("button")].find(
      (b) => (b.getAttribute("aria-label") ?? b.textContent?.trim()) === name,
    );
    if (!found) throw Error(`Missing button ${name}: ${host.textContent}`);
    return found;
  };
  /** Picks from the draft's own menu. */
  const menu = async (name: string) => {
    await act(() =>
      host
        .querySelector<HTMLElement>('[aria-label="More draft actions"]')
        ?.click(),
    );
    const item = [
      ...document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    ].find((i) => i.textContent?.trim() === name);
    if (!item) throw Error(`Missing menu item ${name}`);
    await act(() => item.click());
  };
  const select = async (paragraph = 0, start = 0, end = 22) => {
    await act(async () => {
      f.session.editor.tf.select({
        anchor: { path: [paragraph, 0], offset: start },
        focus: { path: [paragraph, 0], offset: end },
      });
      await Promise.resolve();
    });
  };
  return { host, button, menu, select };
}

for (const clearFirst of [false, true]) {
  test(`discard selected writing releases guards and sends the visible excerpt only (clear first: ${clearFirst})`, async () => {
    const f = await fixture();
    f.slot.discard();
    updateWriting(f.slot, { job: "Describe" });
    const view = await writingView(f);
    await view.select();
    expect(view.host.querySelector("q")?.textContent).toBe(
      "Rain tapped the glass.",
    );
    expect(f.slot.pending()).toBe(false);
    if (clearFirst) await act(() => view.button("Clear excerpt").click());
    await act(() =>
      updateWriting(f.slot, { direction: "Preserve this direction" }),
    );
    await act(() => view.button("Discard writing work").click());
    expect(view.host.querySelector("q")).toBeNull();
    expect(f.slot.pending()).toBe(false);
    expect(preventDeparture(f.services, "leaving this world")).toBeNull();
    const unload = new Event("beforeunload", { cancelable: true });
    const stopUnload = protectBrowserUnload(f.services, window);
    window.dispatchEvent(unload);
    stopUnload();
    expect(unload.defaultPrevented).toBe(false);
    await act(async () => {
      updateWriting(f.slot, {
        job: "Describe",
        direction: "Describe the weather",
      });
      await runWriting(f.slot, f.services.generation);
    });
    expect(f.packets).toHaveLength(1);
    expect(f.packets[0]).not.toContain("Excerpt:");
    expect(view.host.querySelector("q")).toBeNull();
    expect(view.host.textContent).not.toContain("Replace passage");
  });
}

test("a collapsed writing tool never captures unrelated selection or overwrites its retained target", async () => {
  const f = await fixture();
  f.slot.discard();
  const view = await writingView(f);
  await view.select();
  await act(() => view.button("Clear excerpt").click());
  await act(() => view.button("Close").click());
  await view.select(1, 0, 3);
  expect(f.slot.state.get().excerpt).toBe("");
  expect(f.slot.pending()).toBe(false);
  expect(view.host.textContent).not.toContain("· Pending");
  const unload = new Event("beforeunload", { cancelable: true });
  const stopUnload = protectBrowserUnload(f.services, window);
  window.dispatchEvent(unload);
  stopUnload();
  expect(unload.defaultPrevented).toBe(false);
  // With nothing in it, the text is the way to it, not the bar.
  expect(document.querySelector(".document-toolbar")?.textContent).not.toMatch(
    /Write/,
  );
  await act(async () => f.services.documentWork.open("doc", "writing"));
  await view.select();
  await act(() => updateWriting(f.slot, { direction: "Keep this target" }));
  const retained = structuredClone(f.slot.state.get().selectionStamp);
  await act(() => view.button("Write · Pending").click());
  await view.select(1, 0, 3);
  expect(f.slot.state.get().excerpt).toBe("Rain tapped the glass.");
  expect(f.slot.state.get().selectionStamp).toEqual(retained);
  await act(() => view.button("Write · Pending").click());
  expect(view.host.querySelector("q")?.textContent).toBe(
    "Rain tapped the glass.",
  );
});

for (const range of [false, true]) {
  for (const reopen of [false, true]) {
    test(`pre-send ${range ? "block range" : "inline excerpt"} refuses same-ID changes${reopen ? " after reopening" : ""}`, async () => {
      const f = await fixture();
      captureWritingSelection(
        f.slot,
        f.session,
        range
          ? { kind: "blocks", blockIds: ["rain", "end"] }
          : { kind: "inline", blockId: "rain", startOffset: 0, endOffset: 22 },
        range
          ? "Rain tapped the glass.\n\nShe waited."
          : "Rain tapped the glass.",
      );
      f.session.editor.tf.replaceNodes(
        {
          type: "p",
          id: "rain",
          children: [{ text: "A clear sky over the whole harbor." }],
        },
        { at: [0] },
      );
      await f.session.flush();
      if (reopen) {
        await f.workspace.commands.closeTab("doc");
        (await f.workspace.commands.openDocument("doc"))._unsafeUnwrap();
      }
      await runWriting(f.slot, f.services.generation);
      expect(f.packets).toHaveLength(0);
      expect(f.slot.state.get().drafts).toHaveLength(0);
      expect(f.slot.state.get().problem).toContain(
        "selected passage has changed",
      );
      expect(f.slot.state.get().direction).toBe("Listen closely");
      expect(
        (await f.base.annotations.listForDocument("doc"))._unsafeUnwrap(),
      ).toHaveLength(0);
    });
  }
}

test("visible quote is refused after an edit before sending and stale previews cannot be offered for use", async () => {
  const f = await fixture();
  f.slot.discard();
  updateWriting(f.slot, { job: "Describe", direction: "Keep the direction" });
  const view = await writingView(f);
  await view.select();
  await act(async () => {
    f.session.editor.tf.replaceNodes(
      {
        type: "p",
        id: "rain",
        children: [{ text: "A clear sky over the whole harbor." }],
      },
      { at: [0] },
    );
    await f.session.flush();
  });
  expect(view.host.querySelector("q")?.textContent).toBe(
    "Rain tapped the glass.",
  );
  expect(view.button("Describe").disabled).toBe(true);
  expect(view.host.textContent).toContain("selected passage has changed");
  await act(() => view.button("Describe").click());
  expect(f.packets).toHaveLength(0);
  await act(() => view.button("Clear excerpt").click());
  await view.select(0, 0, "A clear sky over the whole harbor.".length);
  await act(async () => {
    await runWriting(f.slot, f.services.generation);
  });
  expect(f.packets[0]).toContain(
    "Excerpt:\\nA clear sky over the whole harbor.",
  );
  await act(async () => {
    f.session.editor.tf.insertText("Changed ", {
      at: { path: [0, 0], offset: 0 },
    });
    await f.session.flush();
  });
  expect(view.button("Replace passage").disabled).toBe(true);
  expect(view.button("Insert after passage").disabled).toBe(true);
  expect(f.slot.state.get().direction).toBe("Keep the direction");
});

test("an edit during delayed assembly refuses the actual outgoing request", async () => {
  const f = await fixture();
  captureWritingSelection(
    f.slot,
    f.session,
    { kind: "blocks", blockIds: ["rain"] },
    "Rain tapped the glass.",
  );
  let assembling = false;
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  f.gateAssembly(() => {
    assembling = true;
    return gate;
  });
  const run = runWriting(f.slot, f.services.generation);
  await until(() => assembling);
  f.session.editor.tf.replaceNodes(
    {
      type: "p",
      id: "rain",
      children: [{ text: "A clear sky over the whole harbor." }],
    },
    { at: [0] },
  );
  await f.session.flush();
  release();
  await run;
  expect(f.packets).toHaveLength(0);
  expect(f.slot.state.get().drafts).toHaveLength(0);
  expect(f.slot.state.get().problem).toContain("changed");
  expect(f.slot.state.get().direction).toBe("Listen closely");
});

for (const anchored of [false, true]) {
  test(`Draft beat omits the unrelated hidden excerpt in the UI and outgoing packet (${anchored})`, async () => {
    const f = await fixture("scene");
    const c = getPassagesController(f.session);
    await c.ready();
    const beat = (
      await c.createBeat({ name: "Rain arrives" }, anchored ? ["rain"] : [])
    )._unsafeUnwrap();
    f.session.editor.tf.replaceNodes(
      { type: "p", id: "end", children: [{ text: "The pier is empty." }] },
      { at: [1] },
    );
    await f.session.flush();
    captureWritingSelection(
      f.slot,
      f.session,
      { kind: "blocks", blockIds: ["end"] },
      "The pier is empty.",
    );
    updateWriting(f.slot, { job: "Draft beat", beatId: beat.id });
    const view = await writingView(f);
    expect(view.host.querySelector("q")).toBeNull();
    await act(async () => {
      await runWriting(f.slot, f.services.generation);
    });
    expect(f.packets).toHaveLength(1);
    expect(f.packets[0]).not.toContain("Excerpt:");
    expect(f.slot.state.get().drafts[0]?.quote).toBe("");
    expect(view.host.textContent?.includes("Replace passage")).toBe(anchored);
    if (!anchored) {
      const d = f.slot.state.get().drafts[0];
      if (!d) throw Error("No draft");
      await act(async () => {
        await applyWriting(f.slot, d, "replace");
      });
      expect(f.slot.state.get().problem).toContain("no passage");
      expect(d.replaced).toBe(false);
    }
  });
}

for (const kind of ["scene", "article"] as const) {
  test(`${kind} creation tolerates bible refresh ahead of the document list, but confirmed orphaning invalidates work`, async () => {
    const f = await fixture(kind);
    const fresh = { id: "fresh", title: "New writing", content, updatedAt: 1 };
    if (kind === "scene")
      (await addSceneWithDocument(f.base, fresh))._unsafeUnwrap();
    else {
      (await f.base.documents.save(fresh))._unsafeUnwrap();
      (
        await executeStoryCommand(f.base, {
          type: "setArticleDocument",
          ref: { kind: "actor", id: "person" },
          documentId: "fresh",
        })
      )._unsafeUnwrap();
    }
    const slot = writingSlot(f.services.documentWork, "fresh");
    updateWriting(slot, { job: "Describe", direction: "A new scene" });
    await f.services.bible.refresh();
    expect(f.workspace.documents.get().some((d) => d.id === "fresh")).toBe(
      false,
    );
    expect(slot.availability.get()).toBe("available");
    expect(slot.invalidated.get()).toBe(false);
    await f.workspace.refreshDocuments();
    await runWriting(slot, f.services.generation);
    expect(f.calls()).toBe(1);
    (await f.base.documents.delete("fresh"))._unsafeUnwrap();
    await f.workspace.refreshDocuments();
    expect(slot.availability.get()).toBe("missing");
    expect(slot.invalidated.get()).toBe(true);
    slot.discard();
    expect(slot.pending()).toBe(false);
    expect(slot.invalidated.get()).toBe(false);
  });
}

test("discarding all work before Trash leaves an idle slot ready for a fresh request after restore", async () => {
  const f = await fixture("scene");
  await draft(f);
  f.slot.discard();
  await f.services.trash.remove({ kind: "scene", id: "doc" }, "Rain");
  expect(f.slot.invalidated.get()).toBe(false);
  await f.services.trash.restore({ kind: "scene", id: "doc" });
  expect(f.slot.invalidated.get()).toBe(false);
  updateWriting(f.slot, { job: "Describe", direction: "Fresh direction" });
  await draft(f);
  expect(f.calls()).toBe(2);
});

test("per-draft discard after restore permits a fresh request without another discard, while retained old drafts refuse both uses", async () => {
  const f = await fixture("scene");
  const old = await draft(f);
  await f.services.trash.remove({ kind: "scene", id: "doc" }, "Rain");
  await f.services.trash.restore({ kind: "scene", id: "doc" });
  for (const action of ["insert", "replace"] as const) {
    await applyWriting(f.slot, old, action);
    expect(f.slot.state.get().problem).toContain("changed");
  }
  const reopened = (
    await f.workspace.commands.openDocument("doc")
  )._unsafeUnwrap();
  const view = await writingView({ ...f, session: reopened });
  await view.menu("Discard draft");
  expect(f.slot.invalidated.get()).toBe(false);
  expect(f.slot.state.get().excerpt).toBe("");
  expect(f.slot.state.get().direction).toBe("Listen closely");
  expect(view.button("Describe").disabled).toBe(false);
  await act(async () => {
    await runWriting(f.slot, f.services.generation);
  });
  expect(f.calls()).toBe(2);
  const fresh = f.slot.state.get().drafts[0];
  if (!fresh) throw Error("No fresh draft");
  await act(async () => {
    await applyWriting(f.slot, old, "insert");
  });
  expect(old.inserted).toBe(false);
  await act(async () => {
    await applyWriting(f.slot, fresh, "insert");
  });
  expect(fresh.inserted).toBe(true);
});

test("pre-mutation Keep refusal reports mixed beat assignments without promising a save retry", async () => {
  const f = await fixture("scene");
  const c = getPassagesController(f.session);
  await c.ready();
  (await c.createBeat({ name: "First" }, ["rain"]))._unsafeUnwrap();
  (await c.createBeat({ name: "Second" }, ["end"]))._unsafeUnwrap();
  captureWritingSelection(
    f.slot,
    f.session,
    { kind: "blocks", blockIds: ["rain", "end"] },
    "Rain tapped the glass.\n\nShe waited.",
  );
  const d = await draft(f);
  await applyWriting(f.slot, d, "replace");
  expect(d.replaced).toBe(false);
  expect(f.slot.state.get().problem).toContain("different beat assignments");
  expect(f.slot.state.get().problem).not.toContain("Retry to save");
  expect(c.state.get().branches).toHaveLength(0);
});

test("a pre-send block range cannot silently follow reordered unchanged blocks", async () => {
  const f = await fixture();
  captureWritingSelection(
    f.slot,
    f.session,
    { kind: "blocks", blockIds: ["rain", "end"] },
    "Rain tapped the glass.\n\nShe waited.",
  );
  f.session.editor.tf.moveNodes({ at: [1], to: [0] });
  await f.session.flush();
  await runWriting(f.slot, f.services.generation);
  expect(f.packets).toHaveLength(0);
  expect(f.slot.state.get().problem).toContain("changed");
});

test("Keep reports a change during asynchronous apparatus setup as a refusal before mutation", async () => {
  const f = await fixture();
  const d = await draft(f);
  const c = getPassagesController(f.session);
  const offer = c.offerRewrite;
  c.offerRewrite = (options) => {
    f.session.editor.tf.insertText("Changed ", {
      at: { path: [0, 0], offset: 0 },
    });
    return offer(options);
  };
  await applyWriting(f.slot, d, "replace");
  expect(d.replaced).toBe(false);
  expect(f.slot.state.get().problem).toContain("changed");
  expect(f.slot.state.get().problem).not.toContain("Retry to save");
  expect(c.state.get().branches).toHaveLength(0);
});

test("a fresh request after restoration does not authorize an old draft retained alongside it", async () => {
  const f = await fixture("scene");
  const old = await draft(f);
  await f.services.trash.remove({ kind: "scene", id: "doc" }, "Rain");
  await f.services.trash.restore({ kind: "scene", id: "doc" });
  updateWriting(f.slot, {
    excerpt: "",
    selection: null,
    selectionStamp: null,
    direction: "Fresh restored writing",
  });
  const fresh = await draft(f);
  expect(f.slot.state.get().drafts).toHaveLength(2);
  for (const kind of ["insert", "replace"] as const)
    await applyWriting(f.slot, old, kind);
  expect(old.inserted).toBe(false);
  expect(old.replaced).toBe(false);
  await applyWriting(f.slot, fresh, "insert");
  expect(fresh.inserted).toBe(true);
  expect(f.calls()).toBe(2);
});

for (const indexeddb of [false, true]) {
  describe(indexeddb ? "round 3 IndexedDB" : "round 3 memory", () => {
    for (const anotherBeat of [false, true]) {
      test(`a removed selected beat requires an explicit choice and preserves other work (another beat: ${anotherBeat})`, async () => {
        const f = await fixture("scene", indexeddb);
        const old = await draft(f);
        const c = getPassagesController(f.session);
        const removed = (await c.createBeat({ name: "Gone" }))._unsafeUnwrap();
        if (anotherBeat) await c.createBeat({ name: "Still here" });
        updateWriting(f.slot, {
          job: "Draft beat",
          beatId: removed.id,
          direction: "Keep my intention",
        });
        const review = f.services.documentWork.slot("doc", "bookkeeping", {
          title: "Bookkeeping",
          initial: () => ({ proposal: "Independent review" }),
          pending: (s) => !!s.proposal,
          busy: () => false,
        });
        const view = await writingView(f);
        await act(async () => {
          (await c.deleteBeat(removed.id))._unsafeUnwrap();
        });
        const beatSelect = view.host.querySelectorAll("select")[1];
        expect(beatSelect?.value).toBe(removed.id);
        expect(beatSelect?.selectedOptions[0]?.textContent).toBe(
          "Selected beat unavailable",
        );
        expect(view.host.textContent).toContain("Choose another beat or Free");
        expect(view.button("Write").disabled).toBe(true);
        // A direct call refuses too, and must not reinterpret the missing beat
        // as the unrelated retained excerpt or free direction.
        await act(async () => runWriting(f.slot, f.services.generation));
        expect(f.calls()).toBe(1);
        expect(f.slot.state.get().beatId).toBe(removed.id);
        expect(f.slot.state.get().direction).toBe("Keep my intention");
        expect(f.slot.state.get().drafts).toEqual([old]);
        await act(() => {
          if (!beatSelect) throw Error("missing beat choice");
          beatSelect.value = "";
          beatSelect.dispatchEvent(new Event("change", { bubbles: true }));
        });
        expect(f.slot.state.get().beatId).toBe("");
        expect(f.slot.state.get().problem).toBe("");
        expect(f.slot.state.get().drafts[0]).toBe(old);
        expect(review.state.get().proposal).toBe("Independent review");
        await view.menu("Discard draft");
        await act(() => {
          updateWriting(f.slot, { direction: "" });
        });
        expect(f.slot.pending()).toBe(false);
        expect(review.pending()).toBe(true);
      });
    }

    for (const action of ["unchanged", "edit", "clear", "discard"] as const) {
      test(`selection during a held annotation read: ${action}`, async () => {
        const f = await fixture("scene", indexeddb);
        const c = getPassagesController(f.session);
        await c.ready();
        const beat = (
          await c.createBeat({ name: "Rain" }, ["rain"])
        )._unsafeUnwrap();
        await c.branchInline("rain", 0, 4, { text: "Snow", activate: false });
        f.slot.discard();
        updateWriting(f.slot, {
          job: "Describe",
          direction: "Keep this direction",
        });
        await f.workspace.commands.closeTab("doc");
        let release = () => {};
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        f.gateAnnotations(() => gate);
        cleanups.push(release);
        const session = (
          await f.workspace.commands.openDocument("doc")
        )._unsafeUnwrap();
        const controller = getPassagesController(session);
        expect(controller.state.get().status).toBe("loading");
        const view = await writingView({ ...f, session }, false);
        await view.select();
        expect(f.slot.state.get().selectionStamp?.fingerprint).toBeNull();
        expect(view.button("Describe").disabled).toBe(true);
        expect(view.host.textContent).not.toContain(
          "selected passage has changed",
        );
        if (action === "edit") {
          await act(async () => {
            session.editor.tf.insertText("New ", {
              at: { path: [0, 0], offset: 0 },
            });
            await Promise.resolve();
          });
        } else if (action === "clear" || action === "discard") {
          await act(() =>
            view
              .button(
                action === "clear" ? "Clear excerpt" : "Discard writing work",
              )
              .click(),
          );
        }
        await act(async () => {
          release();
          await controller.ready();
        });
        expect(controller.state.get().anchors.rain).toBe(beat.id);
        expect(controller.state.get().branches).toHaveLength(1);
        if (action === "edit") {
          expect(f.slot.state.get().excerpt).toBe("Rain tapped the glass.");
          expect(validWritingSelection(f.slot, session)).toBe(false);
          expect(view.button("Describe").disabled).toBe(true);
          await act(async () => runWriting(f.slot, f.services.generation));
          expect(f.calls()).toBe(0);
          expect(f.slot.state.get().problem).toContain(
            "selected passage has changed",
          );
          expect(f.slot.state.get().direction).toBe("Keep this direction");
          // Clear and deliberately select the changed source before sending.
          await act(() => view.button("Clear excerpt").click());
          await view.select(1, 0, 3);
          await view.select(0, 0, 26);
          expect(validWritingSelection(f.slot, session)).toBe(true);
        } else if (action === "unchanged") {
          expect(validWritingSelection(f.slot, session)).toBe(true);
          expect(view.host.textContent).not.toContain(
            "selected passage has changed",
          );
          const captured = f.slot.state.get().selectionStamp?.fingerprint;
          expect(captured).toContain(beat.id);
          expect(captured).toContain("versions");
          await act(async () => runWriting(f.slot, f.services.generation));
          expect(f.calls()).toBe(1);
          expect(f.packets[0]).toContain("Excerpt:");
          expect(f.packets[0]).toContain("Rain tapped the glass.");
        } else {
          expect(f.slot.state.get().excerpt).toBe("");
          expect(f.slot.state.get().selectionStamp).toBeNull();
          expect(view.host.querySelector("q")).toBeNull();
          expect(f.slot.state.get().direction).toBe(
            action === "clear" ? "Keep this direction" : "",
          );
        }
      });
    }

    for (const existing of [false, true]) {
      test(`a competing alternative during Keep never advances a refused target (existing branch: ${existing})`, async () => {
        const f = await fixture("scene", indexeddb);
        const c = getPassagesController(f.session);
        await c.ready();
        if (existing)
          await c.branchInline("rain", 0, 22, {
            text: "Earlier",
            activate: false,
          });
        const d = await draft(f);
        const captured = d.fingerprint;
        const offer = c.offerRewrite;
        c.offerRewrite = (options) =>
          c
            .branchInline("rain", 0, 22, {
              text: "Concurrent",
              activate: false,
            })
            .andThen(() => offer(options));
        await applyWriting(f.slot, d, "replace");
        expect(d.replaced).toBe(false);
        expect(d.fingerprint).toBe(captured);
        expect(f.slot.state.get().problem).toContain("changed");
        expect(f.slot.state.get().problem).not.toContain("Retry to save");
        c.offerRewrite = offer;
        const before = JSON.stringify(c.state.get().branches);
        await applyWriting(f.slot, d, "replace");
        await applyWriting(f.slot, d, "insert");
        expect(d.replaced).toBe(false);
        expect(d.inserted).toBe(false);
        expect(d.fingerprint).toBe(captured);
        expect(JSON.stringify(c.state.get().branches)).toBe(before);
        expect(f.session.editor.children).toEqual(content);
        expect(
          (await f.base.annotations.listForDocument("doc"))
            ._unsafeUnwrap()
            .filter((a) => a.kind === "ai_provenance"),
        ).toHaveLength(0);
      });
    }

    test("Replace captures only its mutation when another version arrives before the result returns", async () => {
      const f = await fixture("scene", indexeddb);
      const d = await draft(f);
      const c = getPassagesController(f.session);
      const offer = c.offerRewrite;
      c.offerRewrite = (options) =>
        offer(options).andThen((kept) =>
          c
            .addAlternative(kept.branchId, {
              text: "Concurrent",
              activate: false,
            })
            .map(() => kept),
        );
      await applyWriting(f.slot, d, "replace");
      expect(d.replaced).toBe(true);
      expect(c.state.get().branches[0]?.versions).toHaveLength(3);
      expect(writingDraftCurrent(f.slot, f.session, d)).toBe(false);
      // Retry only saves the already-consumed effect. It cannot authorize an
      // Insert against the apparatus that arrived after that mutation.
      await applyWriting(f.slot, d, "replace");
      expect(c.state.get().branches[0]?.versions).toHaveLength(3);
      await applyWriting(f.slot, d, "insert");
      expect(d.inserted).toBe(false);
      expect(f.session.editor.children).toEqual(replaced);
    });

    for (const duringAssembly of [false, true]) {
      test(`anchoring an unanchored beat elsewhere refuses ${duringAssembly ? "the outgoing request" : "Insert"}`, async () => {
        const f = await fixture("scene", indexeddb);
        const c = getPassagesController(f.session);
        await c.ready();
        const beat = (
          await c.createBeat({ name: "Unwritten" })
        )._unsafeUnwrap();
        updateWriting(f.slot, { job: "Draft beat", beatId: beat.id });
        if (duringAssembly) {
          f.gateAssembly(async () => {
            (await c.anchorBlocks(["rain"], beat.id))._unsafeUnwrap();
          });
          await runWriting(f.slot, f.services.generation);
          expect(f.calls()).toBe(0);
          expect(f.slot.state.get().drafts).toHaveLength(0);
          expect(f.slot.state.get().problem).toContain("changed");
        } else {
          const d = await draft(f);
          expect(d.target).toBeNull();
          const captured = d.fingerprint;
          (await c.anchorBlocks(["rain"], beat.id))._unsafeUnwrap();
          expect(writingDraftCurrent(f.slot, f.session, d)).toBe(false);
          const view = await writingView(f);
          expect(view.button("Insert after passage").disabled).toBe(true);
          for (let attempt = 0; attempt < 2; attempt++)
            await act(async () => applyWriting(f.slot, d, "insert"));
          expect(d.inserted).toBe(false);
          expect(d.fingerprint).toBe(captured);
          expect(f.session.editor.children).toEqual(content);
          expect(
            (await f.base.annotations.listForDocument("doc"))
              ._unsafeUnwrap()
              .filter((a) => a.kind === "ai_provenance"),
          ).toHaveLength(0);
        }
      });
    }

    test("a refused save of a replacement is retried with its exact effect, and it can't go in a second time", async () => {
      const f = await fixture("scene", indexeddb);
      const d = await draft(f);
      f.fail(true);
      await applyWriting(f.slot, d, "replace");
      expect(d.replaced).toBe(true);
      expect(f.slot.state.get().problem).toContain("has not saved");
      expect(f.session.editor.children).toEqual(replaced);
      f.fail(false);
      await applyWriting(f.slot, d, "replace");
      expect(f.slot.state.get().problem).toBe("");
      expect(f.session.editor.children).toEqual(replaced);
      await applyWriting(f.slot, d, "insert");
      expect(d.inserted).toBe(false);
      expect(f.session.editor.children).toEqual(replaced);
      expect(
        getPassagesController(f.session).state.get().branches[0]?.versions,
      ).toHaveLength(2);
    });

    test("a paragraph replaced whole is AI text with its request, and the words asked about don't read as changed", async () => {
      const f = await fixture("scene", indexeddb);
      captureWritingSelection(
        f.slot,
        f.session,
        { kind: "blocks", blockIds: ["rain"] },
        "Rain tapped the glass.",
      );
      const view = await writingView(f);
      const d = await act(() => draft(f));
      await act(() => applyWriting(f.slot, d, "replace"));
      const [segment, after] = f.session.editor.children;
      expect(segment).toMatchObject({
        type: "ai_segment",
        status: "ready",
        children: [{ children: [{ text: "The rain drummed." }] }],
      });
      expect(after).toEqual(end);
      // The request behind it is found by the ID it has on the page.
      const record = (
        await f.base.annotations.load(String(segment?.id))
      )._unsafeUnwrap();
      expect(record.kind).toBe("ai_provenance");
      expect(JSON.stringify(record)).toContain(d.record.id);
      // It is the app's own change, so nothing is wrong or stale.
      expect(view.host.querySelector('[role="alert"]')).toBeNull();
      expect(view.host.textContent).not.toContain("Stale source");
      expect(view.host.querySelector("q")).toBeNull();
      expect(f.slot.state.get().note).toContain("Replaced");
    });

    test("a second rewrite of the same words is recorded as the model's too", async () => {
      const f = await fixture("scene", indexeddb);
      const words = {
        kind: "inline",
        blockId: "rain",
        startOffset: 0,
        endOffset: 4,
      } as const;
      const c = getPassagesController(f.session);
      const labels: (string | undefined)[] = [];
      const saveWith = f.session.saveWith.bind(f.session);
      f.session.saveWith = (records, origin) => {
        labels.push(origin?.who);
        return saveWith(records, origin);
      };
      for (const text of ["Hail", "Snow"])
        (
          await c.offerRewrite({
            target: words,
            text,
            origin: { who: "generation", label: "replaceWithDraft" },
          })
        )._unsafeUnwrap();
      expect(c.state.get().branches).toHaveLength(1);
      expect(labels).toEqual(["generation", "generation"]);
    });
  });
}

for (const [scope, action] of [
  ["inline", "replace"],
  ["inline", "insert"],
  ["blocks", "replace"],
  ["blocks", "insert"],
  ["beat", "replace"],
  ["beat", "insert"],
  ["new", "insert"],
] as const) {
  test(`${scope}: comparison predicts ${action} while raw output and Request stay intact`, async () => {
    const f = await fixture("scene");
    const raw =
      "  **Rain**  falls.\n\n[Harbor](https://example.invalid/harbor) waits.  ";
    f.reply(async () => stream(raw));
    const c = getPassagesController(f.session);
    await c.ready();
    if (scope === "beat") {
      const beat = (
        await c.createBeat({ name: "Weather" }, ["rain", "end"])
      )._unsafeUnwrap();
      updateWriting(f.slot, {
        job: "Draft beat",
        beatId: beat.id,
        excerpt: "",
        selection: null,
      });
    } else if (scope === "blocks") {
      captureWritingSelection(
        f.slot,
        f.session,
        { kind: "blocks", blockIds: ["rain", "end"] },
        "Rain tapped the glass.\n\nShe waited.",
      );
    } else if (scope === "new") {
      updateWriting(f.slot, { excerpt: "", selection: null });
    }
    const d = await draft(f);
    const request = JSON.stringify(d.record.request);
    const view = await writingView(f);
    const comparison = view.host.querySelector(
      '.comparison-text[aria-label="Draft"]',
    );
    const projected =
      scope === "inline"
        ? "Rain  falls. Harbor waits."
        : "Rain  falls.\n\nHarbor waits.";
    expect(
      view.host.querySelector('.comparison-text[aria-label="Inserted text"]')
        ?.textContent,
    ).toBe("Rain  falls.\n\nHarbor waits.");
    expect(view.host.querySelector(".writing-raw")?.textContent).toBe(
      raw.trim(),
    );
    const copy = spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    try {
      await view.menu("Copy draft");
      expect(copy).toHaveBeenCalledWith(d.text);
    } finally {
      copy.mockRestore();
    }
    expect(
      view.host.querySelectorAll(".writing-formatted strong").length,
    ).toBeGreaterThan(0);
    expect(
      view.host.querySelector(
        '.writing-formatted [data-url="https://example.invalid/harbor"]',
      ),
    ).not.toBeNull();
    expect(
      view.host.querySelector(".writing-link-targets")?.textContent,
    ).toContain("https://example.invalid/harbor");
    if (scope === "new") {
      expect(comparison).toBeNull();
      expect(view.host.textContent).toContain(
        "New material: it replaces nothing.",
      );
    } else {
      expect(comparison?.textContent).toBe(projected);
      const source = view.host.querySelector(
        '.comparison-text[aria-label="Original"]',
      )?.textContent;
      expect(source).toBe(
        scope === "inline"
          ? "Rain tapped the glass."
          : "Rain tapped the glass.\n\nShe waited.",
      );
    }
    await act(() => applyWriting(f.slot, d, action));
    expect(d.inserted).toBe(action === "insert");
    expect(d.replaced).toBe(action === "replace");
    if (scope !== "new")
      expect(
        view.host.querySelector('.comparison-text[aria-label="Original"]')
          ?.textContent,
      ).toBe(
        scope === "inline"
          ? "Rain tapped the glass."
          : "Rain tapped the glass.\n\nShe waited.",
      );
    await f.session.flush();
    const saved = (await f.base.documents.load("doc"))._unsafeUnwrap();
    const parsed = validateDocument(saved.content)._unsafeUnwrap();
    if (action === "replace") {
      const versions = c.state.get().branches[0]?.versions ?? [];
      expect(versions.map(versionPlainText)).toEqual([
        scope === "inline"
          ? "Rain tapped the glass."
          : "Rain tapped the glass.\n\nShe waited.",
        // A passage of AI text reads as one block, a line for each paragraph.
        scope === "inline" ? projected : projected.replace("\n\n", "\n"),
      ]);
      expect(parsed.map(topBlockText)).toEqual(
        scope === "inline"
          ? [projected, "She waited."]
          : [projected.replace("\n\n", "\n")],
      );
      expect(JSON.stringify(d.record.request)).toBe(request);
      expect(f.calls()).toBe(1);
      return;
    }
    const segment = parsed.find((b) => b.id === d.insertionId);
    if (segment?.type !== "ai_segment") throw Error("Missing insertion");
    expect(segment.children).toHaveLength(2);
    expect(segment.children.map(topBlockText).join("\n\n")).toBe(
      "Rain  falls.\n\nHarbor waits.",
    );
    expect(d.text).toBe(raw.trim());
    expect(JSON.stringify(d.record.request)).toBe(request);
    expect(f.calls()).toBe(1);
  });
}

test("an anchored beat comparison keeps the request tree after edits, and a missing captured source is unavailable", async () => {
  const f = await fixture("scene");
  const c = getPassagesController(f.session);
  await c.ready();
  const beat = (
    await c.createBeat({ name: "Weather" }, ["rain"])
  )._unsafeUnwrap();
  updateWriting(f.slot, {
    job: "Draft beat",
    beatId: beat.id,
    excerpt: "",
    selection: null,
  });
  const d = await draft(f);
  const view = await writingView(f);
  expect(d.quote).toBe("");
  await act(async () => {
    f.session.editor.tf.insertText("Newer ", {
      at: { path: [0, 0], offset: 0 },
    });
    await f.session.flush();
  });
  expect(view.host.textContent).toContain("Stale source");
  expect(
    view.host.querySelector('.comparison-text[aria-label="Original"]')
      ?.textContent,
  ).toBe("Rain tapped the glass.");
  expect(view.button("Replace passage").disabled).toBe(true);
  expect(writingComparisonSource({ ...d, tree: [] })).toBeNull();
  expect(writingComparisonSource({ ...d, target: null })).toEqual([]);
});

for (const layout of ["chat", "completion"] as const) {
  for (const job of Object.keys(assignments) as Job[]) {
    test(`${layout} ${job}: saved read-only explanation includes the complete task without sending or reassembling`, async () => {
      const f = await fixture("scene");
      const providers = f.services.models.providers;
      const catalog = providers.get();
      providers
        .save({
          ...catalog,
          roles: {
            ...catalog.roles,
            prose: {
              ...catalog.roles.prose,
              models: catalog.roles.prose.models.map((model) =>
                layout === "completion" ? { ...model, layout } : model,
              ),
            },
            ideas: {
              ...catalog.roles.ideas,
              models: catalog.roles.ideas.models.map((model) =>
                layout === "completion" ? { ...model, layout } : model,
              ),
            },
          },
        })
        ._unsafeUnwrap();
      updateWriting(f.slot, { job });
      if (job === "Draft beat") {
        const controller = getPassagesController(f.session);
        await controller.ready();
        const beat = (
          await controller.createBeat(
            {
              name: "Rain arrives",
              summary: "The gate closes.",
              purpose: "Force a choice",
              learns: "The lock is new",
              holdsBack: "The hidden key",
            },
            ["rain"],
          )
        )._unsafeUnwrap();
        updateWriting(f.slot, { beatId: beat.id });
      }
      if (layout === "completion")
        f.reply(
          async () =>
            new Response(
              `data: ${JSON.stringify({ choices: [{ text: "New rain.", finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
              { headers: { "content-type": "text/event-stream" } },
            ),
        );
      const d = await draft(f);
      expect(d.record.breakdown.instruction.writer).toBeNull();
      expect(d.record.breakdown.instruction.text).toContain(assignments[job]);
      expect(d.record.breakdown.instruction.text).toContain("Listen closely");
      if (job === "Draft beat")
        for (const text of [
          "Rain arrives",
          "The gate closes.",
          "Force a choice",
          "The lock is new",
          "The hidden key",
        ])
          expect(d.record.breakdown.instruction.text).toContain(text);
      expect(JSON.parse(f.packets[0] ?? "null")).toEqual(d.record.request.body);
      const stored = (await f.base.requests.list())._unsafeUnwrap();
      const host = document.createElement("div");
      document.body.append(host);
      const root = createRoot(host);
      cleanups.push(() => {
        act(() => root.unmount());
        host.remove();
      });
      f.services.documentWork.panels.set(new Map([["doc", "writing"]]));
      await act(() =>
        root.render(
          <AppProviders services={f.services}>
            <DocumentTools session={f.session} />
          </AppProviders>,
        ),
      );
      const request = host.querySelector(".context-viewer");
      expect(request?.textContent).toContain(assignments[job]);
      expect(
        request?.querySelectorAll("button, textarea, input, select"),
      ).toHaveLength(0);
      const summary = request?.querySelector("summary");
      if (!summary) throw Error("Missing explanation disclosure");
      summary.focus();
      expect(document.activeElement).toBe(summary);
      expect(f.calls()).toBe(1);
      expect((await f.base.requests.list())._unsafeUnwrap()).toEqual(stored);
    });
  }
}

for (const indexeddb of [false, true]) {
  for (const outcome of [
    "503",
    "empty",
    "network",
    "stopped before send",
  ] as const) {
    test(`${indexeddb} ${outcome}: failed attempt keeps the assembled request through tab closure without claiming delivery`, async () => {
      const f = await fixture("scene", indexeddb);
      f.reply(async () => {
        if (outcome === "network") throw Error("simulated lost connection");
        return outcome === "503"
          ? new Response("Unavailable", { status: 503 })
          : stream("");
      });
      if (outcome === "stopped before send")
        f.gateAssembly(async () => f.slot.state.get().stop?.());
      await runWriting(f.slot, f.services.generation);
      const attempt = f.slot.state.get().attempts[0];
      expect(attempt).toBeDefined();
      if (!attempt) throw Error("Missing attempt");
      expect(attempt.delivery).toBe(
        outcome === "network"
          ? "unconfirmed"
          : outcome === "stopped before send"
            ? "not_sent"
            : "response",
      );
      expect(f.slot.state.get().drafts).toHaveLength(0);
      expect(attempt.record.breakdown.instruction.text).toContain(
        "Listen closely",
      );
      const stored = (await f.base.requests.list())._unsafeUnwrap();
      await f.workspace.commands.closeTab("doc");
      const reopened = (
        await f.workspace.commands.openDocument("doc")
      )._unsafeUnwrap();
      const host = document.createElement("div");
      document.body.append(host);
      const root = createRoot(host);
      cleanups.push(() => {
        act(() => root.unmount());
        host.remove();
      });
      f.services.documentWork.panels.set(new Map([["doc", "writing"]]));
      await act(() =>
        root.render(
          <AppProviders services={f.services}>
            <DocumentTools session={reopened} />
          </AppProviders>,
        ),
      );
      expect(host.textContent).toContain(
        outcome === "network"
          ? "Delivery unconfirmed"
          : outcome === "stopped before send"
            ? "Stopped before sending"
            : "Response received, but no usable draft",
      );
      expect(host.querySelector(".context-viewer")?.textContent).toContain(
        attempt.record.breakdown.instruction.text,
      );
      expect(
        host.querySelectorAll(
          ".context-viewer button, .context-viewer textarea",
        ),
      ).toHaveLength(0);
      expect(f.calls()).toBe(outcome === "stopped before send" ? 0 : 1);
      expect((await f.base.requests.list())._unsafeUnwrap()).toEqual(stored);
    });
  }
}

test("drafting an earlier beat never sends what a later one reveals, and reordering them changes that", async () => {
  const f = await fixture("scene");
  const run = async (command: StoryCommand) =>
    (await executeStoryCommand(f.base, command))._unsafeUnwrap();
  await run({
    type: "addFact",
    id: "secret",
    text: "Mara put the lamp out herself",
    about: [],
  });
  const secret = { kind: "fact", id: "secret" } as const;
  const scene = (await loadStory(f.base))._unsafeUnwrap().scenes[0]?.id ?? "";
  const c = getPassagesController(f.session);
  await c.ready();
  const beats: string[] = [];
  for (const [name, blocks] of [
    ["She lies", ["rain"]],
    ["They wait", []],
    ["She confesses", ["end"]],
  ] as const)
    beats.push((await c.createBeat({ name }, [...blocks]))._unsafeUnwrap().id);
  const [lies = "", waits = "", confesses = ""] = beats;
  await run({
    type: "setBeatLinks",
    sceneId: scene,
    id: lies,
    how: "withholds",
    refs: [secret],
  });
  await run({
    type: "setBeatLinks",
    sceneId: scene,
    id: confesses,
    how: "reveals",
    refs: [secret],
  });
  const drafting = draftingSlot(f.services.documentWork, "doc");
  const sent = async (beat: string) => {
    await draftBeat(drafting, f.services.generation, f.session, beat);
    expect(drafting.state.get().problem).toBe("");
    return f.packets.at(-1) ?? "";
  };
  for (const beat of [lies, waits])
    expect(await sent(beat)).not.toContain("put the lamp out");
  expect(await sent(confesses)).toContain("put the lamp out");
  await run({ type: "moveBeat", sceneId: scene, id: waits, index: 2 });
  expect(await sent(waits)).toContain("put the lamp out");
  expect(await sent(lies)).not.toContain("put the lamp out");
});
