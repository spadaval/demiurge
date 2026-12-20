import { createStore, type Store } from "~/workspace/store";

export const BUILD_META_NAME = "demiurge-build";

const DEFAULT_CHECK_COOLDOWN_MS = 5_000;
const DEFAULT_QUERY_TIMEOUT_MS = 1_000;

export interface UpdateState {
  /** Active service worker build when it differs from this tab's build. */
  readonly availableBuild: string | null;
  /** The build the writer deferred with "Later", so a newer release notifies again. */
  readonly dismissedBuild: string | null;
  /** True while flushing pending saves before reloading this tab. */
  readonly reloading: boolean;
  /** Why the last reload attempt was stopped before navigating. */
  readonly blockedReason: string | null;
}

/** Returns a human-readable reason to block reloading, or null when safe. */
export type ReloadGuard = () => string | null;

export interface UpdatePersistence {
  flush(): Promise<void>;
  hasUnsavedChanges(): boolean;
}

export interface WorkerLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
}
export interface RegistrationLike {
  update(): Promise<unknown>;
}

export interface ServiceWorkerContainerLike {
  readonly controller: WorkerLike | null;
  register(
    scriptURL: string,
    options?: RegistrationOptions,
  ): Promise<RegistrationLike>;
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
}

export interface AppUpdateOptions {
  readonly pageBuild: string | null;
  readonly serviceWorker?: ServiceWorkerContainerLike | null;
  readonly protocol?: string;
  readonly doc?: Pick<
    Document,
    "visibilityState" | "addEventListener" | "removeEventListener"
  >;
  readonly win?: Pick<Window, "addEventListener" | "removeEventListener">;
  readonly reload?: () => void;
  readonly now?: () => number;
  readonly checkCooldownMs?: number;
  readonly queryTimeoutMs?: number;
  readonly onError?: (message: string, error: unknown) => void;
}

export interface AppUpdate {
  readonly state: Store<UpdateState>;
  /** Registers the service worker and starts watching for updates. */
  start(): void;
  /** Stops all event listeners. */
  dispose(): void;
  /** Checks for a newer service worker and compares its active build. */
  checkForUpdate(options?: { readonly force?: boolean }): Promise<void>;
  /** Connects workspace persistence so reloads flush and verify saves first. */
  setPersistence(persistence: UpdatePersistence): void;
  /** Registers a check that prevents destructive reloads while work is in flight. */
  addGuard(guard: ReloadGuard): () => void;
  /** Flushes saves, checks guards, and reloads just this tab at its current URL. */
  reload(): Promise<boolean>;
  /** Shared guards; true from the action keeps the page inert until navigation. */
  leave(
    action: () => undefined | boolean | Promise<undefined | boolean>,
  ): Promise<boolean>;
  /** Defers the current update notice until a subsequent release activates. */
  dismiss(): void;
}

const INITIAL_STATE: UpdateState = {
  availableBuild: null,
  dismissedBuild: null,
  reloading: false,
  blockedReason: null,
};

/** Reads the build digest stamped into `index.html` by `scripts/offline.ts`. */
export function readPageBuild(): string | null {
  return (
    document.querySelector<HTMLMetaElement>(`meta[name="${BUILD_META_NAME}"]`)
      ?.content || null
  );
}

function queryWorkerBuild(
  worker: WorkerLike | null | undefined,
  timeoutMs: number,
): Promise<string | null> {
  if (!worker || typeof MessageChannel === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    let settled = false;
    const finish = (build: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      channel.port1.onmessage = null;
      channel.port1.close();
      resolve(build);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    channel.port1.onmessage = (event) => {
      const data: unknown = event.data;
      const build =
        data &&
        typeof data === "object" &&
        "build" in data &&
        typeof data.build === "string"
          ? data.build
          : null;
      finish(build);
    };
    try {
      worker.postMessage({ type: "demiurge:client-ready" }, [channel.port2]);
    } catch {
      finish(null);
    }
  });
}

