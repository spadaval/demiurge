/**
 * The Settings sheet rendered (DESIGN.md, Settings): its head and sections,
 * the `/model` redirect, Test connection against a fake server, the agent
 * defaults, and import.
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
import { type Account, createAccount } from "~/account/account";
import { DEFAULT_MAX_STEPS } from "~/agent/runner";
import { streamed, streamedToolCalls } from "~/agent/stub-llm";
import { createProviderStore } from "~/generate/providers";
import type { ChatMessage, Fetch, JsonObject } from "~/llm/types";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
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
const withProfile = (profile: object = PROFILE) =>
  keyValue({ "worldcrafter:w1:backend-profile": JSON.stringify(profile) });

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
    fetch?: Fetch;
    storage?: StorageAdapter;
    readOnly?: boolean;
    account?: Account;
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
  const imports: number[] = [];
  const services: AppServices = await createAppServices({
    workspace,
    keyValue: settings,
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.account ? { account: options.account } : {}),
    layerSource: createLayerSource(),
    environment: {
      role: options.readOnly ? "reader" : "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: null,
    },
    openImport: () => imports.push(1),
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
  return { services, history, imports, storage, settings };
}

const query = <T extends Element = HTMLElement>(selector: string) =>
  container?.querySelector<T>(selector) ?? null;
const texts = (selector: string) =>
  [...(container?.querySelectorAll(selector) ?? [])].map((e) => e.textContent);
const section = (id: string) => query<HTMLElement>(`[data-section="${id}"]`);
const button = (label: string, within: HTMLElement | null) =>
  [...(within?.querySelectorAll("button") ?? [])].find(
    (b) => b.textContent === label,
  ) ?? null;
const indexLink = (label: string) => button(label, query(".settings-index"));
/** The control's accessible name, when other elements give it. */
const nameOf = (control: HTMLElement | null) =>
  control
    ?.getAttribute("aria-labelledby")
    ?.split(" ")
    .map((id) => document.getElementById(id)?.textContent)
    .join(" ");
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

test("/settings opens one Settings sheet with its head and sections in order", async () => {
  await render("/settings");
  expect(query(".settings-title")?.textContent).toBe("Settings");
  const sections = ["Models", "Worlds"];
  expect(texts(".role-toggle strong")).toEqual([
    "Writing",
    "Co-author",
    "Brainstorm",
  ]);
  expect(query(".provider-page")).toBeNull();
  expect(field("API key", section("models"))).toBeNull();
  expect(section("models")?.textContent).not.toContain("Available to");
  expect(texts(".settings-index-link")).toEqual(sections);

  expect(query(".settings-index-link[aria-current=true]")?.textContent).toBe(
    "Models",
  );
  // It is over the page, not a tab in it.
  expect(query<HTMLDialogElement>(".settings-dialog")?.open).toBe(true);
  expect(texts(".tab-strip .tab-title")).not.toContain("Settings");
  // The index moves to the section it names.
  await click(indexLink("Worlds"));
  expect(section("worlds")?.hidden).toBe(false);
  expect(section("models")?.hidden).toBe(true);
  expect(query(".settings-index-link[aria-current=true]")?.textContent).toBe(
    "Worlds",
  );
});

test("/model redirects to Settings at Providers", async () => {
  const { history } = await render("/model");
  await until(() => history.location.pathname === "/settings", "the redirect");
  expect(history.location.search).toContain("section=models");
  expect(section("models")?.querySelector("form")).not.toBeNull();
});

