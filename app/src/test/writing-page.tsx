/**
 * The running app open on one document, for tests of what stands around its
 * text: the beats above their text, the bar along the bottom and its tools.
 */
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync, okAsync } from "neverthrow";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { AppProviders } from "~/app/hooks";
import { createLayerSource } from "~/app/layers";
import { getPassagesController } from "~/app/passages-controller";
import { createAppRouter } from "~/app/router";
import { createAppServices } from "~/app/services";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter, StorageError } from "~/storage/types";
import { createStorageConnection } from "~/workspace/connection";
import { createWorkspace } from "~/workspace/workspace";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

export const DOC = "doc1";
export const paragraph = (id: string, text: string) => ({
  type: "p",
  id,
  children: [{ text }],
});

const refused: StorageError = {
  kind: "failure",
  operation: "save",
  message: "disk",
  cause: null,
};

/** One answer of the model's, whole. */
export const answer = (text: string) => async () =>
  new Response(
    `data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
  );

/** An answer that arrives as the test sends it, until it is stopped. */
export function slowAnswer() {
  const encode = new TextEncoder();
  let stream: ReadableStreamDefaultController<Uint8Array> | undefined;
  let stopped = false;
  return {
    reply: async (signal?: AbortSignal | null) => {
      signal?.addEventListener("abort", () => {
        stopped = true;
        stream?.error(signal.reason);
      });
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            stream = controller;
          },
        }),
      );
    },
    send: (text: string) =>
      act(async () => {
        stream?.enqueue(
          encode.encode(
            `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`,
          ),
        );
      }),
    end: () =>
      act(async () => {
        stream?.enqueue(encode.encode("data: [DONE]\n\n"));
        stream?.close();
      }),
    stopped: () => stopped,
  };
}

type Reply = (signal?: AbortSignal | null) => Promise<Response>;

export async function openWritingPage({
  content,
  storage = createMemoryStorage(),
  data = new Map<string, string>(),
  readOnly = false,
  path = `/doc/${DOC}`,
}: {
  /** Saved as the document, unless the storage has it already. */
  readonly content?: readonly object[];
  readonly storage?: StorageAdapter;
  /** What the browser keeps for the world. */
  readonly data?: Map<string, string>;
  readonly readOnly?: boolean;
  readonly path?: string;
}) {
  if (content)
    (
      await storage.documents.save({
        id: DOC,
        title: "The Mill",
        content: JSON.parse(JSON.stringify(content)),
        updatedAt: 1,
      })
    )._unsafeUnwrap();
  let refusing = false;
  const kept: StorageAdapter = {
    ...storage,
    close() {},
    documents: {
      ...storage.documents,
      save: (...input) =>
        refusing ? errAsync(refused) : storage.documents.save(...input),
    },
    batch: (...input) =>
      refusing ? errAsync(refused) : storage.batch(...input),
  };
  data.set(
    "worldcrafter:w1:backend-profile",
    JSON.stringify({
      name: "Stub",
      kind: "generic",
      baseUrl: "http://model.invalid/v1",
      model: "stub-model",
      sampler: {},
    }),
  );
  const keyValue = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
  const workspace = createWorkspace({
    worldId: "w1",
    connection: createStorageConnection(kept, () => okAsync(kept)),
    tabStore: keyValue,
    readOnly,
    saveDelayMs: 60_000,
    retryDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  const replies: Reply[] = [];
  const sent: string[] = [];
  const services = await createAppServices({
    workspace,
    keyValue,
    layerSource: createLayerSource(),
    environment: {
      role: readOnly ? "reader" : "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: null,
    },
    fetch: async (_url, init) => {
      const { messages } = JSON.parse(String(init?.body)) as {
        messages: { content: string }[];
      };
      sent.push(messages.map((m) => m.content).join("\n\n"));
      const reply = replies.shift();
      return reply
        ? reply(init?.signal)
        : new Response("no script", { status: 500 });
    },
  });
  const router = createAppRouter(
    workspace,
    createMemoryHistory({ initialEntries: [path] }),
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

  async function until(done: () => boolean, what: string) {
    for (let i = 0; i < 400 && !done(); i++)
      await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
    if (!done()) throw new Error(`timed out waiting for ${what}`);
  }
  const query = <E extends Element = HTMLElement>(
    selector: string,
    within: ParentNode = view,
  ) => within.querySelector<E>(selector);
  const buttons = (within: ParentNode = view) =>
    [...within.querySelectorAll("button")].map(
      (b) => b.getAttribute("aria-label") ?? b.textContent ?? "",
    );
  const button = (name: string, within: ParentNode = view) => {
    const found = [...within.querySelectorAll("button")].find(
      (b) => (b.getAttribute("aria-label") ?? b.textContent) === name,
    );
    if (!found)
      throw new Error(`No ${name} among ${buttons(within).join(", ")}`);
    return found;
  };
  await until(() => query(".prose") !== null, "the prose");
  const session = () => {
    const found = workspace.session(DOC);
    if (!found) throw new Error("the document isn't open");
    return found;
  };
  const controller = getPassagesController(session());
  await act(() => controller.ready());
  return {
    view,
    services,
    workspace,
    router,
    storage,
    data,
    /** What the model says next, in order, and what it was sent. */
    replies,
    sent,
    /** Whether the storage turns saves down. */
    refuse: (on: boolean) => {
      refusing = on;
    },
    controller,
    session,
    until,
    query,
    buttons,
    button,
    click: (name: string, within?: ParentNode) =>
      act(async () => button(name, within).click()),
    type: (field: HTMLElement | null, text: string) =>
      act(async () => {
        if (!field) throw new Error("no field");
        Object.getOwnPropertyDescriptor(
          Object.getPrototypeOf(field),
          "value",
        )?.set?.call(field, text);
        field.dispatchEvent(new Event("input", { bubbles: true }));
      }),
    press: (
      target: Element | null,
      key: string,
      init: KeyboardEventInit = {},
    ) =>
      act(async () => {
        if (!target) throw new Error("nothing to press a key in");
        const event = new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key,
          ...init,
        });
        target.dispatchEvent(event);
      }),
    /** The page's text, a line for each block. */
    text: () =>
      session().editor.children.map((_, i) => session().editor.api.string([i])),
    close: async () => {
      act(() => root.unmount());
      view.remove();
      refusing = false;
      await workspace.flushAll();
    },
  };
}
export type WritingPage = Awaited<ReturnType<typeof openWritingPage>>;
