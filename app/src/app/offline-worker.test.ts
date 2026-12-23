import { afterEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BUILD_META_NAME, buildOfflineShell } from "../../scripts/offline";

const WORKER_SOURCE = readFileSync(
  new URL("./offline-worker.js", import.meta.url),
  "utf8",
);

const ORIGIN = "https://demiurge.example";
const SCOPE = `${ORIGIN}/`;

class FakeCache {
  readonly entries = new Map<string, Response>();
  failOnPut = false;

  async match(request: RequestInfo | URL): Promise<Response | undefined> {
    const key =
      typeof request === "string"
        ? request
        : request instanceof URL
          ? request.href
          : request.url;
    return this.entries.get(key)?.clone();
  }

  async put(request: RequestInfo | URL, response: Response): Promise<void> {
    if (this.failOnPut) {
      throw new Error("QuotaExceededError");
    }
    const key =
      typeof request === "string"
        ? request
        : request instanceof URL
          ? request.href
          : request.url;
    this.entries.set(key, response.clone());
  }
}

class FakeCacheStorage {
  readonly stores = new Map<string, FakeCache>();
  failNextPutFor: string | null = null;

  async keys(): Promise<string[]> {
    return [...this.stores.keys()];
  }

  async open(name: string): Promise<FakeCache> {
    let store = this.stores.get(name);
    if (!store) {
      store = new FakeCache();
      this.stores.set(name, store);
    }
    if (this.failNextPutFor === name) {
      this.failNextPutFor = null;
      store.failOnPut = true;
    }
    return store;
  }

  async delete(name: string): Promise<boolean> {
    return this.stores.delete(name);
  }
}

interface FakeWindowClient {
  readonly id: string;
  readonly url: string;
  readonly received: unknown[];
  build: string | null;
  silent?: boolean;
  onIdentify?: (() => void) | undefined;
  postMessage(message: unknown, transfer?: Transferable[]): void;
}

function createWindowClient(
  id: string,
  build: string | null,
  options: { silent?: boolean; onIdentify?: () => void } = {},
): FakeWindowClient {
  const client: FakeWindowClient = {
    id,
    url: `${ORIGIN}/#/doc/scene-1`,
    received: [],
    build,
    ...(options.silent !== undefined ? { silent: options.silent } : {}),
    ...(options.onIdentify !== undefined
      ? { onIdentify: options.onIdentify }
      : {}),
    postMessage(message: unknown, transfer?: Transferable[]) {
      client.received.push(message);
      if (
        typeof message === "object" &&
        message !== null &&
        (message as { type?: unknown }).type === "demiurge:identify"
      ) {
        client.onIdentify?.();
        if (client.silent) return;
        const port = transfer?.[0] as MessagePort | undefined;
        port?.postMessage({ build: client.build });
      }
    },
  };
  return client;
}

interface WorkerHarness {
  readonly digest: string;
  readonly registration: {
    scope: string;
    installing: object | null;
    waiting: object | null;
  };
  readonly skippedWaiting: () => boolean;
  readonly claimed: () => boolean;
  install(): Promise<void>;
  activate(): Promise<void>;
  fetch(
    url: string,
    init?: RequestInit & { mode?: RequestMode },
  ): Promise<Response | null>;
  message(
    data: unknown,
  ): Promise<{ readonly reply: unknown; readonly done: Promise<void> }>;
}

