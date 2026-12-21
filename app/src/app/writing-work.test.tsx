import { afterEach, describe, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync } from "neverthrow";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter, StorageError } from "~/storage/types";
import { addSceneWithDocument, executeStoryCommand } from "~/story/store";
import { createStorageConnection } from "~/workspace/connection";
import { createWorkspace } from "~/workspace/workspace";
import { DocumentTools } from "./document-tools";
import { AppProviders } from "./hooks";
import { createLayerSource } from "./layers";
import { getPassagesController } from "./passages-controller";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
import {
  inFlightWork,
  preventDeparture,
  protectBrowserUnload,
} from "./work-guards";
import {
  applyWriting,
  recheckWriting,
  runWriting,
  updateWriting,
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
const content = [
  { type: "p", id: "rain", children: [{ text: "Rain tapped the glass." }] },
  { type: "p", id: "end", children: [{ text: "She waited." }] },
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
  let failing = false;
  let loseAck = false;
  const storage: StorageAdapter = {
    ...base,
    close() {},
    batch: (writes) => {
      if (failing) return errAsync(failure);
      const result = base.batch(writes);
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
  });
  return {
    base,
    workspace,
    services,
    session,
    slot,
    calls: () => calls,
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
    for (const action of ["insert", "alternative"] as const) {
      for (const change of [
        "same ID edit",
        "deleted block",
        "range split",
        "alternative",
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
          if (change === "alternative")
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
  expect(preventDeparture(f.services, "switching versions")).toContain(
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
  f.services.documentWork.panels.set(new Map([["doc", 1]]));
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
  for (const reverse of [false, true])
    test(`${kind}: World home recovery and both split focus orders (${reverse})`, async () => {
      const f = await fixture(kind);
      await draft(f);
      const rect = HTMLElement.prototype.getBoundingClientRect;
      HTMLElement.prototype.getBoundingClientRect = function () {
        const r = rect.call(this);
        return this.classList.contains("panes")
          ? ({ ...r.toJSON(), width: 1600, right: 1600 } as DOMRect)
          : r;
      };
      cleanups.push(() => {
        HTMLElement.prototype.getBoundingClientRect = rect;
      });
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
      f.services.documentWork.panels.set(new Map([["doc", 1]]));
      await act(() =>
        root.render(
          <AppProviders services={f.services}>
            <RouterProvider router={router} />
          </AppProviders>,
        ),
      );
      await until(() => !!host.querySelector(".writing-body"));
      await act(() => router.navigate({ to: "/overview" }));
      await until(
        () => !!host.querySelector('[aria-label="Pending document work"]'),
      );
      const recovery = host.querySelector(
        '[aria-label="Pending document work"] button',
      );
      expect(recovery?.textContent).toContain("Return to Write & revise");
      await act(() => (recovery as HTMLButtonElement).click());
      await until(() => !!host.querySelector(".writing-body"));
      expect(
        host
          .querySelector(".writing-body textarea")
          ?.getAttribute("placeholder"),
      ).toBe("Optional details or constraints");
      expect(host.textContent).toContain("The rain drummed.");
      const recovered = f.workspace.session("doc");
      const original = f.workspace.tabs.get().activePaneId;
      await act(() => f.workspace.commands.splitRight(original));
      const side = f.workspace.tabs.get().activePaneId;
      for (const pane of reverse
        ? [side, original, side]
        : [original, side, original]) {
        await act(() => f.workspace.commands.focusPane(pane));
        await until(
          () =>
            host.querySelectorAll(
              '[data-slate-editor="true"][contenteditable="true"]',
            ).length === 1,
        );
        expect(host.querySelectorAll(".writing-body").length).toBe(1);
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
  test(`${indexeddb}: alternative save failure and retry keep one alternative`, async () => {
    const f = await fixture("scene", indexeddb);
    const d = await draft(f);
    f.fail(true);
    await Promise.all([
      applyWriting(f.slot, d, "alternative"),
      applyWriting(f.slot, d, "alternative"),
    ]);
    f.fail(false);
    await f.session.flush();
    await applyWriting(f.slot, d, "alternative");
    await f.workspace.commands.closeTab("doc");
    const session = (
      await f.workspace.commands.openDocument("doc")
    )._unsafeUnwrap();
    const c = getPassagesController(session);
    await c.ready();
    expect(c.state.get().branches).toHaveLength(1);
    expect(c.state.get().branches[0]?.versions).toHaveLength(2);
    expect(session.editor.children).toEqual(content);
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
  await until(
    () => !!host.querySelector('[aria-label="Pending document work"] button'),
  );
  await act(() =>
    (
      host.querySelector(
        '[aria-label="Pending document work"] button',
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
  await until(
    () => !!host.querySelector('[aria-label="Pending document work"]'),
  );
  const recovery = host.querySelector('[aria-label="Pending document work"]');
  expect(recovery?.textContent).toContain("Restore the source from Trash");
  expect(recovery?.textContent).not.toContain("Listen closely");
  expect(recovery?.querySelectorAll("button").length).toBe(1);
  expect(recovery?.querySelector("button")?.textContent).toBe(
    "Discard Write & revise",
  );
});
