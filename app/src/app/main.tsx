import { RouterProvider } from "@tanstack/react-router";
import { okAsync } from "neverthrow";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createAccount } from "~/account/account";
import type { Fetch } from "~/llm/types";
import type { openIndexedDbStorage } from "~/storage/indexeddb";
import type { StorageAdapter } from "~/storage/types";
import {
  openWorldRegistry,
  type WorldRegistry,
} from "~/storage/world-registry";
import { createFetchTransport } from "~/sync/transport";
import { createStorageConnection } from "~/workspace/connection";
import { requestPersistentStorage } from "~/workspace/persistence";
import type { KeyValueStore } from "~/workspace/tabs";
import { createWorkspace } from "~/workspace/workspace";
import { acquireWriterLease } from "~/workspace/writer-lock";
import { createAppUpdate, readPageBuild } from "./app-update";
import { describeStorageError, type Environment } from "./environment";
import { draftTabs, type HistorySession, openHistory } from "./history-session";
import { AppProviders } from "./hooks";
import { importUrl, startImport } from "./import-mode";
import { createLayerSource, type LayerSource } from "./layers";
import { clearOldHistory } from "./old-history";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
import { protectBrowserUnload } from "./work-guards";
import { WorldRecovery } from "./world-chooser";
import {
  createWorldManagement,
  type WorldManagement,
  worldUrl,
} from "./world-management";
import {
  openRegisteredWorld,
  pinWorldUrl,
  resolveWorld,
} from "./world-startup";
import "./fonts";
import "./styles.css";
import "./controls.css";
import "./masthead.css";
import "./shell.css";
import "./document.css";
import "./slip.css";
import "./collections.css";
import "./inspector.css";
import "./dossier.css";
import "./settings.css";

/** Saves the open world before the page is left; there may be none yet. */
let save = async (): Promise<unknown> => undefined;

/** The server, which a site may not have (`account/account.ts`). */
const server = {
  account: createAccount({
    fetch: (url, init) => fetch(url, init),
    here: () => window.location.href,
    go: (url) => window.location.assign(url),
    save: () => save(),
  }),
  transport: createFetchTransport({ fetch: (url, init) => fetch(url, init) }),
};

interface Opened {
  readonly worldId: string;
  readonly worlds?: WorldManagement;
  readonly history?: HistorySession;
  readonly storage: StorageAdapter;
  readonly reopen: () => ReturnType<typeof openIndexedDbStorage>;
  readonly keyValue: KeyValueStore;
  readonly layerSource: LayerSource;
  readonly environment: Environment;
  /** The demo's canned model; the real world uses the global `fetch`. */
  readonly fetch?: Fetch;
}

function recovery(
  root: HTMLElement,
  registry: WorldRegistry,
  problem?: string,
) {
  createRoot(root).render(
    <WorldRecovery
      worlds={createWorldManagement({
        registry,
        locks: navigator.locks,
        keyValue: window.localStorage,
        server,
      })}
      {...(problem ? { problem } : {})}
    />,
  );
}

function registryFailure(root: HTMLElement, message: string) {
  createRoot(root).render(
    <main className="world-landing">
      <div className="world-landing-inner">
        <h1>Your worlds could not open.</h1>
        <p className="notice notice-error" role="alert">
          {message}
        </p>
        <p>
          Keep other writing tabs open. Allow browser storage, or close tabs
          blocking a storage upgrade, then try again.
        </p>
        <button
          type="button"
          className="button"
          onClick={() => window.location.reload()}
        >
          Try again
        </button>
      </div>
    </main>,
  );
}

async function resolveStartup(root: HTMLElement) {
  const registry = await openWorldRegistry();
  if (registry.isErr()) {
    registryFailure(root, describeStorageError(registry.error));
    return null;
  }
  if (new URLSearchParams(window.location.search).has("worlds")) {
    recovery(root, registry.value);
    return null;
  }
  const resolved = await resolveWorld(
    new URL(window.location.href),
    registry.value,
  );
  if (resolved.isErr()) {
    recovery(
      root,
      registry.value,
      resolved.error.kind === "world_unavailable"
        ? resolved.error.message
        : describeStorageError(resolved.error),
    );
    return null;
  }
  window.history.replaceState(
    null,
    "",
    pinWorldUrl(new URL(window.location.href), resolved.value.id),
  );
  return { registry: registry.value, world: resolved.value };
}

