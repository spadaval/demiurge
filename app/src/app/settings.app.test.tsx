/**
 * The Settings sheet rendered (DESIGN.md, Settings): its head and sections,
 * the `/model` redirect, Test connection against a fake server, the agent
 * defaults, and World File import.
 */
import { afterAll, afterEach, expect, test } from "bun:test";
import {
  createMemoryHistory,
  type RouterHistory,
  RouterProvider,
} from "@tanstack/react-router";
import { errAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DEFAULT_MAX_STEPS } from "~/agent/runner";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { exportWorld } from "~/storage/world-file";
import { createStorageConnection } from "~/workspace/connection";
import type { KeyValueStore } from "~/workspace/tabs";
import { createWorkspace } from "~/workspace/workspace";
import { AppProviders, type AppServices } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

/** A fake model server that takes one key. */
const server = Bun.serve({
  port: 0,
  fetch(request) {
    if (new URL(request.url).pathname !== "/v1/chat/completions") {
      return new Response("Not Found", { status: 404 });
    }
    if (request.headers.get("authorization") !== "Bearer right-key") {
      return Response.json(
        { error: { message: "Incorrect API key provided" } },
        { status: 401 },
      );
    }
    return Response.json({
      model: "fake-model",
      choices: [{ index: 0, message: { role: "assistant", content: "OK" } }],
    });
  },
});
afterAll(() => server.stop(true));

const PROFILE = {
  name: "profile-1",
  label: "Fake",
  kind: "generic",
  baseUrl: `http://localhost:${server.port}/v1`,
  apiKey: "right-key",
  model: "fake-model",
  sampler: { temperature: 0.8 },
};

let root: Root | undefined;
let container: HTMLElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

const keyValue = (
  entries: Record<string, string> = {},
): KeyValueStore & { data: Map<string, string> } => {
  const data = new Map(Object.entries(entries));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
};
const withProfile = () =>
  keyValue({ "worldcrafter:w1:backend-profile": JSON.stringify(PROFILE) });

async function until(condition: () => boolean, what = "condition") {
  for (let i = 0; i < 400 && !condition(); i++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  }
  if (!condition()) throw new Error(`timed out waiting for ${what}`);
}

