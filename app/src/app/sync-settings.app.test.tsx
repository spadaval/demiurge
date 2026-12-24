/** Settings, Sync and its icon, rendered over a stand-in for `AppSync`. */
import { afterEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { okAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { type Account, createAccount } from "~/account/account";
import { createMemoryStorage } from "~/storage/memory";
import { createStorageConnection } from "~/workspace/connection";
import { createStore } from "~/workspace/store";
import { createWorkspace } from "~/workspace/workspace";
import { AppProviders } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
import type { AppSync, ShownConflict, SyncStatus, SyncView } from "./sync";
import { SYNC_WORDS, statusTitle } from "./sync-words";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let container: HTMLElement | undefined;
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

const signedIn = () => Response.json({ email: "writer@example.com" });
const signedOut = () => new Response(null, { status: 302 });
const answering = (answer: () => Response) =>
  createAccount({
    fetch: async () => answer(),
    here: () => "https://app.test/",
    go: () => undefined,
    save: async () => undefined,
  });

async function render(
  view: Partial<SyncView>,
  { account, ...more }: { account: Account } & Partial<AppSync>,
) {
  const storage = createMemoryStorage();
  const keys = new Map<string, string>();
  const keyValue = {
    getItem: (key: string) => keys.get(key) ?? null,
    setItem: (key: string, value: string) => void keys.set(key, value),
  };
  const workspace = createWorkspace({
    worldId: "w1",
    connection: createStorageConnection(storage, () => okAsync(storage)),
    tabStore: keyValue,
    readOnly: false,
  });
  const services = await createAppServices({
    workspace,
    keyValue,
    account,
    layerSource: createLayerSource(),
    environment: {
      role: "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: "Ninefold",
    },
  });
  const calls: string[] = [];
  const called = (name: string) => async () => void calls.push(name);
  const sync: AppSync = {
    possible: true,
    refusal: null,
    state: createStore<SyncView>({
      mode: "none",
      status: { kind: "synced" },
      historyArriving: false,
      problem: null,
      ...view,
    }),
    conflicts: createStore<readonly ShownConflict[]>([]),
    settled: createStore<string | null>(null),
    start: async () => () => {},
    turnOn: called("turnOn"),
    turnOff: called("turnOff"),
    now: called("now"),
    look: async () => {},
    settle: async (_shown, text) =>
      void calls.push(text === null ? "keep" : "take"),
    toggleSettled: called("toggle"),
    ...more,
  };
  const router = createAppRouter(
    workspace,
    createMemoryHistory({ initialEntries: ["/settings?section=sync"] }),
  );
  container = document.createElement("div");
  document.body.append(container);
  const target = createRoot(container);
  root = target;
  await act(async () =>
    target.render(
      <AppProviders services={{ ...services, sync }}>
        <RouterProvider router={router} />
      </AppProviders>,
    ),
  );
  // The account has answered.
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  return { calls, sync };
}

const sections = () =>
  [...(container?.querySelectorAll(".settings-index-link") ?? [])].map(
    (link) => link.textContent,
  );
const section = () =>
  container?.querySelector<HTMLElement>("[data-section=sync]") ?? null;
const press = (label: string) =>
  act(async () =>
    [...(section()?.querySelectorAll("button") ?? [])]
      .find((button) => button.textContent === label)
      ?.click(),
  );
const mark = () => container?.querySelector("[data-sync]");

test.each([
  ["Access in front of no API", () => new Response(null, { status: 302 })],
  ["a refusal as signed out", () => new Response("", { status: 401 })],
  ["a refusal", () => Response.json({ error: "no" }, { status: 403 })],
  ["no Worker", () => new Response("", { status: 404 })],
  ["a broken server", () => new Response("oops", { status: 502 })],
  ["an API not set up", () => Response.json({ error: "x" }, { status: 503 })],
  ["a stray JSON body", () => Response.json({ hello: "world" })],
] as const)("Settings doesn't offer sync after %s", async (_, answer) => {
  await render({}, { account: answering(answer) });
  expect(sections()).toContain("Models");
  expect(sections()).not.toContain("Sync");
  expect(section()).toBeNull();
  expect(mark()).toBeNull();
});

test("turning it on says first what will be stored, and where keys stay", async () => {
  const { calls } = await render({}, { account: answering(signedIn) });
  expect(sections()).toContain("Sync");
  expect(section()?.textContent).toContain(SYNC_WORDS.consent);
  expect(mark()).toBeNull();
  await press(SYNC_WORDS.turnOn);
  expect(calls).toEqual(["turnOn"]);
});

test("signed out, a world that synced here still leads to signing in", async () => {
  await render({ mode: "off" }, { account: answering(signedOut) });
  expect(section()?.textContent).toContain(SYNC_WORDS.signInFirst);
  await press(SYNC_WORDS.signIn);
  expect(sections()).toContain("Account");
  expect(
    container?.querySelector<HTMLElement>("[data-section=account]")?.hidden,
  ).toBe(false);
});

test("the sidebar and Settings say how it is going", async () => {
  const { sync, calls } = await render(
    { mode: "on" },
    { account: answering(signedIn) },
  );
  const statuses: SyncStatus[] = [
    { kind: "synced" },
    { kind: "syncing" },
    { kind: "offline" },
    { kind: "signed_out" },
    { kind: "waiting", reason: "Stop the text first." },
    { kind: "paused" },
    { kind: "attention", message: "Reload this page." },
  ];
  const state = sync.state as ReturnType<typeof createStore<SyncView>>;
  for (const status of statuses) {
    await act(async () => state.set({ ...state.get(), status }));
    expect(mark()?.getAttribute("aria-label")).toBe(
      `Sync: ${statusTitle(status)}`,
    );
    expect(section()?.textContent).toContain(statusTitle(status));
  }
  expect(section()?.textContent).toContain("Reload this page.");
  await press(SYNC_WORDS.syncNow);
  expect(section()?.textContent).toContain(SYNC_WORDS.turnOffHint);
  await press(SYNC_WORDS.turnOff);
  expect(calls).toEqual(["now", "turnOff"]);
});

test("a clash shows both texts, and that a settled one can come back", async () => {
  const text = { value: "phone" };
  const conflict = {
    id: "c",
    open: {} as ShownConflict["open"],
    name: "Arrival",
    kind: "Scene",
    label: "Paragraph",
    now: "The laptop's words",
    texts: [{ text, said: "The phone's words" }],
  } as ShownConflict;
  const { calls } = await render(
    { mode: "on" },
    { account: answering(signedIn), conflicts: createStore([conflict]) },
  );
  const said = section()?.textContent;
  for (const words of [
    "The laptop's words",
    "The phone's words",
    SYNC_WORDS.conflictsReturn,
  ])
    expect(said).toContain(words);
  expect(mark()?.getAttribute("aria-label")).toContain("1 written in two");
  await press(SYNC_WORDS.keep);
  await press(SYNC_WORDS.take);
  expect(calls).toEqual(["keep", "take"]);
});