function spawnWorker(options: {
  readonly files: readonly string[];
  readonly digest: string;
  readonly caches: FakeCacheStorage;
  readonly windows: FakeWindowClient[];
  readonly network: (request: Request) => Promise<Response>;
}): WorkerHarness {
  const listeners = new Map<string, Array<(event: unknown) => void>>();
  let skippedWaiting = false;
  let claimed = false;
  const registration = {
    scope: SCOPE,
    installing: null as object | null,
    waiting: null as object | null,
  };
  const selfScope = {
    location: new URL(`${ORIGIN}/sw.js`),
    registration,
    skipWaiting: async () => {
      skippedWaiting = true;
    },
    clients: {
      claim: async () => {
        claimed = true;
      },
      matchAll: async () => [...options.windows],
    },
    addEventListener(type: string, listener: (event: unknown) => void) {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
  };
  const runner = new Function(
    "self",
    "caches",
    "fetch",
    "files",
    "digest",
    WORKER_SOURCE,
  ) as (
    selfObj: unknown,
    cachesObj: unknown,
    fetchFn: (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => Promise<Response>,
    filesArg: readonly string[],
    digestArg: string,
  ) => void;
  runner(
    selfScope,
    options.caches,
    (input, init) =>
      options.network(
        input instanceof Request ? input : new Request(input, init),
      ),
    options.files,
    options.digest,
  );

  const dispatchExtendable = async (type: string) => {
    const waits: Promise<unknown>[] = [];
    for (const listener of listeners.get(type) ?? []) {
      listener({
        waitUntil(promise: Promise<unknown>) {
          waits.push(promise);
        },
      });
    }
    await Promise.all(waits);
  };

  return {
    digest: options.digest,
    registration,
    skippedWaiting: () => skippedWaiting,
    claimed: () => claimed,
    install: () => dispatchExtendable("install"),
    activate: () => dispatchExtendable("activate"),
    async fetch(url, init = {}) {
      const { mode, ...requestInit } = init;
      const req = new Request(url, requestInit);
      if (mode !== undefined) {
        Object.defineProperty(req, "mode", { value: mode });
      }
      let responsePromise: Promise<Response> | null = null;
      for (const listener of listeners.get("fetch") ?? []) {
        listener({
          request: req,
          respondWith(res: Promise<Response> | Response) {
            responsePromise = Promise.resolve(res);
          },
        });
      }
      return responsePromise ? await responsePromise : null;
    },
    async message(data) {
      const channel = new MessageChannel();
      const waits: Promise<unknown>[] = [];
      const replyPromise = new Promise<unknown>((resolve) => {
        const timer = setTimeout(() => {
          channel.port1.close();
          resolve(undefined);
        }, 100);
        channel.port1.onmessage = (event) => {
          clearTimeout(timer);
          channel.port1.close();
          resolve(event.data);
        };
      });
      for (const listener of listeners.get("message") ?? []) {
        listener({
          data,
          ports: [channel.port2],
          waitUntil(promise: Promise<unknown>) {
            waits.push(promise);
          },
        });
      }
      const done = Promise.all(waits).then(() => undefined);
      await done;
      return { reply: await replyPromise, done };
    },
  };
}

function makeServer(entries: Record<string, string | Response>) {
  return async (request: Request): Promise<Response> => {
    const entry = entries[request.url];
    if (entry === undefined) {
      return new Response("Not Found", { status: 404 });
    }
    return entry instanceof Response
      ? entry.clone()
      : new Response(entry, { status: 200 });
  };
}

const offlineNetwork = async (request: Request): Promise<Response> => {
  throw new Error(`Offline: ${request.url}`);
};

const tempDirs: string[] = [];
afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("buildOfflineShell", () => {
  test("stamps index.html with the sw.js digest and is idempotent", () => {
    const dir = mkdtempSync(join(tmpdir(), "demiurge-offline-"));
    tempDirs.push(dir);
    mkdirSync(join(dir, "assets"));
    writeFileSync(
      join(dir, "index.html"),
      "<!doctype html><html><head><title>Demiurge</title></head><body></body></html>",
    );
    writeFileSync(join(dir, "manifest.webmanifest"), "{}");
    writeFileSync(join(dir, "icon-192.png"), "png192");
    writeFileSync(join(dir, "icon-512.png"), "png512");
    writeFileSync(join(dir, "mark.svg"), "<svg/>");
    writeFileSync(join(dir, "assets/index-AAA.js"), "console.log('a');");
    writeFileSync(
      join(dir, "assets/versions-dialog-BBB.js"),
      "export default 1;",
    );

    const first = buildOfflineShell(dir, WORKER_SOURCE);
    const htmlAfterFirst = readFileSync(join(dir, "index.html"), "utf8");
    const swAfterFirst = readFileSync(join(dir, "sw.js"), "utf8");

    expect(htmlAfterFirst).toContain(
      `<meta name="${BUILD_META_NAME}" content="${first.digest}" />`,
    );
    expect(swAfterFirst).toContain(`digest = "${first.digest}"`);
    expect(first.files).toContain("assets/versions-dialog-BBB.js");

    const second = buildOfflineShell(dir, WORKER_SOURCE);
    expect(second.digest).toBe(first.digest);
    expect(readFileSync(join(dir, "index.html"), "utf8")).toBe(htmlAfterFirst);

    writeFileSync(join(dir, "assets/index-AAA.js"), "console.log('b');");
    const third = buildOfflineShell(dir, WORKER_SOURCE);
    expect(third.digest).not.toBe(first.digest);
  });
});

const page = (digest: string) =>
  `<html><meta name="demiurge-build" content="${digest}" /></html>`;

describe("offline-worker.js", () => {
  test("a complete shell takes over immediately and serves new navigations from its cache", async () => {
    const caches = new FakeCacheStorage();
    const windows: FakeWindowClient[] = [];
    const files = ["./", "assets/index-v1.js", "assets/versions-dialog-v1.js"];
    const w1 = spawnWorker({
      files,
      digest: "build-v1",
      caches,
      windows,
      network: makeServer({
        [`${ORIGIN}/`]: page("build-v1"),
        [`${ORIGIN}/assets/index-v1.js`]: "v1-main",
        [`${ORIGIN}/assets/versions-dialog-v1.js`]: "v1-history",
      }),
    });

    await w1.install();
    expect(w1.skippedWaiting()).toBe(true);
    await w1.activate();
    expect(w1.claimed()).toBe(true);
    expect(await caches.keys()).toEqual(["demiurge-shell-v2-build-v1"]);

    // Offline navigation (with query and hash, and /index.html) uses the active shell.
    const offlineW1 = spawnWorker({
      files,
      digest: "build-v1",
      caches,
      windows,
      network: offlineNetwork,
    });
    const nav = await offlineW1.fetch(`${ORIGIN}/?demo#/doc/1`, {
      mode: "navigate",
    });
    expect(await nav?.text()).toBe(page("build-v1"));
    const navIndex = await offlineW1.fetch(`${ORIGIN}/index.html`, {
      mode: "navigate",
    });
    expect(await navIndex?.text()).toBe(page("build-v1"));
  });

  test("an incomplete install fails cleanly and leaves the working offline copy intact", async () => {
    const caches = new FakeCacheStorage();
    const windows: FakeWindowClient[] = [];
    const v1Files = ["./", "assets/index-v1.js"];
    const w1 = spawnWorker({
      files: v1Files,
      digest: "build-v1",
      caches,
      windows,
      network: makeServer({
        [`${ORIGIN}/`]: page("build-v1"),
        [`${ORIGIN}/assets/index-v1.js`]: "v1-main",
      }),
    });
    await w1.install();
    await w1.activate();

    // Missing asset (404)
    const w2Missing = spawnWorker({
      files: ["./", "assets/index-v2.js", "assets/missing-v2.js"],
      digest: "build-v2",
      caches,
      windows,
      network: makeServer({
        [`${ORIGIN}/`]: page("build-v2"),
        [`${ORIGIN}/assets/index-v2.js`]: "v2-main",
      }),
    });
    await expect(w2Missing.install()).rejects.toThrow();
    expect(w2Missing.skippedWaiting()).toBe(false);
    expect(await caches.keys()).toEqual(["demiurge-shell-v2-build-v1"]);

    // Successful HTTP responses from two different releases during deployment.
    const mixed = spawnWorker({
      files: ["./", "assets/index-v2.js"],
      digest: "build-v2",
      caches,
      windows,
      network: makeServer({
        [SCOPE]: page("build-v3"),
        [`${ORIGIN}/assets/index-v2.js`]: "v2-main",
      }),
    });
    await expect(mixed.install()).rejects.toThrow(/different releases/);
    expect(mixed.skippedWaiting()).toBe(false);
    expect(await caches.keys()).toEqual(["demiurge-shell-v2-build-v1"]);

    // Cross-origin redirect response (e.g. auth portal)
    const w2Redirect = spawnWorker({
      files: ["./", "assets/index-v2.js"],
      digest: "build-v2-redirect",
      caches,
      windows,
      network: async (request) => {
        if (request.url === `${ORIGIN}/`) {
          const redirected = new Response("login", { status: 200 });
          Object.defineProperty(redirected, "url", {
            value: "https://login.other.example/auth",
          });
          return redirected;
        }
        return new Response("v2-main", { status: 200 });
      },
    });
    await expect(w2Redirect.install()).rejects.toThrow(/cross-origin/);
    expect(w2Redirect.skippedWaiting()).toBe(false);
    expect(await caches.keys()).toEqual(["demiurge-shell-v2-build-v1"]);

    // Cache storage quota failure during put cleans up its partial cache.
    caches.failNextPutFor = "demiurge-shell-v2-build-v2-quota";
    const w2Quota = spawnWorker({
      files: ["./", "assets/index-v2.js"],
      digest: "build-v2-quota",
      caches,
      windows,
      network: makeServer({
        [`${ORIGIN}/`]: page("build-v2-quota"),
        [`${ORIGIN}/assets/index-v2.js`]: "v2-main",
      }),
    });
    await expect(w2Quota.install()).rejects.toThrow(/QuotaExceededError/);
    expect(w2Quota.skippedWaiting()).toBe(false);
    expect(await caches.keys()).toEqual(["demiurge-shell-v2-build-v1"]);

    // Working V1 offline copy still serves.
    const nav = await w1.fetch(`${ORIGIN}/`, { mode: "navigate" });
    expect(await nav?.text()).toBe(page("build-v1"));
  });

  test("old tabs fetch their own hashed History chunks offline across multiple updates and obsolete shells are reclaimed after worker restarts", async () => {
    const caches = new FakeCacheStorage();
    const tab1 = createWindowClient("tab-1", "build-v1");
    const windows: FakeWindowClient[] = [tab1];

    // Install V1
    const w1 = spawnWorker({
      files: ["./", "assets/index-v1.js", "assets/versions-dialog-v1.js"],
      digest: "build-v1",
      caches,
      windows,
      network: makeServer({
        [`${ORIGIN}/`]: page("build-v1"),
        [`${ORIGIN}/assets/index-v1.js`]: "v1-main",
        [`${ORIGIN}/assets/versions-dialog-v1.js`]: "v1-history-chunk",
      }),
    });
    await w1.install();
    await w1.activate();

    // Deploy V2 while Tab 1 stays on V1
    const w2 = spawnWorker({
      files: ["./", "assets/index-v2.js", "assets/versions-dialog-v2.js"],
      digest: "build-v2",
      caches,
      windows,
      network: makeServer({
        [`${ORIGIN}/`]: page("build-v2"),
        [`${ORIGIN}/assets/index-v2.js`]: "v2-main",
        [`${ORIGIN}/assets/versions-dialog-v2.js`]: "v2-history-chunk",
      }),
    });
    await w2.install();
    await w2.activate();
    expect((await caches.keys()).sort()).toEqual([
      "demiurge-shell-v2-build-v1",
      "demiurge-shell-v2-build-v2",
    ]);
    expect(tab1.received).toContainEqual({
      type: "demiurge:active",
      build: "build-v2",
    });

    // Tab 2 opens on V2; then V3 deploys while Tab 1 (V1) and Tab 2 (V2) stay open.
    const tab2 = createWindowClient("tab-2", "build-v2");
    windows.push(tab2);
    const w3 = spawnWorker({
      files: ["./", "assets/index-v3.js", "assets/versions-dialog-v3.js"],
      digest: "build-v3",
      caches,
      windows,
      network: makeServer({
        [`${ORIGIN}/`]: page("build-v3"),
        [`${ORIGIN}/assets/index-v3.js`]: "v3-main",
        [`${ORIGIN}/assets/versions-dialog-v3.js`]: "v3-history-chunk",
      }),
    });
    await w3.install();
    await w3.activate();
    expect((await caches.keys()).sort()).toEqual([
      "demiurge-shell-v2-build-v1",
      "demiurge-shell-v2-build-v2",
      "demiurge-shell-v2-build-v3",
    ]);

    // Simulate going offline + worker restart on V3:
    const restartedW3 = spawnWorker({
      files: ["./", "assets/index-v3.js", "assets/versions-dialog-v3.js"],
      digest: "build-v3",
      caches,
      windows,
      network: offlineNetwork,
    });
    // New navigation gets V3; Tab 1 gets V1 History chunk; Tab 2 gets V2 History chunk.
    expect(
      await (
        await restartedW3.fetch(`${ORIGIN}/`, { mode: "navigate" })
      )?.text(),
    ).toBe(page("build-v3"));
    expect(
      await (
        await restartedW3.fetch(`${ORIGIN}/assets/versions-dialog-v1.js`)
      )?.text(),
    ).toBe("v1-history-chunk");
    expect(
      await (
        await restartedW3.fetch(`${ORIGIN}/assets/versions-dialog-v2.js`)
      )?.text(),
    ).toBe("v2-history-chunk");

    // Deploy V4 while Tab 1 is still on V1 and Tab 2 is on V2 (nobody uses V3!):
    const w4 = spawnWorker({
      files: ["./", "assets/index-v4.js", "assets/versions-dialog-v4.js"],
      digest: "build-v4",
      caches,
      windows,
      network: makeServer({
        [`${ORIGIN}/`]: page("build-v4"),
        [`${ORIGIN}/assets/index-v4.js`]: "v4-main",
        [`${ORIGIN}/assets/versions-dialog-v4.js`]: "v4-history-chunk",
      }),
    });
    await w4.install();
    await w4.activate();
    // V3 is obsolete and reclaimed, while V1, V2, and V4 stay intact!
    expect((await caches.keys()).sort()).toEqual([
      "demiurge-shell-v2-build-v1",
      "demiurge-shell-v2-build-v2",
      "demiurge-shell-v2-build-v4",
    ]);

    // Worker restarts on V4; Tab 1 reloads to V4 and announces ready -> V1 reclaimed, V2 kept.
    const restartedW4 = spawnWorker({
      files: ["./", "assets/index-v4.js", "assets/versions-dialog-v4.js"],
      digest: "build-v4",
      caches,
      windows,
      network: offlineNetwork,
    });
    tab1.build = "build-v4";
    const status = await restartedW4.message({ type: "demiurge:client-ready" });
    expect(status.reply).toEqual({ build: "build-v4" });
    expect((await caches.keys()).sort()).toEqual([
      "demiurge-shell-v2-build-v2",
      "demiurge-shell-v2-build-v4",
    ]);

    // Tab 2 closes -> prune reclaims V2, leaving only V4.
    windows.splice(windows.indexOf(tab2), 1);
    await restartedW4.message({ type: "demiurge:prune" });
    expect(await caches.keys()).toEqual(["demiurge-shell-v2-build-v4"]);
  });

  test("migrates from the legacy demiurge-shell-* cache format without breaking offline History for legacy tabs", async () => {
    const caches = new FakeCacheStorage();
    // Seed a legacy V0 cache (old prefix, no completion marker).
    const legacy = await caches.open("demiurge-shell-legacy0");
    await legacy.put(`${ORIGIN}/`, new Response("<html>v0</html>"));
    await legacy.put(
      `${ORIGIN}/assets/versions-dialog-legacy0.js`,
      new Response("legacy-history-chunk"),
    );

    // Legacy tab runs pre-update JS so it does not answer demiurge:identify.
    const legacyTab = createWindowClient("legacy-tab", null, { silent: true });
    const windows: FakeWindowClient[] = [legacyTab];

    const w1 = spawnWorker({
      files: ["./", "assets/index-v1.js", "assets/versions-dialog-v1.js"],
      digest: "build-v1",
      caches,
      windows,
      network: makeServer({
        [`${ORIGIN}/`]: page("build-v1"),
        [`${ORIGIN}/assets/index-v1.js`]: "v1-main",
        [`${ORIGIN}/assets/versions-dialog-v1.js`]: "v1-history-chunk",
      }),
    });
    await w1.install();
    await w1.activate();

    // Legacy cache stays while legacyTab is open.
    expect((await caches.keys()).sort()).toEqual([
      "demiurge-shell-legacy0",
      "demiurge-shell-v2-build-v1",
    ]);

    // Offline legacy tab can still open History!
    const offlineW1 = spawnWorker({
      files: ["./", "assets/index-v1.js", "assets/versions-dialog-v1.js"],
      digest: "build-v1",
      caches,
      windows,
      network: offlineNetwork,
    });
    expect(
      await (
        await offlineW1.fetch(`${ORIGIN}/assets/versions-dialog-legacy0.js`)
      )?.text(),
    ).toBe("legacy-history-chunk");

    // Once legacy tab refreshes onto build-v1, legacy cache is safely reclaimed.
    legacyTab.silent = false;
    legacyTab.build = "build-v1";
    await offlineW1.message({ type: "demiurge:client-ready" });
    expect(await caches.keys()).toEqual(["demiurge-shell-v2-build-v1"]);
  });

  test("avoids cleanup races when another worker is installing or waiting", async () => {
    const caches = new FakeCacheStorage();
    const tab1 = createWindowClient("tab-1", "build-v1");
    const windows: FakeWindowClient[] = [tab1];

    const w1 = spawnWorker({
      files: ["./", "assets/index-v1.js"],
      digest: "build-v1",
      caches,
      windows,
      network: makeServer({
        [`${ORIGIN}/`]: page("build-v1"),
        [`${ORIGIN}/assets/index-v1.js`]: "v1-main",
      }),
    });
    await w1.install();
    await w1.activate();

    // Simulate an installing V2 worker creating its cache while V1 is active.
    const installingCache = await caches.open("demiurge-shell-v2-build-v2");
    await installingCache.put(`${ORIGIN}/`, new Response(page("build-v2")));

    // Case 1: installing worker already present before prune starts.
    w1.registration.installing = { state: "installing" };
    await w1.message({ type: "demiurge:prune" });
    expect((await caches.keys()).sort()).toEqual([
      "demiurge-shell-v2-build-v1",
      "demiurge-shell-v2-build-v2",
    ]);

    // Case 2: installing worker arrives MID-PROBE before caches.delete runs.
    w1.registration.installing = null;
    tab1.onIdentify = () => {
      w1.registration.installing = { state: "installing" };
    };
    await w1.message({ type: "demiurge:prune" });
    expect((await caches.keys()).sort()).toEqual([
      "demiurge-shell-v2-build-v1",
      "demiurge-shell-v2-build-v2",
    ]);

    // Case 3: once no worker is installing/waiting, an orphaned incomplete cache is cleaned up.
    tab1.onIdentify = undefined;
    w1.registration.installing = null;
    w1.registration.waiting = null;
    await w1.message({ type: "demiurge:prune" });
    expect(await caches.keys()).toEqual(["demiurge-shell-v2-build-v1"]);
  });

  test("never serves or deletes API, credentialed, cross-origin, or unrelated caches", async () => {
    const caches = new FakeCacheStorage();
    const unrelated = await caches.open("unrelated-app-cache");
    await unrelated.put(
      `${ORIGIN}/assets/secret-from-other-cache.js`,
      new Response("do-not-serve"),
    );
    await unrelated.put(
      `${ORIGIN}/api/sync/default/pull`,
      new Response("do-not-serve-api"),
    );

    const w1 = spawnWorker({
      files: ["./", "assets/index-v1.js"],
      digest: "build-v1",
      caches,
      windows: [createWindowClient("tab-1", "build-v1")],
      network: makeServer({
        [`${ORIGIN}/`]: page("build-v1"),
        [`${ORIGIN}/assets/index-v1.js`]: "v1-main",
      }),
    });
    await w1.install();
    await w1.activate();

    // Unrelated cache was NOT deleted.
    expect((await caches.keys()).sort()).toEqual([
      "demiurge-shell-v2-build-v1",
      "unrelated-app-cache",
    ]);

    // API requests (GET and POST) are never intercepted.
    expect(await w1.fetch(`${ORIGIN}/api/sync/default/pull`)).toBeNull();
    expect(
      await w1.fetch(`${ORIGIN}/api/sync/default/push`, { method: "POST" }),
    ).toBeNull();

    // Credentialed requests are never intercepted.
    expect(
      await w1.fetch(`${ORIGIN}/assets/index-v1.js`, {
        headers: { authorization: "Bearer secret" },
      }),
    ).toBeNull();
    expect(
      await w1.fetch(`${ORIGIN}/assets/index-v1.js`, {
        headers: { "cf-access-client-id": "id" },
      }),
    ).toBeNull();
    expect(
      await w1.fetch(`${ORIGIN}/assets/index-v1.js`, {
        headers: { "cf-access-client-secret": "secret" },
      }),
    ).toBeNull();

    // Cross-origin requests are never intercepted.
    expect(
      await w1.fetch("https://other.example/assets/index-v1.js"),
    ).toBeNull();

    // Unrelated cache assets are never served (falls through to network -> 404).
    const otherAsset = await w1.fetch(
      `${ORIGIN}/assets/secret-from-other-cache.js`,
    );
    expect(otherAsset?.status).toBe(404);
  });
});
