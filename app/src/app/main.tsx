import { RouterProvider } from "@tanstack/react-router";
import { okAsync } from "neverthrow";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { Fetch } from "~/llm/types";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import type { StorageAdapter } from "~/storage/types";
import { createStorageConnection } from "~/workspace/connection";
import { requestPersistentStorage } from "~/workspace/persistence";
import { activeTab, type KeyValueStore } from "~/workspace/tabs";
import { createWorkspace, type Workspace } from "~/workspace/workspace";
import { acquireWriterLock } from "~/workspace/writer-lock";
import { createAppUpdate, readPageBuild } from "./app-update";
import type { Environment } from "./environment";
import { draftTabs, type HistorySession, openHistory } from "./history-session";
import { AppProviders } from "./hooks";
import { importUrl, startImport } from "./import-mode";
import { createLayerSource, type LayerSource } from "./layers";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
import { INBOX_TAB } from "./tab-routes";
import "./fonts";
import "./styles.css";

/** One world for now; worlds as a list come with world management. */
const WORLD_ID = "default";

interface Opened {
  readonly history?: HistorySession;
  readonly storage: StorageAdapter;
  readonly reopen: () => ReturnType<typeof openIndexedDbStorage>;
  readonly keyValue: KeyValueStore;
  readonly layerSource: LayerSource;
  readonly environment: Environment;
  /** The demo's canned model; the real world uses the global `fetch`. */
  readonly fetch?: Fetch;
}

async function openWorld(root: HTMLElement): Promise<Opened | null> {
  const [role, persistence] = await Promise.all([
    acquireWriterLock(navigator.locks, WORLD_ID),
    requestPersistentStorage(navigator.storage),
  ]);
  const open = openWorldStorage;
  const storage = await open();
  if (storage.isErr()) {
    root.textContent = `Demiurge could not open its storage: ${storage.error.kind === "failure" ? storage.error.message : storage.error.kind}`;
    return null;
  }
  return {
    history: await openHistory(databaseName, storage.value, role),
    storage: storage.value,
    reopen: open,
    keyValue: window.localStorage,
    // The story bible's apparatus needs no source here: every scene whose
    // prose a bible scene holds (New scene makes one) reads it live from
    // `bible.state` (`gloss.tsx`, `~/layers/bible.ts`). What a source adds,
    // speakers, time expressions and subtext, is the bookkeeping pass's
    // output (worldcrafter-8agg), not built yet, so a real world has none.
    layerSource: createLayerSource(),
    environment: { role, persistence, storage: "indexeddb", worldName: null },
  };
}

/**
 * `?demo` opens the synthetic demo world in memory instead of the real one
 * (`?demo&layers=all` with every layer on, `&measure` to time the layer
 * toggles, `&split` to open the World inbox in a second pane beside the
 * scene, `&generate=request|send` to press Prompt (and Send) with
 * the demo's canned model, `&stall` to stop that model half-way). Its code
 * is loaded only then.
 */
async function openDemo(params: URLSearchParams): Promise<Opened> {
  const demo = await import("~/demo/ninefold");
  const world = await demo.seedDemoWorld(WORLD_ID, {
    allLayers: params.get("layers") === "all",
    stall: params.has("stall"),
  });
  return {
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

/** The world's IndexedDB storage. */
// The name keeps the old product name: renaming it would strand existing data.
const databaseName = `worldcrafter-${WORLD_ID}`;
const openWorldStorage = () => openIndexedDbStorage({ name: databaseName });

async function start(root: HTMLElement) {
  const params = new URLSearchParams(window.location.search);
  // The import page runs alone: no service, workspace or bible is created,
  // so nothing else writes while it imports (`import-mode.tsx`).
  if (params.has("import") && !params.has("demo")) {
    await startImport(root, {
      acquireRole: () => acquireWriterLock(navigator.locks, WORLD_ID),
      openStorage: openWorldStorage,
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
    worldId: WORLD_ID,
    connection: createStorageConnection(opened.storage, opened.reopen),
    tabStore: draftTabs(opened.keyValue, opened.history?.active),
    readOnly: environment.role === "reader",
  });
  await workspace.refreshDocuments();
  if (params.has("demo") && params.has("split")) await splitDemo(workspace);
  const services = await createAppServices({
    workspace,
    keyValue: opened.keyValue,
    layerSource: opened.layerSource,
    environment,
    appUpdate,
    ...(opened.history ? { history: opened.history } : {}),
    ...(opened.fetch ? { fetch: opened.fetch } : {}),
  });
  // Save what can be saved before the tab goes away, and ask the browser to
  // warn the writer if something is still unsaved.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void workspace.flushAll();
  });
  window.addEventListener("beforeunload", (event) => {
    if (!workspace.hasUnsavedChanges()) return;
    void workspace.flushAll();
    event.preventDefault();
  });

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

/**
 * The demo split in two: the scene in the left pane, which keeps focus, and
 * the World inbox alone in a new pane to its right.
 */
async function splitDemo(workspace: Workspace) {
  const left = workspace.tabs.get().activePaneId;
  const scene = activeTab(workspace.tabs.get());
  if (scene === null) return;
  workspace.commands.splitRight(left);
  const right = workspace.tabs.get().activePaneId;
  workspace.commands.openSheet(INBOX_TAB, { paneId: right });
  await workspace.commands.closeTab(scene, { paneId: right });
  workspace.commands.focusPane(left);
}

const root = document.getElementById("root");
if (root) void start(root);
