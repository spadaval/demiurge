/**
 * The running app open on a World page, as wide as a test says, for tests of
 * the Timeline and of the event editor beside it.
 */
import { afterAll, afterEach } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AppProviders } from "~/app/hooks";
import { createLayerSource } from "~/app/layers";
import { createAppRouter } from "~/app/router";
import { createAppServices } from "~/app/services";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import type { WorldRulesService } from "~/story/rules";
import { loadStory, saveStory } from "~/story/store";
import type { Story } from "~/story/story";
import { createStorageConnection } from "~/workspace/connection";
import type { KeyValueStore } from "~/workspace/tabs";
import { createWorkspace } from "~/workspace/workspace";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let container: HTMLElement | undefined;
let storage: StorageAdapter;

/** How wide the page is, which happy-dom doesn't lay out. */
const NARROW = 800;
let pageWidth = NARROW;
const resized = new Set<() => void>();

/** Sets the width, before a page is shown or while it is. */
export const resize = (width: number) =>
  act(async () => {
    pageWidth = width;
    for (const tell of [...resized]) tell();
  });

/** Closes the page on show, which would otherwise go on taking focus and keys. */
function close() {
  act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
}

/** Lets a test file say how wide its pages are, and clears up after each. */
export function worldPages() {
  const { ResizeObserver: realObserver } = globalThis;
  const measured = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "clientWidth",
  );
  globalThis.ResizeObserver = class implements ResizeObserver {
    private readonly tell: () => void;
    constructor(callback: ResizeObserverCallback) {
      this.tell = () => callback([], this);
    }
    observe() {
      resized.add(this.tell);
    }
    unobserve() {}
    disconnect() {
      resized.delete(this.tell);
    }
  };
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get() {
      return pageWidth;
    },
  });
  afterEach(() => {
    close();
    pageWidth = NARROW;
  });
  afterAll(() => {
    globalThis.ResizeObserver = realObserver;
    if (measured)
      Object.defineProperty(HTMLElement.prototype, "clientWidth", measured);
    else Reflect.deleteProperty(HTMLElement.prototype, "clientWidth");
  });
}

export const settle = () => act(() => new Promise((r) => setTimeout(r, 5)));
export async function until(done: () => boolean) {
  for (let i = 0; i < 60 && !done(); i++) await settle();
  if (!done()) throw new Error("timed out waiting for the page");
}

export async function showWorld(
  story: Story,
  {
    at = "timeline",
    readOnly = false,
    kept: before = {},
    rules,
  }: {
    at?: string;
    readOnly?: boolean;
    /** What an earlier visit left in the browser. */
    kept?: Readonly<Record<string, string>>;
    /** What runs the world's rules: a test's browser has no sandbox. */
    rules?: WorldRulesService;
  } = {},
) {
  close();
  storage = createMemoryStorage();
  (await saveStory(storage, story, 1))._unsafeUnwrap();
  const kept = new Map<string, string>(Object.entries(before));
  const keyValue: KeyValueStore = {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
  };
  const workspace = createWorkspace({
    worldId: "w1",
    connection: createStorageConnection(storage, () =>
      errAsync({
        kind: "failure",
        operation: "open",
        message: "no reopen",
        cause: null,
      }),
    ),
    tabStore: keyValue,
    readOnly,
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
      worldName: null,
    },
    ...(rules ? { rules } : {}),
  });
  const router = createAppRouter(
    workspace,
    createMemoryHistory({ initialEntries: [`/world?at=${at}`] }),
  );
  const view = document.createElement("div");
  container = view;
  document.body.append(view);
  const target = createRoot(view);
  root = target;
  await act(async () => {
    target.render(
      <AppProviders services={services}>
        <RouterProvider router={router} />
      </AppProviders>,
    );
  });
  await until(() => view.querySelector(".page-title") !== null);
  return { view, kept, router, services };
}

export const saved = async () => (await loadStory(storage))._unsafeUnwrap();
export const buttons = (within: ParentNode) => [
  ...within.querySelectorAll<HTMLButtonElement>("button"),
];
export const button = (within: ParentNode, name: string) => {
  const found = buttons(within).find(
    (b) => (b.getAttribute("aria-label") ?? b.textContent?.trim()) === name,
  );
  if (!found) throw new Error(`no button ${name}`);
  return found;
};
export const click = (element: HTMLElement) => act(async () => element.click());
type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** A field by its label, in the form open on the page. */
export function field(within: ParentNode, label: string) {
  const found = [...within.querySelectorAll("label")].find(
    (l) => l.firstChild?.textContent === label,
  );
  const control = found?.querySelector<Control>("input, select, textarea");
  if (!control) throw new Error(`no field ${label}`);
  return control;
}
export async function fill(control: Control, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(control),
      "value",
    )?.set?.call(control, value);
    control.dispatchEvent(
      new Event(control instanceof HTMLSelectElement ? "change" : "input", {
        bubbles: true,
      }),
    );
  });
}