async function openWorld(root: HTMLElement): Promise<Opened | null> {
  const selected = await resolveStartup(root);
  if (!selected) return null;
  const { registry, world } = selected;
  const [lease, persistence] = await Promise.all([
    acquireWriterLease(navigator.locks, world.id),
    requestPersistentStorage(navigator.storage),
  ]);
  if (lease.problem) {
    await lease.release();
    recovery(root, registry, lease.problem);
    return null;
  }
  const role = lease.role;
  const opened = await openRegisteredWorld(registry, world, role);
  if (opened.isErr()) {
    await lease.release();
    recovery(root, registry, describeStorageError(opened.error));
    return null;
  }
  const { storage, reopen } = opened.value;
  // First, because a version switch goes on from the place the writer saw.
  const history = await openHistory(storage, role, world.id);
  await clearOldHistory(storage, role);
  return {
    worldId: world.id,
    worlds: createWorldManagement({
      registry,
      current: { id: world.id, role },
      locks: navigator.locks,
      keyValue: window.localStorage,
      server,
    }),
    history,
    storage,
    reopen,
    keyValue: window.localStorage,
    // The story bible's apparatus needs no source here: every scene whose
    // prose a bible scene holds (New scene makes one) reads it live from
    // `bible.state` (`gloss.tsx`, `~/layers/bible.ts`). What a source adds,
    // speakers, time expressions and subtext, is the bookkeeping pass's
    // output (worldcrafter-8agg), not built yet, so a real world has none.
    layerSource: createLayerSource(),
    environment: {
      role,
      persistence,
      storage: "indexeddb",
      worldName: opened.value.world.name,
    },
  };
}

/**
 * `?demo` opens the synthetic demo world in memory instead of the real one
 * (`?demo&layers=all` with every layer on, `&measure` to time the layer
 * toggles, `&generate=request|send` to press Prompt (and Send) with
 * the demo's canned model, `&stall` to stop that model half-way, `&refuse`
 * to have it refuse to answer, and `&agent` for a paragraph a co-author
 * wrote). Its code is loaded only then.
 */
async function openDemo(params: URLSearchParams): Promise<Opened> {
  const demo = await import("~/demo/ninefold");
  const world = await demo.seedDemoWorld("default", {
    allLayers: params.get("layers") === "all",
    stall: params.has("stall"),
    refuse: params.has("refuse"),
    agent: params.has("agent"),
  });
  return {
    worldId: "default",
    storage: world.storage,
    reopen: () => okAsync(world.storage),
    keyValue: world.tabStore,
    layerSource: world.layerSource,
    fetch: world.fetch,
    environment: {
      role: "writer",
      persistence: "granted",
      storage: "memory",
      worldName: demo.DEMO_WORLD_NAME,
    },
  };
}

// Only the built app ships a versioned shell. Start listening early so this
// tab answers service worker build probes even during startup or import mode.
// A failed install or update check must never prevent opening a local manuscript.
const appUpdate = createAppUpdate({ pageBuild: readPageBuild() });
appUpdate.start();

async function start(root: HTMLElement) {
  const params = new URLSearchParams(window.location.search);
  // The import page runs alone: no service, workspace or bible is created,
  // so nothing else writes while it imports (`import-mode.tsx`).
  if (params.has("import") && !params.has("demo")) {
    const registry = await openWorldRegistry();
    if (registry.isErr()) {
      registryFailure(root, describeStorageError(registry.error));
      return;
    }
    await startImport(root, {
      worlds: createWorldManagement({
        registry: registry.value,
        locks: navigator.locks,
      }),
      open: (id) => window.location.replace(worldUrl(window.location.href, id)),
      leave: () =>
        window.location.replace(importUrl(window.location.href, false)),
    });
    return;
  }
  const opened = params.has("demo")
    ? await openDemo(params)
    : await openWorld(root);
  if (!opened) return;
  const { environment } = opened;
  const workspace = createWorkspace({
    worldId: opened.worldId,
    connection: createStorageConnection(opened.storage, opened.reopen),
    tabStore: draftTabs(opened.keyValue, opened.history?.tabs),
    readOnly: environment.role === "reader",
  });
  save = () => workspace.flushAll();
  await workspace.refreshDocuments();
  const services = await createAppServices({
    workspace,
    keyValue: opened.keyValue,
    layerSource: opened.layerSource,
    environment,
    appUpdate,
    ...(opened.worlds ? { worlds: opened.worlds } : {}),
    ...(opened.history ? { history: opened.history } : {}),
    ...(opened.fetch ? { fetch: opened.fetch } : {}),
    // Nothing in the demo is kept, so it has nobody to belong to.
    ...(params.has("demo")
      ? {}
      : {
          account: server.account,
          transport: server.transport,
        }),
  });
  void services.sync.start();
  // Save what can be saved before the tab goes away, and ask the browser to
  // warn the writer if something is still unsaved.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void workspace.flushAll();
  });
  protectBrowserUnload(services);

  const router = createAppRouter(workspace);
  createRoot(root).render(
    <StrictMode>
      <AppProviders services={services}>
        <RouterProvider router={router} />
      </AppProviders>
    </StrictMode>,
  );

  if (params.has("demo") && params.has("generate")) {
    const { driveGeneration } = await import("~/demo/generate");
    void driveGeneration(params.get("generate") ?? "request");
  }

  if (params.has("demo") && params.has("measure")) {
    const { measureLayerToggles } = await import("~/demo/measure");
    void measureLayerToggles(document);
  }
}

const root = document.getElementById("root");
if (root) void start(root);