export function createAppUpdate(options: AppUpdateOptions): AppUpdate {
  const { pageBuild } = options;
  const serviceWorker: ServiceWorkerContainerLike | null =
    options.serviceWorker !== undefined
      ? options.serviceWorker
      : typeof navigator !== "undefined" && "serviceWorker" in navigator
        ? navigator.serviceWorker
        : null;
  const protocol =
    options.protocol ??
    (typeof location !== "undefined" ? location.protocol : "https:");
  const doc =
    options.doc ?? (typeof document !== "undefined" ? document : undefined);
  const win =
    options.win ?? (typeof window !== "undefined" ? window : undefined);
  const reloadPage =
    options.reload ??
    (() => {
      if (typeof window !== "undefined") window.location.reload();
    });
  const now = options.now ?? Date.now;
  const checkCooldownMs = options.checkCooldownMs ?? DEFAULT_CHECK_COOLDOWN_MS;
  const queryTimeoutMs = options.queryTimeoutMs ?? DEFAULT_QUERY_TIMEOUT_MS;
  const onError =
    options.onError ??
    ((message: string, error: unknown) => console.warn(message, error));

  const state = createStore<UpdateState>(INITIAL_STATE);
  const guards = new Set<ReloadGuard>();
  let persistence: UpdatePersistence | null = null;
  let started = false;
  let disposed = false;
  let registration: RegistrationLike | null = null;
  let checking: Promise<void> | null = null;
  let lastCheckAt = Number.NEGATIVE_INFINITY;

  const observeActiveBuild = (build: string | null) => {
    if (disposed || !pageBuild || !build) return;
    const current = state.get();
    if (build === pageBuild) {
      if (current.availableBuild !== null || current.blockedReason !== null) {
        state.set({
          ...current,
          availableBuild: null,
          blockedReason: null,
        });
      }
      return;
    }
    if (current.availableBuild !== build) {
      state.set({
        ...current,
        availableBuild: build,
        blockedReason: null,
      });
    }
  };

  // The controlling worker serves the next reload. Ignore delayed replies
  // from one that lost control during activation.
  const inspectActiveWorker = async () => {
    const target = serviceWorker?.controller;
    if (!target) return;
    const build = await queryWorkerBuild(target, queryTimeoutMs);
    if (target === serviceWorker?.controller) observeActiveBuild(build);
  };

  const checkForUpdate = async ({ force = false } = {}) => {
    if (disposed || !started || !serviceWorker) return;
    if (checking) return checking;
    if (!force && now() - lastCheckAt < checkCooldownMs) return;
    lastCheckAt = now();
    void inspectActiveWorker();
    checking = (async () => {
      try {
        registration ??= await serviceWorker.register("./sw.js", {
          updateViaCache: "none",
        });
        if (!disposed) await registration.update();
      } catch (error: unknown) {
        onError("Demiurge could not check for updates.", error);
      }
    })().finally(() => {
      checking = null;
    });
    return checking;
  };

  const onMessage: EventListener = (event) => {
    const { source, data, ports } = event as MessageEvent<unknown>;
    if (source && source !== serviceWorker?.controller) return;
    if (!data || typeof data !== "object" || !("type" in data)) return;
    if (data.type === "demiurge:identify") {
      ports[0]?.postMessage({ build: pageBuild });
      if ("activeBuild" in data && typeof data.activeBuild === "string") {
        observeActiveBuild(data.activeBuild);
      }
    } else if (
      data.type === "demiurge:active" &&
      "build" in data &&
      typeof data.build === "string"
    ) {
      observeActiveBuild(data.build);
    }
  };

  const onControllerChange = () => {
    void inspectActiveWorker();
  };

  const onVisibilityChange: EventListener = () => {
    if (doc?.visibilityState === "visible") {
      void checkForUpdate();
    }
  };

  const onFocus: EventListener = () => {
    void checkForUpdate();
  };

  const onPageShow: EventListener = (event) => {
    if ("persisted" in event && (event as PageTransitionEvent).persisted) {
      void checkForUpdate({ force: true });
    }
  };

  const onOnline: EventListener = () => {
    void checkForUpdate({ force: true });
  };

  const onPageHide: EventListener = (event) => {
    if ("persisted" in event && (event as PageTransitionEvent).persisted) {
      return;
    }
    try {
      serviceWorker?.controller?.postMessage({ type: "demiurge:prune" });
    } catch {
      // Best-effort cleanup hint when this tab closes.
    }
  };

  const firstBlocker = (): string | null => {
    for (const guard of guards) {
      const reason = guard();
      if (reason !== null) return reason;
    }
    return null;
  };

  return {
    state,

    start() {
      if (started || disposed || protocol === "file:" || !serviceWorker) return;
      started = true;
      serviceWorker.addEventListener("message", onMessage);
      serviceWorker.addEventListener("controllerchange", onControllerChange);
      doc?.addEventListener("visibilitychange", onVisibilityChange);
      win?.addEventListener("focus", onFocus);
      win?.addEventListener("pageshow", onPageShow);
      win?.addEventListener("online", onOnline);
      win?.addEventListener("pagehide", onPageHide);
      void checkForUpdate({ force: true });
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      if (!started) return;
      serviceWorker?.removeEventListener("message", onMessage);
      serviceWorker?.removeEventListener(
        "controllerchange",
        onControllerChange,
      );
      doc?.removeEventListener("visibilitychange", onVisibilityChange);
      win?.removeEventListener("focus", onFocus);
      win?.removeEventListener("pageshow", onPageShow);
      win?.removeEventListener("online", onOnline);
      win?.removeEventListener("pagehide", onPageHide);
    },

    checkForUpdate,

    setPersistence(next) {
      persistence = next;
    },

    addGuard(guard) {
      guards.add(guard);
      return () => {
        guards.delete(guard);
      };
    },

    reload() {
      return this.leave(() => {
        reloadPage();
        return true;
      });
    },

    async leave(action) {
      if (state.get().reloading) return false;
      const before = firstBlocker();
      if (before !== null) {
        state.set({ ...state.get(), blockedReason: before });
        return false;
      }
      state.set({ ...state.get(), reloading: true, blockedReason: null });
      try {
        if (persistence) {
          await persistence.flush();
        }
      } catch {
        state.set({
          ...state.get(),
          reloading: false,
          blockedReason:
            "Could not save all changes. Keep this tab open until saving succeeds, then try reloading again.",
        });
        return false;
      }
      if (persistence?.hasUnsavedChanges()) {
        state.set({
          ...state.get(),
          reloading: false,
          blockedReason:
            "Some changes could not be saved yet. Keep this tab open until saving succeeds, then try reloading again.",
        });
        return false;
      }
      const after = firstBlocker();
      if (after !== null) {
        state.set({
          ...state.get(),
          reloading: false,
          blockedReason: after,
        });
        return false;
      }
      let departing = false;
      try {
        const result = await action();
        departing = result === true;
        return result !== false;
      } finally {
        if (!departing) state.set({ ...state.get(), reloading: false });
      }
    },

    dismiss() {
      const current = state.get();
      if (current.availableBuild === null) return;
      state.set({
        ...current,
        dismissedBuild: current.availableBuild,
        blockedReason: null,
      });
    },
  };
}
