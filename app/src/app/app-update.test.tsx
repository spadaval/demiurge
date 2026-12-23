import { afterEach, describe, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { startGeneration } from "~/editor/ai-segment";
import { createMemoryStorage } from "~/storage/memory";
import type { JsonValue, StorageAdapter } from "~/storage/types";
import { loadStory, saveStory } from "~/story/store";
import { parseStory } from "~/story/story";
import { pickMenu } from "~/test/menu";
import { createStorageConnection } from "~/workspace/connection";
import type { KeyValueStore } from "~/workspace/tabs";
import { createWorkspace } from "~/workspace/workspace";
import {
  type AppUpdate,
  createAppUpdate,
  type RegistrationLike,
  type ServiceWorkerContainerLike,
  type WorkerLike,
} from "./app-update";
import { documentDraftKey } from "./draft-key";
import { AppProviders } from "./hooks";
import { createLayerSource } from "./layers";
import { offerRewriteAlternative } from "./passages-controller";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

class FakeWorker extends EventTarget implements WorkerLike {
  state: string;
  readonly build: string;

  constructor(build: string, state = "activated") {
    super();
    this.build = build;
    this.state = state;
  }

  postMessage(message: unknown, transfer?: Transferable[]) {
    const data = message as { type?: unknown } | null;
    if (data?.type === "demiurge:client-ready") {
      const port = transfer?.[0] as MessagePort | undefined;
      port?.postMessage({ build: this.build });
    }
  }

  setState(next: string) {
    this.state = next;
    this.dispatchEvent(new Event("statechange"));
  }
}

class FakeRegistration extends EventTarget implements RegistrationLike {
  active: FakeWorker | null;
  installing: FakeWorker | null = null;
  waiting: FakeWorker | null = null;
  updateCalls = 0;
  failUpdate = false;

  constructor(active: FakeWorker | null = null) {
    super();
    this.active = active;
  }

  async update() {
    this.updateCalls++;
    if (this.failUpdate) throw new Error("Offline");
  }
}

class FakeServiceWorkerContainer
  extends EventTarget
  implements ServiceWorkerContainerLike
{
  controller: FakeWorker | null;
  readonly registration: FakeRegistration;
  registerCalls: Array<{
    readonly scriptURL: string;
    readonly options: RegistrationOptions | undefined;
  }> = [];
  failRegister = false;

  constructor(
    options: {
      readonly controller?: FakeWorker | null;
      readonly active?: FakeWorker | null;
    } = {},
  ) {
    super();
    this.controller = options.controller ?? null;
    this.registration = new FakeRegistration(
      options.active ?? options.controller ?? null,
    );
  }

  async register(scriptURL: string, options?: RegistrationOptions) {
    this.registerCalls.push({ scriptURL, options });
    if (this.failRegister) throw new Error("Registration failed offline");
    return this.registration;
  }

  activate(worker: FakeWorker, options: { claim?: boolean } = {}) {
    this.registration.installing = null;
    this.registration.waiting = null;
    this.registration.active = worker;
    worker.setState("activated");
    if (options.claim !== false) {
      this.controller = worker;
      this.dispatchEvent(new Event("controllerchange"));
    }
  }

  sendMessage(data: unknown, ports: MessagePort[] = []) {
    const event = new Event("message");
    Object.defineProperty(event, "data", { value: data });
    Object.defineProperty(event, "ports", { value: ports });
    this.dispatchEvent(event);
  }
}

const CONTENT: JsonValue = [
  { type: "p", id: "p1", children: [{ text: "Opening line." }] },
];

const PROFILE = {
  name: "profile-1",
  label: "Local",
  kind: "generic",
  baseUrl: "http://127.0.0.1:9999/v1",
  apiKey: "secret-key",
  model: "model-a",
  sampler: { temperature: 0.7 },
};

let root: Root | undefined;
let container: HTMLElement | undefined;
const activeUpdates: AppUpdate[] = [];

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  while (activeUpdates.length > 0) {
    activeUpdates.pop()?.dispose();
  }
});

const keyValue = (entries: Record<string, string> = {}): KeyValueStore => {
  const data = new Map(Object.entries(entries));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
};