async function render(
  path: string,
  options: {
    settings?: KeyValueStore;
    storage?: StorageAdapter;
    readOnly?: boolean;
  } = {},
) {
  const storage = options.storage ?? createMemoryStorage();
  const settings = options.settings ?? keyValue();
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
    tabStore: settings,
    readOnly: options.readOnly ?? false,
    saveDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  const reloads: number[] = [];
  const services: AppServices = await createAppServices({
    workspace,
    keyValue: settings,
    layerSource: createLayerSource(),
    environment: {
      role: options.readOnly ? "reader" : "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: null,
    },
    reload: () => reloads.push(1),
  });
  const history: RouterHistory = createMemoryHistory({
    initialEntries: [path],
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
  await until(() => query(".settings-sheet") !== null, "the Settings sheet");
  return { services, history, reloads, storage, settings };
}

const query = <T extends Element = HTMLElement>(selector: string) =>
  container?.querySelector<T>(selector) ?? null;
const texts = (selector: string) =>
  [...(container?.querySelectorAll(selector) ?? [])].map((e) => e.textContent);
const section = (id: string) =>
  query<HTMLElement>(`.settings-section[data-section="${id}"]`);
const button = (label: string, within: HTMLElement | null) =>
  [...(within?.querySelectorAll("button") ?? [])].find(
    (b) => b.textContent === label,
  ) ?? null;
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

async function click(element: HTMLElement | null) {
  if (!element) throw new Error("nothing to click");
  await act(async () => element.click());
}

async function type(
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

/** Picks `text` as a file in World File's hidden picker. */
async function pick(text: string) {
  const input =
    section("file")?.querySelector<HTMLInputElement>("input[type=file]");
  if (!input) throw new Error("no file picker");
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [new File([text], "world.json", { type: "application/json" })],
  });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

test("/settings opens one Settings sheet with its head and sections in order", async () => {
  await render("/settings");
  expect(query(".settings-title")?.textContent).toBe("Settings");
  const sections = [
    "Models & Samplers",
    "Agent & Prompt Defaults",
    "World File",
  ];
  expect(texts(".settings-index-link")).toEqual(sections);
  expect(texts(".settings-section-label")).toEqual(sections);
  expect(query(".settings-index-link[aria-current=true]")?.textContent).toBe(
    "Models & Samplers",
  );
  expect(texts(".tab-strip [aria-current], .tab-strip .tab-title")).toContain(
    "Settings",
  );
  // The index moves to the section it names.
  await click(button("World File", query(".settings-index")));
  expect(query(".settings-index-link[aria-current=true]")?.textContent).toBe(
    "World File",
  );
});

test("/model redirects to Settings at Models", async () => {
  const { history } = await render("/model");
  await until(() => history.location.pathname === "/settings", "the redirect");
  expect(history.location.search).toContain("section=models");
  expect(section("models")?.querySelector("form")).not.toBeNull();
});

test("Test connection checks the form as shown, unsaved edits included, and says what it hit", async () => {
  const { services } = await render("/settings", { settings: withProfile() });
  const models = section("models");
  await click(button("Test connection", models));
  await until(
    () => (models?.textContent ?? "").includes("Connected."),
    "the test",
  );
  expect(models?.querySelector(".settings-test")?.textContent).toBe(
    `Connected. fake-model answered from ${PROFILE.baseUrl}.`,
  );

  // A wrong key typed and not saved is what the test sends.
  await type(field("API key", models), "wrong-key");
  expect(models?.querySelector(".settings-test")).toBeNull();
  await click(button("Test connection", models));
  await until(
    () => models?.querySelector(".settings-test[role=alert]") !== null,
    "the failure",
  );
  expect(
    models?.querySelector(".settings-test[role=alert]")?.textContent,
  ).toStartWith("The server refused the key. Check the API key.");
  // Testing saved nothing.
  expect(services.generation.profile.get()?.apiKey).toBe("right-key");

  // A mistyped URL.
  await type(field("Base URL", models), `http://localhost:${server.port}`);
  await click(button("Test connection", models));
  await until(
    () => models?.querySelector(".settings-test[role=alert]") !== null,
    "the failure",
  );
  expect(
    models?.querySelector(".settings-test[role=alert]")?.textContent,
  ).toStartWith("Couldn't reach a model server");
});

test("Agent & Prompt Defaults edits what every new session starts from", async () => {
  const settings = withProfile();
  const { services } = await render("/settings", { settings });
  const defaults = section("defaults");
  expect(defaults?.textContent).toContain(
    "Every new session with Fake starts from this.",
  );
  expect(field("Step limit", defaults)?.value).toBe(String(DEFAULT_MAX_STEPS));

  await type(field("Step limit", defaults), "0");
  await click(button("Save", defaults));
  expect(defaults?.querySelector("[role=alert]")?.textContent).toContain(
    "from 1 to 100",
  );

  await type(field("System prompt", defaults), "Plan in one line.");
  await type(field("Step limit", defaults), "20");
  await click(button("Save", defaults));
  expect(defaults?.querySelector("output")?.textContent).toBe(
    "Saved as the default.",
  );
  expect(services.talk.defaults.get(PROFILE.name, "plan")).toMatchObject({
    systemPrompt: "Plan in one line.",
    maxSteps: 20,
  });
});

test("with no model set up, the defaults wait for one", async () => {
  await render("/settings");
  expect(section("defaults")?.textContent).toContain(
    "Set up a model above first",
  );
});

test("Import JSON… reads a world file into a new world and reloads", async () => {
  const source = createMemoryStorage();
  (
    await source.documents.save({
      id: "doc-1",
      title: "The storm",
      content: [{ type: "p", id: "b1", children: [{ text: "Rain." }] }],
      updatedAt: 5,
    })
  )._unsafeUnwrap();
  const file = (await exportWorld(source))._unsafeUnwrap();

  const { reloads, storage } = await render("/settings");
  await pick(file);
  await until(() => reloads.length === 1, "the reload");
  expect(section("file")?.textContent).toContain("Imported.");
  expect((await storage.documents.list())._unsafeUnwrap()).toHaveLength(1);
});

test("Import JSON… into a world with content changes nothing and points at Export", async () => {
  const storage = createMemoryStorage();
  (
    await storage.documents.save({
      id: "mine",
      title: "Mine",
      content: [],
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  const file = (await exportWorld(createMemoryStorage()))._unsafeUnwrap();
  const { reloads } = await render("/settings", { storage });
  const before = (await storage.dump())._unsafeUnwrap();
  await pick(file);
  await until(
    () => section("file")?.querySelector("[role=alert]") !== null,
    "the refusal",
  );
  expect(section("file")?.querySelector("[role=alert]")?.textContent).toContain(
    "Export as JSON",
  );
  expect((await storage.dump())._unsafeUnwrap()).toEqual(before);
  expect(reloads).toHaveLength(0);
});

test("Import JSON… is unavailable in a read-only tab", async () => {
  await render("/settings", { readOnly: true });
  const file = section("file");
  expect(button("Import JSON…", file)?.disabled).toBe(true);
  expect(button("Export as JSON", file)?.disabled).toBe(false);
  expect(file?.textContent).toContain("can’t import");
});