test("Test connection checks the form as shown, unsaved edits included, and says what it hit", async () => {
  const { services } = await render("/settings", { settings: withProfile() });
  await click(query(".provider-list button"));
  const models = query<HTMLDialogElement>(".provider-page");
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

test("Co-author edits the defaults for new sessions with the selected provider", async () => {
  const settings = withProfile();
  const { services } = await render("/settings", { settings });
  const defaults = section("defaults");
  await click(query('[data-section="defaults"] .role-toggle'));
  expect(defaults?.querySelector(".model-picker")?.textContent).toContain(
    "Fake",
  );
  expect(field("Step limit", defaults)?.value).toBe(String(DEFAULT_MAX_STEPS));

  await type(field("Step limit", defaults), "0");
  expect(defaults?.querySelector("[role=alert]")).toBeNull();
  await leave(field("Step limit", defaults));
  expect(defaults?.querySelector("[role=alert]")?.textContent).toContain(
    "from 1 to 100",
  );

  await type(field("System prompt", defaults), "Plan in one line.");
  await type(field("Step limit", defaults), "20");
  expect(defaults?.querySelector("[role=alert]")).toBeNull();
  expect(services.talk.defaults.get(PROFILE.name, "plan")).toMatchObject({
    systemPrompt: "Plan in one line.",
    maxSteps: 20,
  });
});

test("agent instructions can be saved before adding any providers", async () => {
  const settings = keyValue();
  const { services } = await render("/settings?section=defaults", { settings });
  const defaults = section("defaults");
  expect(defaults?.querySelector("fieldset")?.hidden).toBe(false);
  await type(field("System prompt", defaults), "Keep it short.");
  const again = createProviderStore(settings, "w1");
  expect(
    services.talk.defaults.get(again.get().roles.agent.name, "plan")
      .systemPrompt,
  ).toBe("Keep it short.");
  await click(button("Add provider", section("models")));
  expect(section("models")?.hidden).toBe(false);
  await click(button("Save", query(".provider-page")));
  expect(services.models.agent.get()?.name).toBe(again.get().roles.agent.name);
});

/** Moves the focus off a field, which is when what is wrong is said. */
async function leave(input: Element | null) {
  await act(async () => {
    input?.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
}

async function choose(
  select: HTMLSelectElement | null | undefined,
  value: string,
) {
  if (!select) throw new Error("no selector");
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

async function addModel(value: string) {
  await click(button("Add model", query(".provider-page")));
  await type(
    query<HTMLInputElement>(".provider-model:last-of-type input"),
    value,
  );
}
async function pick(
  role: HTMLElement | null,
  provider?: string,
  model?: string,
) {
  if (!role) throw new Error("missing role");
  await click(role.querySelector(".model-picker"));
  if (!provider) return click(button("Off", role));
  const byLabel = (selector: string, value: string) =>
    [...role.querySelectorAll<HTMLButtonElement>(selector)].find(
      (b) => b.querySelector("span")?.textContent === value,
    ) ?? null;
  // One provider needs no filter.
  if (role.querySelector(".model-sources"))
    await click(byLabel(".model-sources button", provider));
  await click(byLabel(".model-results button", model ?? "Server default"));
}

test("model selection expands inline, returns focus and leaves other Settings controls usable", async () => {
  await render("/settings", { settings: withProfile() });
  const writing = query<HTMLButtonElement>(
    '[data-section="writing"] .model-picker',
  );
  const agent = query<HTMLButtonElement>(
    '[data-section="defaults"] .model-picker',
  );
  await click(writing);
  expect(query(".provider-page")).toBeNull();
  const panel = query('[data-section="writing"] .role-row .model-menu');
  expect(panel).not.toBeNull();
  expect(writing?.getAttribute("aria-controls")).toBe(panel?.id);
  expect(writing?.getAttribute("aria-expanded")).toBe("true");
  const search = query<HTMLInputElement>(".model-search input");
  expect(document.activeElement).toBe(search);
  // Clicks on the heading or padding can focus the panel itself.
  expect(panel?.getAttribute("tabindex")).toBe("-1");
  panel?.focus();
  expect(document.activeElement).toBe(panel);
  await act(async () => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  expect(document.activeElement).toBe(writing);
  expect(query(".model-menu")).toBeNull();
  await click(writing);
  await click(agent);
  expect(writing?.getAttribute("aria-expanded")).toBe("false");
  expect(agent?.getAttribute("aria-expanded")).toBe("true");
  expect(texts(".model-menu")).toHaveLength(1);
  await click(agent);
  expect(query(".model-menu")).toBeNull();
  await click(agent);
  await click(query(".provider-list button"));
  expect(query(".model-menu")).toBeNull();
  expect(query(".provider-page")).not.toBeNull();
});

test("NanoGPT needs only a key to save and run a Talk tool loop", async () => {
  const baseUrl = "https://api.nano-gpt.com/api/v1";
  const model = "deepseek/deepseek-v4.1-flash-1214-uncensored";
  const replies = [
    streamedToolCalls({ name: "search", args: {}, id: "lookup" }),
    streamed(["No articles yet."]),
    streamed(["Try the lighthouse."]),
  ];
  const requests: { url: string; headers: Headers; body: JsonObject }[] = [];
  const { services, settings } = await render("/settings", {
    fetch: async (url, init) => {
      const body = JSON.parse(String(init.body)) as JsonObject;
      requests.push({ url, headers: new Headers(init.headers), body });
      const respond = replies.shift();
      if (!respond) throw new Error("Unexpected request");
      return respond(body);
    },
  });
  await click(button("Add provider", section("models")));
  const providers = query<HTMLDialogElement>(".provider-page");
  await choose(providers?.querySelector("select"), "NanoGPT");
  expect(field("API key", providers)?.required).toBe(true);
  await type(field("API key", providers), "test-nano-key");
  await click(button("Save", providers));
  const restored = createProviderStore(settings, "w1");
  for (const role of Object.values(restored.profiles)) {
    expect(role.get()).toMatchObject({
      label: "NanoGPT",
      baseUrl,
      kind: "generic",
      model,
    });
    expect(role.get()?.layout ?? "chat").toBe("chat");
  }

  const { talk } = services;
  await act(async () => {
    const id = talk.draft({ kind: "world" });
    expect(await talk.start(id, "The coast", "Check the wiki.")).toBe(true);
    expect(await talk.send(id, "Where should we start?")).toBe(true);
  });
  expect(requests).toHaveLength(3);
  const bodies = requests.map((request) => {
    expect(request.url).toBe(`${baseUrl}/chat/completions`);
    expect(request.headers.get("authorization")).toBe("Bearer test-nano-key");
    const { body } = request;
    expect(body.model).toBe(model);
    expect(body.provider).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain("test-nano-key");
    return body;
  });
  const [first, second, third] = bodies.map((b) => b.messages as ChatMessage[]);
  if (!first || !second || !third) throw new Error("Missing chat");
  expect(bodies[0]?.tools).toContainEqual(
    expect.objectContaining({
      function: expect.objectContaining({ name: "search" }),
    }),
  );
  expect(bodies[1]?.tools).toEqual(bodies[0]?.tools);
  expect(second.slice(0, first.length)).toEqual(first);
  expect(second.slice(first.length)).toMatchObject([
    {
      role: "assistant",
      tool_calls: [{ id: "lookup", function: { name: "search" } }],
    },
    { role: "tool", tool_call_id: "lookup" },
  ]);
  expect(third.slice(0, second.length)).toEqual(second);
  expect(third.at(-1)?.content).toEndWith("Where should we start?");
  await click(query('[data-section="writing"] .role-toggle'));
  await click(query(".provider-list button"));
  await addModel("another/model");
  await click(button("Save", query(".provider-page")));
  await pick(section("writing"), "NanoGPT", "another/model");
  expect(services.generation.profile.get()?.model).toBe("another/model");
  expect(services.models.agent.get()?.model).toBe(model);
  await click(query(".provider-list button"));
  await choose(query<HTMLSelectElement>(".provider-page select"), "OpenRouter");
  expect(field("API key", query(".provider-page"))?.value).toBe("");
});

test("one key serves three searchable models independently, with guarded edits and removals", async () => {
  const settings = withProfile();
  const requests: JsonObject[] = [];
  const { services } = await render("/settings", {
    settings,
    fetch: async (_, init) => {
      requests.push(JSON.parse(String(init.body)));
      return Response.json({
        model: "alpha/tools",
        choices: [{ index: 0, message: { role: "assistant", content: "OK" } }],
      });
    },
  });
  await click(query(".provider-list button"));
  const dialog = query(".provider-page");
  await addModel("  alpha/tools ");
  await addModel("alpha/tools");
  await click(button("Save", dialog));
  expect(dialog?.querySelector("[role=alert]")?.textContent).toContain(
    "unique",
  );
  await type(
    query<HTMLInputElement>(".provider-model:last-of-type input"),
    "beta/ideas",
  );
  await click(button("Save", dialog));
  const agent = section("defaults");
  await click(query('[data-section="defaults"] .model-picker'));
  const search = query<HTMLInputElement>(".model-search input");
  await type(search, "absent");
  expect(query(".model-results output")?.textContent).toContain("No matching");
  await type(search, "TOOLS");
  expect(query(".model-results button")?.textContent).toBe("alpha/tools");
  await act(async () => {
    search?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  expect(query(".model-menu")).toBeNull();
  expect(document.activeElement).toBe(
    query('[data-section="defaults"] .model-picker'),
  );
  expect(services.models.agent.get()?.model).toBe("alpha/tools");
  await click(button("Test connection", agent));
  await until(() => requests.length > 0, "model probe");
  expect(requests[0]?.model).toBe("alpha/tools");
  expect(requests[0]).not.toHaveProperty("extraModels");
  await pick(section("ideas"), "Fake", "beta/ideas");
  const restored = createProviderStore(settings, "w1");
  expect(restored.get().providers).toHaveLength(1);
  expect(restored.profiles.prose.get()?.model).toBe("fake-model");
  expect(restored.profiles.agent.get()?.model).toBe("alpha/tools");
  expect(restored.profiles.ideas.get()?.model).toBe("beta/ideas");
  expect(restored.profiles.agent.get()).not.toHaveProperty("extraModels");
  expect(
    settings.getItem("worldcrafter:w1:backend-profile")?.split("right-key"),
  ).toHaveLength(2);
  await click(query(".provider-list button"));
  await click(query('.provider-model [aria-label="Remove model alpha/tools"]'));
  await click(button("Save", query(".provider-page")));
  expect(query(".provider-page [role=alert]")?.textContent).toContain(
    "Co-author",
  );
  await click(button("Cancel", query(".provider-page")));
  await pick(agent);
  await click(query(".provider-list button"));
  await click(query('.provider-model [aria-label="Remove model alpha/tools"]'));
  await click(button("Make default", query(".provider-page")));
  await click(button("Save", query(".provider-page")));
  const updated = createProviderStore(settings, "w1");
  expect(updated.profiles.prose.get()?.model).toBe("beta/ideas");
  expect(updated.profiles.agent.get()).toBeNull();
  expect(updated.get().providers[0]?.extraModels).toEqual(["fake-model"]);
});

test("choose a second provider for one role and remember both models on reload", async () => {
  const settings = withProfile();
  const { services } = await render("/settings", { settings });
  const agent = section("defaults");
  await click(query('[data-section="defaults"] .role-toggle'));
  await type(field("System prompt", agent), "Explain changes.");
  await click(button("Add provider", section("models")));
  const providers = query<HTMLDialogElement>(".provider-page");
  await type(field("Name", providers), "Second");
  await type(field("Default model", providers), "alternate");
  await addModel("tools");
  await click(button("Save", providers));
  const other = services.models.providers
    .get()
    .providers.find((p) => p.label === "Second");
  if (!other) throw new Error("missing provider");
  expect(services.models.agent.get()?.model).toBe(PROFILE.model);
  expect(query(".provider-page")).toBeNull();
  expect(field("System prompt", agent)?.value).toBe("Explain changes.");
  await click(query('[data-section="defaults"] .model-picker'));
  const search = query<HTMLInputElement>(".model-search input");
  await type(search, "tools");
  expect(query(".model-results button")).toBeNull();
  await click(button("All providers", query(".model-sources")));
  expect(search?.value).toBe("tools");
  expect(texts(".model-results button")).toEqual(["tools"]);
  await click(query(".model-results button"));
  await type(field("Temperature", agent), "0.4");
  await type(field("Top P", agent), "0.6");
  expect(services.models.agent.get()).toMatchObject({
    name: PROFILE.name,
    model: "tools",
    sampler: { temperature: 0.4, top_p: 0.6 },
  });
  expect(services.models.ideas.get()?.model).toBe(PROFILE.model);
  expect(services.generation.profile.get()?.model).toBe(PROFILE.model);
  const restored = createProviderStore(settings, "w1");
  expect(restored.get().roles.ideas.models).toHaveLength(1);
  expect(restored.get().providers[1]?.extraModels).toEqual(["tools"]);
  expect(restored.get().roles.agent.models).toHaveLength(2);
  expect(restored.profiles.agent.get()).toEqual(services.models.agent.get());
  await pick(agent, "Fake", "fake-model");
  expect(services.models.agent.get()?.model).toBe(PROFILE.model);
  expect(field("System prompt", agent)?.value).toBe("Explain changes.");
  // Each role remembers its sampling for each provider.
  await pick(agent, "Second", "tools");
  expect(agent?.querySelector(".model-picker")?.textContent).toContain("tools");
  expect(field("Temperature", agent)?.value).toBe("0.4");
});

const pressEscape = () =>
  new KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
  });

test("Cancel and Escape leave only the provider's page", async () => {
  const { services } = await render("/settings", { settings: withProfile() });
  await click(query(".provider-list button"));
  await type(field("API key", query(".provider-page")), "draft-key");
  await click(button("Cancel", query(".provider-page")));
  expect(query(".provider-page")).toBeNull();
  await click(button("Add provider", section("models")));
  expect(field("API key", query(".provider-page"))?.value).toBe("");
  await act(async () => {
    query(".provider-page")?.dispatchEvent(pressEscape());
  });
  expect(query(".provider-page")).toBeNull();
  expect(query<HTMLDialogElement>(".settings-dialog")?.open).toBe(true);
  expect(services.generation.profile.get()?.apiKey).toBe("right-key");
  expect(services.models.providers.get().providers).toHaveLength(1);
});

test("a refused provider is marked at the field that stops it, and Escape keeps what was typed", async () => {
  await render("/settings", { settings: withProfile() });
  await click(query(".provider-list button"));
  const dialog = () => query(".provider-page");
  await type(field("Name", dialog()), "");
  await click(button("Save", dialog()));
  const name = field("Name", dialog());
  expect(name?.getAttribute("aria-invalid")).toBe("true");
  expect(document.activeElement === name).toBe(true);
  const says = document.getElementById(
    name?.getAttribute("aria-describedby") ?? "",
  );
  expect(says?.textContent).toBeTruthy();

  await type(name, "Renamed");
  expect(name?.getAttribute("aria-invalid")).toBeNull();
  await act(async () => {
    dialog()?.dispatchEvent(pressEscape());
  });
  expect(field("Name", dialog())?.value).toBe("Renamed");
  expect(dialog()?.textContent).toContain("Save what you changed");
});

test("closing Settings keeps a provider's unsaved changes, from another section too", async () => {
  await render("/settings", { settings: withProfile() });
  await click(query(".provider-list button"));
  await type(field("Name", query(".provider-page")), "Renamed");
  await click(button("Worlds", query(".settings-index")));
  expect(section("models")?.hidden).toBe(true);
  await click(query('[aria-label="Close Settings"]'));
  expect(query<HTMLDialogElement>(".settings-dialog")?.open).toBe(true);
  expect(section("models")?.hidden).toBe(false);
  expect(query(".provider-page")?.textContent).toContain(
    "Save what you changed",
  );
  expect(field("Name", query(".provider-page"))?.value).toBe("Renamed");
  // Dropped on purpose, nothing holds Settings open.
  await click(button("Cancel", query(".provider-page")));
  await click(query('[aria-label="Close Settings"]'));
  expect(query(".settings-dialog")).toBeNull();
});

test("Off survives reload, keeps overrides and allows removing an unused provider", async () => {
  const { settings, services } = await render("/settings", {
    settings: withProfile(),
  });
  const agent = section("defaults");
  await click(query('[data-section="defaults"] .role-toggle'));
  await click(query(".provider-list button"));
  await addModel("tools");
  await click(button("Save", query(".provider-page")));
  await pick(agent, "Fake", "tools");
  await type(field("Temperature", agent), "0.6");
  await pick(agent);
  await click(query('[data-section="defaults"] .role-toggle'));
  expect(agent?.querySelector<HTMLElement>(".role-details")?.hidden).toBe(true);
  expect(agent?.querySelector(".unsaved")).toBeNull();
  await click(query('[data-section="defaults"] .role-toggle'));
  expect(createProviderStore(settings, "w1").profiles.agent.get()).toBeNull();
  expect(services.generation.profile.get()?.apiKey).toBe("right-key");
  await pick(agent, "Fake", "tools");
  expect(agent?.querySelector(".model-picker")?.textContent).toContain("tools");
  expect(services.models.agent.get()).toMatchObject({
    model: "tools",
    sampler: { temperature: 0.6 },
  });
  await click(query(".provider-list button"));
  expect(button("Remove provider", query(".provider-page"))).toBeNull();
  await click(button("Cancel", query(".provider-page")));
  for (const id of ["writing", "defaults", "ideas"]) {
    await pick(section(id));
  }
  await click(query(".provider-list button"));
  await click(button("Remove provider", query(".provider-page")));
  await click(button("Confirm removal", query(".provider-page")));
  expect(createProviderStore(settings, "w1").get().providers).toHaveLength(0);
  expect(settings.getItem("worldcrafter:w1:backend-profile")).not.toContain(
    "right-key",
  );
  await click(button("Add provider", section("models")));
  await click(button("Save", query(".provider-page")));
  for (const role of Object.values(
    createProviderStore(settings, "w1").profiles,
  ))
    expect(role.get()?.label).toBe("Local model");
});

test("read-only settings show assignments but cannot save providers or roles", async () => {
  await render("/settings", { settings: withProfile(), readOnly: true });
  await click(query(".provider-list button"));
  expect(query(".provider-page fieldset")?.hasAttribute("disabled")).toBe(true);
  expect(button("Save", query(".provider-page"))?.disabled).toBe(true);
  await click(button("Cancel", query(".provider-page")));
  for (const id of ["defaults", "ideas", "writing"]) {
    expect(
      section(id)?.querySelector<HTMLButtonElement>(".model-picker")?.disabled,
    ).toBe(true);
    expect(section(id)?.querySelector("fieldset")?.disabled).toBe(true);
  }
  expect(button("Add provider", section("models"))?.disabled).toBe(true);
});

test("role changes save as they are typed, and an invalid one waits and says why", async () => {
  const { services, settings } = await render("/settings?section=writing", {
    settings: withProfile(),
  });
  const writing = section("writing");
  const stored = () => createProviderStore(settings, "w1").profiles.prose.get();
  await type(field("Writing guidance", writing), "Plain words. ");
  expect(stored()?.guidance?.trim()).toBe("Plain words.");
  expect(field("Writing guidance", writing)?.value).toBe("Plain words. ");
  await choose(writing?.querySelector("select"), "completion");
  expect(stored()?.layout).toBe("completion");
  expect(stored()?.guidance?.trim()).toBe("Plain words.");

  await type(field("Sampler JSON", writing), "{");
  expect(writing?.querySelector("[role=alert]")).toBeNull();
  await leave(field("Sampler JSON", writing));
  expect(writing?.querySelector("[role=alert]")?.textContent).toContain(
    "valid JSON",
  );
  // Said beside the name, not run into it.
  const toggle = writing?.querySelector<HTMLElement>(".role-toggle") ?? null;
  expect(nameOf(toggle)).toBe("Writing");
  expect(
    document.getElementById(toggle?.getAttribute("aria-describedby") ?? "")
      ?.textContent,
  ).toContain("Not saved");
  await click(query('[data-section="ideas"] .role-toggle'));
  await click(query('[data-section="writing"] .role-toggle'));
  expect(field("Sampler JSON", writing)?.value).toBe("{");
  expect(services.generation.profile.get()?.sampler).toEqual(PROFILE.sampler);
  await type(field("Sampler JSON", writing), '{"seed":7}');
  expect(writing?.querySelector("[role=alert]")).toBeNull();
  expect(services.generation.profile.get()?.sampler).toEqual({
    temperature: 0.8,
    seed: 7,
  });
});

test("a llama.cpp role has XTC and DRY fields, and a saved JSON value moves into its field", async () => {
  const provider = {
    ...PROFILE,
    kind: "llamacpp",
    sampler: { temperature: 0.8, dry_multiplier: 0.8, seed: 7 },
  };
  const { services } = await render("/settings?section=writing", {
    settings: withProfile(provider),
  });
  const writing = section("writing");
  const sent = () => services.generation.profile.get()?.sampler;
  expect(field("DRY multiplier", writing)?.value).toBe("0.8");
  expect(JSON.parse(field("Sampler JSON", writing)?.value ?? "")).toEqual({
    seed: 7,
  });
  await type(field("XTC probability", writing), "0.5");
  await type(field("DRY multiplier", writing), "");
  await type(field("Repetition penalty", writing), "1.1");
  expect(sent()).toEqual({
    temperature: 0.8,
    seed: 7,
    xtc_probability: 0.5,
    repeat_penalty: 1.1,
  });
  await type(field("XTC probability", writing), "5");
  await leave(field("XTC probability", writing));
  expect(writing?.querySelector("[role=alert]")?.textContent).toBe(
    "Not saved. Use a number from 0 to 1 for XTC probability.",
  );
  expect(sent()?.xtc_probability).toBe(0.5);
  // A bad sampler holds up no other one, and stays as it was typed.
  await type(field("XTC threshold", writing), "0.1");
  await leave(field("XTC threshold", writing));
  expect(sent()).toMatchObject({ xtc_probability: 0.5, xtc_threshold: 0.1 });
  expect(field("XTC probability", writing)?.value).toBe("5");
});

test("an unusable field holds up no other field, and stays said while another is typed in", async () => {
  const { services } = await render("/settings?section=writing", {
    settings: withProfile(),
  });
  const writing = section("writing");
  const saved = () => services.generation.profile.get();
  const alert = () => writing?.querySelector("[role=alert]")?.textContent;
  await type(field("Temperature", writing), "warm");
  expect(alert()).toBeUndefined();
  await leave(field("Temperature", writing));
  expect(alert()).toContain("for Temperature");
  await type(field("Context window", writing), "16384");
  expect(saved()).toMatchObject({
    contextTokens: 16384,
    sampler: PROFILE.sampler,
  });
  expect(alert()).toContain("for Temperature");
  await leave(field("Context window", writing));
  expect(field("Temperature", writing)?.value).toBe("warm");
  await type(field("Temperature", writing), "0.5");
  expect(saved()?.sampler).toEqual({ temperature: 0.5 });
  expect(saved()?.contextTokens).toBe(16384);
});

test("an unusable context window holds up no other field, nor a test of the connection", async () => {
  const { services } = await render("/settings?section=writing", {
    settings: withProfile(),
  });
  const writing = section("writing");
  const saved = () => services.generation.profile.get();
  const alerts = () =>
    [...(writing?.querySelectorAll("[role=alert]") ?? [])].map(
      ({ textContent }) => textContent,
    );
  await type(field("Context window", writing), "500");
  await leave(field("Context window", writing));
  expect(alerts()).toEqual([expect.stringContaining("at least 1,024")]);
  await type(field("Temperature", writing), "0.5");
  await leave(field("Temperature", writing));
  await choose(writing?.querySelector("select"), "completion");
  await leave(writing?.querySelector("select") ?? null);
  await type(field("Sampler JSON", writing), '{"seed":7}');
  await leave(field("Sampler JSON", writing));
  expect(saved()?.sampler).toEqual({ temperature: 0.5, seed: 7 });
  expect(saved()?.layout).toBe("completion");
  expect(saved()?.contextTokens).toBeUndefined();
  expect(field("Context window", writing)?.value).toBe("500");
  // What is saved is what is tested. The fake server only knows chat.
  await choose(writing?.querySelector("select"), "chat");
  await click(button("Test connection", writing));
  await until(
    () => (writing?.textContent ?? "").includes("Connected."),
    "the test",
  );
  expect(alerts()).toEqual([expect.stringContaining("at least 1,024")]);
});

test("a model chosen in a closed row is saved at once and leaves the row closed", async () => {
  const { services } = await render("/settings", { settings: withProfile() });
  const writing = section("writing");
  const details = () => writing?.querySelector<HTMLElement>(".role-details");
  expect(button("Save", writing)).toBeNull();
  expect(details()?.hidden).toBe(true);
  await pick(writing);
  expect(services.generation.profile.get()).toBeNull();
  expect(details()?.hidden).toBe(true);
});

test("the temperature slider and its number are one value", async () => {
  const { services } = await render("/settings?section=writing", {
    settings: withProfile(),
  });
  const writing = section("writing");
  const slider = writing?.querySelector<HTMLInputElement>("input[type=range]");
  await type(slider ?? null, "1.4");
  expect(field("Temperature", writing)?.value).toBe("1.4");
  expect(services.generation.profile.get()?.sampler.temperature).toBe(1.4);
  await type(field("Temperature", writing), "0.3");
  expect(slider?.value).toBe("0.3");
  // Emptied, the server decides, and the slider says it holds no value.
  await type(field("Temperature", writing), "");
  expect(slider?.hasAttribute("data-unset")).toBe(true);
});

test("the arrow keys walk the model list and come back to its search", async () => {
  await render("/settings", { settings: withProfile() });
  await click(query('[data-section="writing"] .model-picker'));
  const key = (name: string) =>
    act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: name,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
  const search = query(".model-search input");
  expect(document.activeElement).toBe(search);
  await key("ArrowDown");
  expect(document.activeElement?.textContent).toContain("fake-model");
  await key("ArrowDown");
  expect(document.activeElement?.textContent).toBe("Off");
  await key("ArrowDown");
  expect(document.activeElement?.textContent).toBe("Off");
  await key("ArrowUp");
  await key("ArrowUp");
  expect(document.activeElement).toBe(search);
});

test("Import JSON… leaves the live app for the import page", async () => {
  const { imports } = await render("/settings");
  await click(button("Import JSON…", section("worlds")));
  expect(imports).toHaveLength(1);
});

test("Import JSON… can create another world from a read-only source", async () => {
  const { services } = await render("/settings", {
    readOnly: true,
    settings: withProfile(),
  });
  const file = section("worlds");
  expect(button("Import JSON…", file)?.disabled).toBe(false);
  expect(button("Export as JSON", file)?.disabled).toBe(false);
  expect(file?.textContent).toContain("Opens as a new world");
  expect(file?.textContent).toContain("can hold text you have deleted");
  expect(file?.textContent).toContain("keys are never in it");
  // Included unless the writer says otherwise.
  const history = file?.querySelector<HTMLInputElement>("[type=checkbox]");
  expect(history?.checked).toBe(true);
  const { text } = (
    await services.worldFile.export({ history: true })
  )._unsafeUnwrap();
  expect(JSON.parse(text).version).toBe(8);
  expect(text).not.toContain("right-key");
  expect(text).not.toContain(PROFILE.baseUrl);
  await click(history ?? null);
  expect(file?.textContent).toContain("only the worldline that is open");
  // The manuscript goes out from the same place.
  expect(button("Download manuscript", file)).not.toBeNull();
});

const cancelled = async () =>
  act(async () => {
    query(".settings-dialog")?.dispatchEvent(
      new Event("cancel", { cancelable: true }),
    );
  });
const press = async (key: string, init: KeyboardEventInit = {}) =>
  act(async () => {
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    );
  });

test("Settings opens over the page and closes back to it, leaving nothing in Back", async () => {
  const { history, services } = await render("/settings");
  const { workspace } = services;
  // Opened by its address, it has the world's own page underneath.
  await click(query('[aria-label="Close Settings"]'));
  await until(() => query(".settings-dialog") === null, "the close");
  expect(history.location.pathname).not.toBe("/settings");

  await act(async () => workspace.commands.showTab("sheet:trash"));
  await until(() => history.location.pathname === "/trash", "the page");
  const tabs = workspace.tabs.get();
  const page = query(".pane");
  await press(",", { ctrlKey: true });
  await until(() => query(".settings-dialog") !== null, "the shortcut");
  await click(button("Worlds", query(".settings-index")));
  expect(section("worlds")?.hidden).toBe(false);
  expect(history.location.search).toContain("section=worlds");
  expect(workspace.tabs.get()).toBe(tabs);
  expect(query(".pane")).toBe(page);
  await cancelled();
  await until(() => query(".settings-dialog") === null, "Escape");
  expect(history.location.pathname).toBe("/trash");
  expect(workspace.tabs.get()).toBe(tabs);
});

test("a Settings tab saved by an older build is dropped", async () => {
  const settings = keyValue({
    "worldcrafter:w1:tabs": JSON.stringify({
      panes: [
        {
          id: "p1",
          open: ["sheet:trash", "sheet:settings"],
          active: "sheet:settings",
          size: 1,
        },
        {
          id: "p2",
          open: ["sheet:settings"],
          active: "sheet:settings",
          size: 1,
        },
      ],
      activePaneId: "p2",
    }),
  });
  const { services } = await render("/settings", { settings });
  expect(services.workspace.tabs.get()).toMatchObject({
    open: ["sheet:trash"],
    active: "sheet:trash",
  });
});

const accountAnswering = (answer: () => Response, went: string[] = []) =>
  createAccount({
    fetch: async () => answer(),
    here: () => "https://app.test/#/settings",
    go: (url) => void went.push(url),
    save: async () => undefined,
  });
const sectionNames = () =>
  [...(container?.querySelectorAll(".settings-index-link") ?? [])].map(
    (b) => b.textContent,
  );
const worldsSection = () =>
  container?.querySelector<HTMLElement>("[data-section=worlds]");

test.each([
  "file",
  "sync",
  "account",
])("an old link to %s opens Worlds, on a site without accounts too", async (old) => {
  await render(`/settings?section=${old}`, {
    account: accountAnswering(() => new Response("", { status: 404 })),
  });
  await until(
    () => !worldsSection()?.textContent?.includes("Checking"),
    "the account",
  );
  expect(sectionNames()).toEqual(["Models", "Worlds"]);
  expect(worldsSection()?.hidden).toBe(false);
  expect(worldsSection()?.textContent).not.toContain("Sign");
  expect(worldsSection()?.textContent).toContain("Only on this device");
});

test("Account says who is signed in, and signs in from there", async () => {
  const went: string[] = [];
  let answer = () => new Response("", { status: 401 });
  const account = accountAnswering(() => answer(), went);
  await render("/settings?section=worlds", { account });
  await until(
    () => worldsSection()?.textContent?.includes("Not signed in") === true,
    "the account",
  );
  expect(worldsSection()?.hidden).toBe(false);
  await act(async () => worldsSection()?.querySelector("button")?.click());
  expect(went).toEqual([
    `/api/sign-in?to=${encodeURIComponent("/#/settings")}`,
  ]);
  answer = () => Response.json({ email: "writer@example.com" });
  await act(() => account.check());
  expect(worldsSection()?.textContent).toContain("writer@example.com");
  expect(worldsSection()?.querySelector("button")?.textContent).toBe(
    "Sign out",
  );
});

test("the Co-author preset is opt-in and can be replaced with custom instructions", async () => {
  const { services } = await render("/settings?section=defaults", {
    settings: keyValue(),
  });
  const defaults = section("defaults");
  const preset = defaults?.querySelector<HTMLSelectElement>(
    'select[id$="-preset"]',
  );
  if (!preset) throw new Error("No prompt preset");
  const select = (name: string) =>
    act(async () => {
      preset.value = name;
      preset.dispatchEvent(new Event("change", { bubbles: true }));
    });
  const stored = () =>
    services.talk.defaults.get(
      services.models.providers.get().roles.agent.name,
      "plan",
    ).systemPrompt;
  expect(preset.value).toBe("Co-author");
  await select("Story Sketch / Brainstorm");
  expect(stored()).toContain("# Finding a story");
  await select("Co-author");
  expect(stored()).not.toContain("# Finding a story");
  await type(field("System prompt", defaults), "Keep this custom prompt.");
  expect(preset.value).toBe("");
  expect(stored()).toBe("Keep this custom prompt.");
  // Choosing a preset preserves the custom prompt for Undo and Custom re-selection.
  await select("Story Sketch / Brainstorm");
  expect(stored()).toContain("# Finding a story");
  const customOption =
    preset.querySelector<HTMLOptionElement>('option[value=""]');
  expect(customOption?.disabled).toBe(false);
  await click(button("Undo", defaults));
  expect(preset.value).toBe("");
  expect(stored()).toBe("Keep this custom prompt.");
  await select("Co-author");
  expect(stored()).not.toContain("Keep this custom prompt.");
  await select("");
  expect(preset.value).toBe("");
  expect(stored()).toBe("Keep this custom prompt.");
});
