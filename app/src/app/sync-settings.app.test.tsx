/** Settings, Worlds and the sidebar's icon, over a stand-in for `AppSync`. */
import { afterEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { ok, okAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { type Account, createAccount } from "~/account/account";
import { createMemoryStorage } from "~/storage/memory";
import type { RegisteredWorld } from "~/storage/world-registry";
import { createStorageConnection } from "~/workspace/connection";
import { createStore } from "~/workspace/store";
import { createWorkspace } from "~/workspace/workspace";
import { AppProviders } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
import { createStorageNoticeStore } from "./storage-notice";
import type { AppSync, ShownConflict, SyncStatus, SyncView } from "./sync";
import { SYNC_WORDS, statusTitle } from "./sync-words";
import type { Turning, WorldManagement } from "./world-management";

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
  {
    account,
    worlds,
    persistence = "granted",
    ...more
  }: {
    account: Account;
    worlds?: WorldManagement;
    persistence?: "granted" | "refused";
  } & Partial<AppSync>,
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
    ...(worlds ? { worlds } : {}),
    environment: {
      role: "writer",
      persistence,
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
      onServer: view.mode === "on",
      historyArriving: false,
      requestsLate: false,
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
  return { calls, sync, keys };
}

const sections = () =>
  [...(container?.querySelectorAll(".settings-index-link") ?? [])].map(
    (link) => link.textContent,
  );
const section = () =>
  container?.querySelector<HTMLElement>("[data-section=worlds]") ?? null;
const press = (label: string) =>
  act(async () =>
    [...(section()?.querySelectorAll("button") ?? [])]
      .find(
        (button) =>
          (button.getAttribute("aria-label") ?? button.textContent) === label,
      )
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
  expect(sections()).toEqual(["Models", "Worlds"]);
  expect(section()?.hidden).toBe(false);
  expect(section()?.textContent).toContain("Ninefold");
  expect(section()?.textContent).toContain("Download manuscript");
  expect(section()?.textContent).not.toContain(SYNC_WORDS.turnOn);
  expect(mark()).toBeNull();
});

test("turning it on says first what will be stored, and where keys stay", async () => {
  const { calls } = await render({}, { account: answering(signedIn) });
  expect(section()?.textContent).toContain(SYNC_WORDS.onlyHere);
  expect(section()?.textContent).toContain(SYNC_WORDS.consent);
  expect(mark()).toBeNull();
  await press(SYNC_WORDS.turnOn);
  expect(calls).toEqual(["turnOn"]);
});

test("signed out, a world that synced here still leads to signing in", async () => {
  await render({ mode: "off" }, { account: answering(signedOut) });
  expect(section()?.textContent).toContain(SYNC_WORDS.signInFirst);
  expect(section()?.textContent).toContain("Not signed in");
  expect(section()?.textContent).not.toContain(SYNC_WORDS.turnOn);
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
    expect(section()?.textContent).toContain(
      `${SYNC_WORDS.onBoth} · ${statusTitle(status)}`,
    );
  }
  expect(section()?.textContent).toContain("Reload this page.");
  await press(SYNC_WORDS.syncNow);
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

/** A list of worlds, with only what Settings asks of it. */
function listOf(rows: RegisteredWorld[]) {
  const calls: string[] = [];
  const turning = createStore<ReadonlyMap<string, Turning>>(new Map());
  const worlds = {
    registry: { list: () => okAsync(rows) },
    server: {
      turning,
      list: async () => ({
        kind: "worlds",
        worlds: [{ world: "s9", name: "Lighthouse" }],
      }),
      open: async () => ({
        isErr: () => true,
        error: { kind: "world_unavailable", message: "It didn't arrive." },
      }),
      turnOn: async (id: string) => {
        calls.push(`on ${id}`);
        return ok(undefined);
      },
      turnOff: async (id: string) => {
        calls.push(`off ${id}`);
        return ok(undefined);
      },
    },
  } as unknown as WorldManagement;
  return { worlds, turning, calls };
}
const row = (
  id: string,
  name: string,
  sync?: RegisteredWorld["sync"],
): RegisteredWorld => ({
  id,
  name,
  state: "active",
  source: "new",
  ...(sync ? { sync } : {}),
});

test("every world is listed once with where it lives, and closed ones have their own switch", async () => {
  const { worlds, turning, calls } = listOf([
    row("w2", "Harbor"),
    row("w1", "Ninefold", { world: "s1", on: true }),
    row("w3", "Atoll", { world: "s3", on: true }),
    { ...row("w4", "Gone"), state: "removed" },
  ]);
  await render({ mode: "on" }, { account: answering(signedIn), worlds });
  const rows = () =>
    [...(section()?.querySelectorAll(".settings-worlds > li") ?? [])].map(
      (each) => each.textContent ?? "",
    );
  expect(rows()).toHaveLength(4);
  expect(rows()[0]).toContain("NinefoldOpen now");
  expect(rows()[1]).toContain(`Harbor${SYNC_WORDS.onlyHere}`);
  expect(rows()[2]).toContain(`Atoll${SYNC_WORDS.onBoth}`);
  expect(rows()[3]).toContain(`Lighthouse${SYNC_WORDS.onlyThere}`);
  await press("Turn on sync: Harbor");
  await press("Turn off sync: Atoll");
  expect(calls).toEqual(["on w2", "off w3"]);
  await act(async () => turning.set(new Map([["w2", { kind: "busy" }]])));
  expect(rows()[1]).toContain(SYNC_WORDS.turningOn);
  await act(async () =>
    turning.set(new Map([["w2", { kind: "problem", message: "No luck." }]])),
  );
  expect(rows()[1]).toContain("No luck.");
  await press("Open Lighthouse");
  expect(rows()[3]).toContain("It didn't arrive.");
});

test("the storage notice shows for a world that doesn't sync, and not for one that does", async () => {
  const notice = () => container?.querySelector(".storage-notice");
  const { sync } = await render(
    { mode: "none" },
    { account: answering(signedIn), persistence: "refused" },
  );
  expect(notice()?.querySelector("a")?.getAttribute("href")).toContain(
    "section=worlds",
  );
  const state = sync.state as ReturnType<typeof createStore<SyncView>>;
  const say = (next: Partial<SyncView>) =>
    act(async () => state.set({ ...state.get(), ...next }));
  // Turned on, but the first upload hasn't finished.
  await say({ mode: "on" });
  expect(notice()).not.toBeNull();
  await say({ onServer: true });
  expect(notice()).toBeNull();
  await say({ mode: "off", onServer: false });
  expect(notice()).not.toBeNull();
});

test("the storage notice can be put away for good, and the world's row still says it", async () => {
  const notice = () => container?.querySelector(".storage-notice");
  const row = () => section()?.querySelector("li[aria-current]")?.textContent;
  const { sync, keys } = await render(
    { mode: "none" },
    { account: answering(signedIn), persistence: "refused" },
  );
  await act(async () =>
    notice()?.querySelector<HTMLElement>("button")?.click(),
  );
  expect(notice()).toBeNull();
  expect(row()).toContain(SYNC_WORDS.atRisk);
  // The next visit, and any other world in this browser.
  const again = createStorageNoticeStore({
    getItem: (key) => keys.get(key) ?? null,
    setItem: () => {},
  });
  expect(again.get()).toBe(true);
  // A copy on the server is safe from this browser.
  const state = sync.state as ReturnType<typeof createStore<SyncView>>;
  await act(async () =>
    state.set({ ...state.get(), mode: "on", onServer: true }),
  );
  expect(row()).not.toContain(SYNC_WORDS.atRisk);
});

test.each([
  ["doesn't sync", {}, SYNC_WORDS.keyHere],
  ["syncs", { mode: "on" }, SYNC_WORDS.keySynced],
  // The server still has what it was sent.
  ["has sync turned off", { mode: "off" }, SYNC_WORDS.keySynced],
  ["another tab syncs", { onServer: true }, SYNC_WORDS.keySynced],
] as const)("the key's field says where it is kept in a world that %s", async (_, view, words) => {
  await render(view, { account: answering(signedIn) });
  await act(async () =>
    [...(container?.querySelectorAll("button") ?? [])]
      .find((button) => button.textContent === "Add provider")
      ?.click(),
  );
  const hint = container?.querySelector('[id$="-model-api-key-hint"]');
  expect(hint?.textContent).toBe(words);
});