async function until(condition: () => boolean, what = "condition") {
  for (let i = 0; i < 300 && !condition(); i++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  }
  if (!condition()) throw new Error(`timed out waiting for ${what}`);
}

async function typeField(
  input: HTMLInputElement | HTMLTextAreaElement | null,
  value: string,
) {
  if (!input) throw new Error("no field");
  const setter = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(input),
    "value",
  )?.set;
  await act(async () => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function renderApp(options: {
  readonly path?: string;
  readonly storage?: StorageAdapter;
  readonly settings?: KeyValueStore;
  readonly appUpdate: AppUpdate;
  readonly fetch?: typeof fetch;
}) {
  const storage = options.storage ?? createMemoryStorage();
  const docs = (await storage.documents.list())._unsafeUnwrap();
  if (docs.length === 0) {
    (
      await storage.documents.save({
        id: "doc1",
        title: "Chapter One",
        content: CONTENT,
        updatedAt: 1,
      })
    )._unsafeUnwrap();
  }
  const settings = options.settings ?? keyValue();
  const workspace = createWorkspace({
    worldId: "w1",
    connection: createStorageConnection(storage, () => okAsync(storage)),
    tabStore: settings,
    readOnly: false,
    saveDelayMs: 60_000,
    retryDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  const services = await createAppServices({
    workspace,
    keyValue: settings,
    layerSource: createLayerSource(),
    environment: {
      role: "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: null,
    },
    appUpdate: options.appUpdate,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
  const history = createMemoryHistory({
    initialEntries: [options.path ?? "/doc/doc1"],
  });
  const router = createAppRouter(workspace, history);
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
  await until(
    () => container?.querySelector(".pane") !== null,
    "the workspace pane",
  );
  return { workspace, services, history, storage };
}

describe("createAppUpdate lifecycle", () => {
  test("first install and up-to-date tabs show no false prompt; newer releases notify without forced refresh", async () => {
    const sw = new FakeServiceWorkerContainer();
    let reloads = 0;
    const update = createAppUpdate({
      pageBuild: "build-v1",
      serviceWorker: sw,
      reload: () => {
        reloads++;
      },
      onError: () => {},
    });
    activeUpdates.push(update);
    update.start();

    await until(() => sw.registerCalls.length === 1, "register call");
    expect(sw.registerCalls[0]).toEqual({
      scriptURL: "./sw.js",
      options: { updateViaCache: "none" },
    });

    // First install activates the same build as this page -> NO false prompt.
    sw.activate(new FakeWorker("build-v1"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(update.state.get().availableBuild).toBeNull();
    expect(reloads).toBe(0);

    // A newer release activates -> availableBuild updates, still NO forced refresh.
    sw.activate(new FakeWorker("build-v2"));
    await until(
      () => update.state.get().availableBuild === "build-v2",
      "v2 availability",
    );
    expect(reloads).toBe(0);

    // Dismissing hides V2, but V3 re-notifies.
    update.dismiss();
    expect(update.state.get().dismissedBuild).toBe("build-v2");

    sw.activate(new FakeWorker("build-v3"));
    await until(
      () => update.state.get().availableBuild === "build-v3",
      "v3 availability",
    );
    expect(update.state.get().dismissedBuild).toBe("build-v2");
    expect(reloads).toBe(0);
  });

  test("detects an already-active newer worker on launch (no missed updates) and answers build probes", async () => {
    const sw = new FakeServiceWorkerContainer({
      controller: new FakeWorker("build-v2"),
    });
    const update = createAppUpdate({
      pageBuild: "build-v1",
      serviceWorker: sw,
      onError: () => {},
    });
    activeUpdates.push(update);
    update.start();

    await until(
      () => update.state.get().availableBuild === "build-v2",
      "already-active newer build",
    );

    // Answers demiurge:identify probes with this tab's stamped build.
    const channel = new MessageChannel();
    const reply = new Promise<unknown>((resolve) => {
      channel.port1.onmessage = (event) => {
        channel.port1.close();
        resolve(event.data);
      };
    });
    sw.sendMessage({ type: "demiurge:identify", activeBuild: "build-v3" }, [
      channel.port2,
    ]);
    expect(await reply).toEqual({ build: "build-v1" });
    expect(update.state.get().availableBuild).toBe("build-v3");
  });

  test("checks on launch, return to the app, and connectivity return, and tolerates offline registration/update failures", async () => {
    const sw = new FakeServiceWorkerContainer({
      active: new FakeWorker("build-v1"),
    });
    sw.failRegister = true;
    const errors: string[] = [];
    let clock = 10_000;
    const docTarget = new EventTarget();
    let visibilityState: DocumentVisibilityState = "hidden";
    const doc = {
      get visibilityState() {
        return visibilityState;
      },
      addEventListener: docTarget.addEventListener.bind(docTarget),
      removeEventListener: docTarget.removeEventListener.bind(docTarget),
    };
    const win = new EventTarget();
    const update = createAppUpdate({
      pageBuild: "build-v1",
      serviceWorker: sw,
      doc,
      win,
      now: () => clock,
      checkCooldownMs: 5_000,
      onError: (message) => errors.push(message),
    });
    activeUpdates.push(update);
    update.start();

    // Failed registration on launch is logged quietly, does not throw.
    await until(() => errors.length === 1, "initial registration error");
    expect(sw.registerCalls).toHaveLength(1);
    expect(update.state.get().availableBuild).toBeNull();

    // Connectivity returns -> retries registration and checks for updates immediately (bypasses cooldown).
    sw.failRegister = false;
    await act(async () => {
      win.dispatchEvent(new Event("online"));
    });
    await until(() => sw.registration.updateCalls === 1, "online retry update");

    // Returning to the app after cooldown triggers another update check.
    clock += 6_000;
    visibilityState = "visible";
    await act(async () => {
      docTarget.dispatchEvent(new Event("visibilitychange"));
    });
    await until(() => sw.registration.updateCalls === 2, "visibility update");

    // Failed update check while offline does not throw or break state.
    sw.registration.failUpdate = true;
    clock += 6_000;
    await act(async () => {
      win.dispatchEvent(new Event("focus"));
    });
    await until(() => sw.registration.updateCalls === 3, "focus failed update");
    expect(errors.length).toBe(2);

    // Returning from bfcache (`pageshow` with persisted=true) forces a check.
    sw.registration.failUpdate = false;
    const pageShow = new Event("pageshow");
    Object.defineProperty(pageShow, "persisted", { value: true });
    await act(async () => {
      win.dispatchEvent(pageShow);
    });
    await until(() => sw.registration.updateCalls === 4, "pageshow update");
  });

  test("unstamped pages never show a false update prompt", async () => {
    const sw = new FakeServiceWorkerContainer({
      controller: new FakeWorker("build-v2"),
    });
    const update = createAppUpdate({
      pageBuild: null,
      serviceWorker: sw,
      onError: () => {},
    });
    activeUpdates.push(update);
    update.start();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(update.state.get().availableBuild).toBeNull();
  });
});

describe("UpdateNotice and safe reload guards", () => {
  test("flushes unsaved manuscript prose before reloading and preserves the current URL", async () => {
    const sw = new FakeServiceWorkerContainer({
      controller: new FakeWorker("build-v2"),
    });
    let reloads = 0;
    const update = createAppUpdate({
      pageBuild: "build-v1",
      serviceWorker: sw,
      reload: () => {
        reloads++;
      },
      onError: () => {},
    });
    activeUpdates.push(update);
    update.start();

    const { workspace, history, storage } = await renderApp({
      path: "/doc/doc1",
      appUpdate: update,
    });
    await until(
      () => container?.querySelector(".prose") !== null,
      "document prose",
    );
    await until(
      () => container?.querySelector(".update-notice") !== null,
      "quiet update notice",
    );

    const notice = container?.querySelector(".update-notice");
    expect(notice?.getAttribute("role")).toBe("status");
    expect(notice?.classList.contains("notice-error")).toBe(false);

    // Edit prose without letting the 60s debounce fire.
    const session = workspace.session("doc1");
    await act(async () => {
      session?.editor.tf.insertText("Fresh draft. ", {
        at: { path: [0, 0], offset: 0 },
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(workspace.hasUnsavedChanges()).toBe(true);

    const reloadBtn = container?.querySelector<HTMLButtonElement>(
      ".update-notice .notice-action",
    );
    expect(reloadBtn?.textContent).toBe("Reload this tab");
    await act(async () => {
      reloadBtn?.click();
    });
    await until(() => reloads === 1, "reload after flush");

    expect(workspace.hasUnsavedChanges()).toBe(false);
    expect(history.location.pathname).toBe("/doc/doc1");
    const stored = (await storage.documents.load("doc1"))._unsafeUnwrap();
    expect(JSON.stringify(stored.content)).toContain("Fresh draft. ");
  });

  test("prevents destructive reload when saving fails and recovers once saving succeeds", async () => {
    const base = createMemoryStorage();
    (
      await base.documents.save({
        id: "doc1",
        title: "Chapter One",
        content: CONTENT,
        updatedAt: 1,
      })
    )._unsafeUnwrap();
    let failSave = true;
    const flaky: StorageAdapter = {
      ...base,
      close: () => undefined,
      documents: {
        ...base.documents,
        save: (doc) =>
          failSave
            ? errAsync({
                kind: "failure",
                operation: "save",
                message: "disk full",
                cause: null,
              })
            : base.documents.save(doc),
      },
    };

    const sw = new FakeServiceWorkerContainer({
      controller: new FakeWorker("build-v2"),
    });
    let reloads = 0;
    const update = createAppUpdate({
      pageBuild: "build-v1",
      serviceWorker: sw,
      reload: () => {
        reloads++;
      },
      onError: () => {},
    });
    activeUpdates.push(update);
    update.start();

    const { workspace } = await renderApp({
      path: "/doc/doc1",
      storage: flaky,
      appUpdate: update,
    });
    await until(
      () =>
        container?.querySelector(".prose") !== null &&
        container?.querySelector(".update-notice") !== null,
      "prose and update notice",
    );

    const session = workspace.session("doc1");
    await act(async () => {
      session?.editor.tf.insertText("Keep me. ", {
        at: { path: [0, 0], offset: 0 },
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    await act(async () => {
      container
        ?.querySelector<HTMLButtonElement>(".update-notice .notice-action")
        ?.click();
    });
    await until(
      () =>
        container?.querySelector(".update-notice")?.getAttribute("role") ===
        "alert",
      "save failure alert",
    );
    expect(reloads).toBe(0);
    expect(container?.querySelector(".update-notice")?.textContent).toContain(
      "could not be saved",
    );

    // Once storage recovers, clicking Reload this tab flushes and reloads cleanly.
    failSave = false;
    await act(async () => {
      container
        ?.querySelector<HTMLButtonElement>(".update-notice .notice-action")
        ?.click();
    });
    await until(() => reloads === 1, "reload after recovery");
    expect(workspace.hasUnsavedChanges()).toBe(false);
  });

  test("prevents reload during active generation, unfinished title draft, or unsent Talk draft", async () => {
    const sw = new FakeServiceWorkerContainer({
      controller: new FakeWorker("build-v2"),
    });
    let reloads = 0;
    const update = createAppUpdate({
      pageBuild: "build-v1",
      serviceWorker: sw,
      reload: () => {
        reloads++;
      },
      onError: () => {},
    });
    activeUpdates.push(update);
    update.start();

    const stallingFetch = ((_input: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new DOMException("Aborted", "AbortError")),
        );
      })) as unknown as typeof fetch;

    const { workspace, services } = await renderApp({
      path: "/doc/doc1",
      settings: keyValue({
        "worldcrafter:w1:backend-profile": JSON.stringify(PROFILE),
      }),
      appUpdate: update,
      fetch: stallingFetch,
    });
    await until(
      () =>
        container?.querySelector(".prose") !== null &&
        container?.querySelector(".update-notice") !== null,
      "prose and notice",
    );

    // 1. Unfinished title draft blocks reload.
    await act(async () => {
      services.titleDrafts
        .of(documentDraftKey("doc1"))
        .type("Chapter One Revised");
    });
    let reloaded = true;
    await act(async () => {
      reloaded = await update.reload();
    });
    expect(reloaded).toBe(false);
    expect(update.state.get().blockedReason).toContain("title");
    expect(reloads).toBe(0);
    await act(async () => {
      services.titleDrafts
        .of(documentDraftKey("doc1"))
        .commit(() => okAsync({ seen: true, reading: 1 }));
    });
    await until(() => !services.titleDrafts.hasPending(), "title saved");

    // 2. Unsent Talk draft blocks reload.
    const topicId = services.talk.draft({ kind: "world" });
    await act(async () => {
      services.talk.setUnsent(topicId, { text: "Unsent question" });
    });
    await act(async () => {
      reloaded = await update.reload();
    });
    expect(reloaded).toBe(false);
    expect(update.state.get().blockedReason).toContain("Talk");
    expect(reloads).toBe(0);
    await act(async () => {
      services.talk.discardDraft(topicId);
    });

    // 3. Active generation blocks reload.
    const session = workspace.session("doc1");
    if (!session) throw new Error("expected open session");
    await act(async () => {
      startGeneration(session.editor, "seg-live", {
        kind: "insert",
        index: 1,
      });
    });
    const abort = new AbortController();
    const pendingTry = services.generation.tryText(
      session,
      "Rewrite",
      false,
      abort.signal,
      () => {},
    );
    expect(services.generation.isBusy()).toBe(true);
    await act(async () => {
      reloaded = await update.reload();
    });
    expect(reloaded).toBe(false);
    expect(update.state.get().blockedReason).toContain("generation");
    expect(reloads).toBe(0);
    abort.abort();
    await pendingTry;
  });

  test("prevents reload when Settings has unsaved provider or role drafts, and allows reload once saved", async () => {
    const sw = new FakeServiceWorkerContainer({
      controller: new FakeWorker("build-v2"),
    });
    let reloads = 0;
    const update = createAppUpdate({
      pageBuild: "build-v1",
      serviceWorker: sw,
      reload: () => {
        reloads++;
      },
      onError: () => {},
    });
    activeUpdates.push(update);
    update.start();

    await renderApp({
      path: "/settings",
      settings: keyValue({
        "worldcrafter:w1:backend-profile": JSON.stringify(PROFILE),
      }),
      appUpdate: update,
    });
    await until(
      () =>
        container?.querySelector(".settings-sheet") !== null &&
        container?.querySelector(".update-notice") !== null,
      "Settings sheet and update notice",
    );

    const section = (id: string) =>
      container?.querySelector<HTMLElement>(`[data-section="${id}"]`) ?? null;
    const field = (label: string, within: HTMLElement | null) => {
      const labelled = [
        ...(within?.querySelectorAll<HTMLLabelElement>("label[for]") ?? []),
      ].find((l) => l.textContent === label);
      return (
        within?.querySelector<HTMLInputElement | HTMLTextAreaElement>(
          `[id="${labelled?.htmlFor}"]`,
        ) ?? null
      );
    };
    const button = (label: string, within: HTMLElement | null) =>
      [...(within?.querySelectorAll("button") ?? [])].find(
        (b) => b.textContent === label,
      ) ?? null;

    // A provider dialog holds a draft until Save or Cancel.
    await act(async () => {
      container
        ?.querySelector<HTMLButtonElement>(".provider-list button")
        ?.click();
    });
    const dialog = container?.querySelector("dialog") ?? null;
    await typeField(field("API key", dialog), "unsaved-key");
    await act(async () => {
      expect(await update.reload()).toBe(false);
    });
    expect(reloads).toBe(0);
    expect(update.state.get().blockedReason).toContain("Settings");
    await act(async () => {
      button("Save", dialog)?.click();
    });
    expect(container?.querySelector("dialog")).toBeNull();
    const writing = section("writing");
    await act(async () => {
      writing?.querySelector<HTMLButtonElement>(".role-toggle")?.click();
    });
    await typeField(
      field("Writing guidance", writing),
      "Keep sentences spare.",
    );
    await act(async () =>
      button(
        "World File",
        container?.querySelector(".settings-index") ?? null,
      )?.click(),
    );
    let reloaded = true;
    await act(async () => {
      reloaded = await update.reload();
    });
    expect(reloaded).toBe(false);
    expect(update.state.get().blockedReason).toContain("Settings");
    expect(reloads).toBe(0);

    // Save Writing changes -> reload succeeds!
    await act(async () =>
      button(
        "Models",
        container?.querySelector(".settings-index") ?? null,
      )?.click(),
    );
    await act(async () =>
      writing?.querySelector<HTMLButtonElement>(".role-toggle")?.click(),
    );
    // A provider draft left behind when switching Off must not keep the guard alive.
    await typeField(field("Temperature", writing), "0.9");
    await act(async () =>
      writing?.querySelector<HTMLButtonElement>(".model-picker")?.click(),
    );
    await act(async () => button("Off", writing)?.click());
    await act(async () => {
      button("Save", writing)?.click();
    });
    await act(async () => {
      container
        ?.querySelector<HTMLButtonElement>(".update-notice .notice-action")
        ?.click();
    });
    await until(() => reloads === 1, "reload after saving Settings");
  });
});

describe("Edits outside the manuscript autosave", () => {
  async function openEditor() {
    let reloads = 0;
    const update = createAppUpdate({
      pageBuild: "old",
      serviceWorker: new FakeServiceWorkerContainer({
        controller: new FakeWorker("new"),
      }),
      reload: () => reloads++,
    });
    activeUpdates.push(update);
    update.start();
    const { workspace, services } = await renderApp({
      appUpdate: update,
      settings: keyValue({
        "worldcrafter:w1:backend-profile": JSON.stringify(PROFILE),
      }),
    });
    await until(() =>
      Boolean(
        container?.querySelector(".prose") &&
          container.querySelector(".update-notice"),
      ),
    );
    const session = workspace.session("doc1");
    if (!session) throw new Error("Document did not open");
    async function click(label: string, within = "") {
      const button = Array.from(
        container?.querySelectorAll<HTMLButtonElement>(`${within} button`) ??
          [],
      ).find(
        (b) =>
          (b.getAttribute("aria-label") ?? b.textContent?.trim()) === label,
      );
      if (!button || button.disabled)
        throw new Error(`Unavailable button: ${label}`);
      await act(async () => button.click());
    }
    async function blocked(reason: string) {
      expect(workspace.hasUnsavedChanges()).toBe(false);
      await click("Reload this tab");
      expect(reloads).toBe(0);
      expect(container?.querySelector(".update-notice")?.textContent).toContain(
        reason,
      );
    }
    async function allowed() {
      await click("Reload this tab");
      expect(reloads).toBe(1);
    }
    return { session, services, click, blocked, allowed };
  }

  test("a beat draft survives a reload attempt even after collapsing the outline, then saving releases the guard", async () => {
    const { click, blocked, allowed } = await openEditor();
    await click("Outline");
    await click("Add beat", ".tool-head");
    const name =
      container?.querySelector<HTMLInputElement>("#beat-name-create") ?? null;
    await typeField(name, "The bells ring");
    await click("Outline");
    await blocked("beat");
    expect(name?.value).toBe("The bells ring");
    await click("Outline");
    await click("Add beat", ".passages-form");
    await until(
      () => !container?.querySelector("#beat-name-create"),
      "beat saved",
    );
    await allowed();
  });

  test("an edited request stays open until the writer discards the edits", async () => {
    const { services, click, blocked, allowed } = await openEditor();
    await act(async () => services.generation.openRequest("doc1"));
    const prompt =
      container?.querySelector<HTMLTextAreaElement>(
        ".context-viewer textarea",
      ) ?? null;
    await typeField(prompt, "Keep the original ending.");
    await blocked("model request");
    expect(prompt?.value).toBe("Keep the original ending.");
    await click("Discard edits", ".context-viewer");
    await allowed();
  });

  test("an independent alternative edit blocks the update until cancelled", async () => {
    const { session, click, blocked, allowed } = await openEditor();
    await click("Outline");
    await act(async () => {
      (
        await offerRewriteAlternative(session, {
          target: { kind: "blocks", blockIds: ["p1"] },
          text: "A new opening.",
        })
      )._unsafeUnwrap();
    });
    await pickMenu(document, "Actions for AI rewrite", "Edit");
    await typeField(
      container?.querySelector<HTMLInputElement>(
        '[aria-label="Alternative label"]',
      ) ?? null,
      "Working title",
    );
    await blocked("alternative");
    await click("Cancel", ".passages-alt-editor");
    await allowed();
  });

  test("a citation draft blocks the update until cancelled", async () => {
    const { session, click, blocked, allowed } = await openEditor();
    await click("Links");
    await act(async () => {
      session.editor.tf.select({
        anchor: { path: [0, 0], offset: 0 },
        focus: { path: [0, 0], offset: 4 },
      });
    });
    await click("Cite selection");
    await typeField(
      container?.querySelector<HTMLInputElement>(
        '[aria-label="Citation title"]',
      ) ?? null,
      "A reference",
    );
    await blocked("citation");
    await click("Cancel", ".sources");
    await allowed();
  });
});

test("a pending inspector edit blocks reload even after leaving the sheet, until the answer is stored", async () => {
  const storage = createMemoryStorage();
  const story = parseStory(
    await Bun.file(
      new URL("../story/fixtures/lighthouse.story.json", import.meta.url),
    ).text(),
  )._unsafeUnwrap();
  (await saveStory(storage, story, 1))._unsafeUnwrap();
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let slow = false;
  let entered = false;
  const delayed: StorageAdapter = {
    ...storage,
    storyRecords: {
      ...storage.storyRecords,
      list: () => {
        if (!slow) return storage.storyRecords.list();
        entered = true;
        return ResultAsync.fromSafePromise(gate).andThen(() =>
          storage.storyRecords.list(),
        );
      },
    },
  };
  let reloads = 0;
  const update = createAppUpdate({
    pageBuild: "old",
    serviceWorker: new FakeServiceWorkerContainer({
      controller: new FakeWorker("new"),
    }),
    reload: () => {
      reloads++;
    },
  });
  activeUpdates.push(update);
  update.start();
  const { workspace, services, history } = await renderApp({
    path: "/world?at=questions",
    appUpdate: update,
    storage: delayed,
  });
  const choose = Array.from(
    container?.querySelectorAll<HTMLButtonElement>("button") ?? [],
  ).find(
    (b) => b.getAttribute("aria-label") === "Choose “He wanted adventure.”",
  );
  if (!choose) throw new Error("Missing Choose action");
  slow = true;
  await act(async () => choose.click());
  await until(() => entered, "inspector command reading the story");
  try {
    expect(choose.disabled).toBe(true);
    expect(workspace.hasUnsavedChanges()).toBe(false);
    const stored = (await loadStory(storage))._unsafeUnwrap();
    expect(stored.openQuestions.find((q) => q.id === "why-leave")?.answer).toBe(
      "debt",
    );
    let reloaded = false;
    await act(async () => {
      reloaded = await update.reload();
    });
    expect({ reloaded, reloads }).toEqual({ reloaded: false, reloads: 0 });
    expect(update.state.get().blockedReason).toContain("still saving");
    await act(async () => {
      history.push("/doc/doc1");
    });
    await until(() => !choose.isConnected, "inspector unmounted");
    await act(async () => {
      reloaded = await update.reload();
    });
    expect({ reloaded, reloads }).toEqual({ reloaded: false, reloads: 0 });
  } finally {
    release();
    await until(
      () => !services.bible.edits.pending(),
      "inspector edit completed",
    );
  }
  const saved = (await loadStory(storage))._unsafeUnwrap();
  expect(saved.openQuestions.find((q) => q.id === "why-leave")?.answer).toBe(
    "wanderlust",
  );
  await act(async () => {
    await update.reload();
  });
  expect(reloads).toBe(1);
});

for (const timing of ["before", "after"] as const) {
  for (const cause of ["generation", "bible", "title", "Talk"] as const) {
    test(`world departure checks ${cause} ${timing} flushing and keeps the editor mounted`, async () => {
      const update = createAppUpdate({ pageBuild: null, serviceWorker: null });
      const { workspace, services } = await renderApp({ appUpdate: update });
      const editor = container?.querySelector(".prose");
      let busyGeneration = false;
      const realBusy = services.generation.isBusy;
      services.generation.isBusy = () => busyGeneration || realBusy();
      let finish = () => {};
      const gate = new Promise<void>((resolve) => {
        finish = resolve;
      });
      const activate = () => {
        if (cause === "generation") busyGeneration = true;
        if (cause === "bible")
          services.bible.edits.track(ResultAsync.fromSafePromise(gate));
        if (cause === "title")
          services.titleDrafts
            .of(documentDraftKey("doc1"))
            .type("Unfinished title");
        if (cause === "Talk")
          services.talk.setUnsent(services.talk.draft({ kind: "world" }), {
            text: "Unsent question",
          });
      };
      let flushes = 0;
      update.setPersistence({
        async flush() {
          flushes++;
          await workspace.flushAll();
          if (timing === "after") activate();
        },
        hasUnsavedChanges: () => workspace.hasUnsavedChanges(),
      });
      if (timing === "before") await act(async () => activate());
      let left = false;
      await act(async () => {
        expect(
          await update.leave(() => {
            left = true;
            return true;
          }),
        ).toBe(false);
      });
      expect(left).toBe(false);
      expect(flushes).toBe(timing === "before" ? 0 : 1);
      expect(container?.querySelector(".prose")).toBe(editor);
      expect(update.state.get().reloading).toBe(false);
      expect(update.state.get().blockedReason).toContain(
        cause === "bible" ? "saving" : cause,
      );
      await act(async () => {
        finish();
        await gate;
      });
      services.generation.isBusy = realBusy;
    });
  }
}

test("world departure saves prose and a new article, and refuses failed article saves", async () => {
  const storage = createMemoryStorage();
  let failWrites = false;
  const refusing: StorageAdapter = {
    ...storage,
    close() {},
    documents: {
      ...storage.documents,
      save: (document) =>
        failWrites
          ? errAsync({
              kind: "failure",
              operation: "save",
              message: "Disk full",
              cause: null,
            })
          : storage.documents.save(document),
    },
    batch: (writes) =>
      failWrites
        ? errAsync({
            kind: "failure",
            operation: "save",
            message: "Disk full",
            cause: null,
          })
        : storage.batch(writes),
  };
  const update = createAppUpdate({ pageBuild: null, serviceWorker: null });
  const { workspace, services } = await renderApp({
    appUpdate: update,
    storage: refusing,
  });
  await act(async () => {
    (
      await services.bible.execute({
        type: "addEntity",
        id: "harbor",
        kind: "place",
        name: "Harbor",
        notes: "",
      })
    )._unsafeUnwrap();
  });
  const article = services.articleDrafts.editor({
    kind: "entity",
    id: "harbor",
  });
  const session = workspace.session("doc1");
  if (!session) throw Error("Missing prose session");
  failWrites = true;
  await act(async () => {
    article.tf.insertText("Unsaved harbor.", {
      at: { path: [0, 0], offset: 0 },
    });
    session.editor.tf.insertText("Latest prose. ", {
      at: { path: [0, 0], offset: 0 },
    });
  });
  await until(() => workspace.hasUnsavedChanges(), "unsaved article");
  failWrites = true;
  let departures = 0;
  await act(async () => {
    expect(
      await update.leave(() => {
        departures++;
        return true;
      }),
    ).toBe(false);
  });
  expect(departures).toBe(0);
  expect(article.api.string([])).toContain("Unsaved harbor.");
  failWrites = false;
  await act(async () => {
    expect(
      await update.leave(() => {
        departures++;
        return true;
      }),
    ).toBe(true);
  });
  expect(departures).toBe(1);
  expect(workspace.hasUnsavedChanges()).toBe(false);
  expect(
    JSON.stringify((await storage.documents.list())._unsafeUnwrap()),
  ).toContain("Unsaved harbor.");
  expect(
    JSON.stringify((await storage.documents.load("doc1"))._unsafeUnwrap()),
  ).toContain("Latest prose.");
});
