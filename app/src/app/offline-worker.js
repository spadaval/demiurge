// The production build supplies `files` (exact shell URLs) and `digest`.
// A complete shell takes over immediately on install so new tabs and reloads
// get the latest release without closing other tabs, while retained caches
// keep older tabs' hashed lazy chunks (such as History) working offline.
const LEGACY_PREFIX = "demiurge-shell-";
const SHELL_PREFIX = "demiurge-shell-v2-";
const CREDENTIAL_HEADERS = [
  "authorization",
  "cf-access-client-id",
  "cf-access-client-secret",
];
const PROBE_TIMEOUT_MS = 500;

const shell = new URL("./", self.registration.scope).href;
const indexHtml = new URL("index.html", shell).href;
const assetsPrefix = new URL("assets/", shell).href;
const metaUrl = new URL("__demiurge_shell_meta__", shell).href;
const assets = new Set(files.map((file) => new URL(file, shell).href));
const version = SHELL_PREFIX + digest;

const isShellCache = (name) => name.startsWith(LEGACY_PREFIX);
const isCurrentFormat = (name) => name.startsWith(SHELL_PREFIX);

const hasCredentialHeader = (headers) =>
  CREDENTIAL_HEADERS.some((name) => headers.has(name));

const hasPendingWorker = () =>
  Boolean(
    self.registration &&
      (self.registration.installing || self.registration.waiting),
  );

async function isCompleteCache(name, cache) {
  if (!isCurrentFormat(name)) return true;
  return (await cache.match(metaUrl)) !== undefined;
}

async function hasCompleteVersion() {
  const names = await caches.keys();
  if (!names.includes(version)) return false;
  const cache = await caches.open(version);
  if (!(await cache.match(metaUrl))) return false;
  for (const url of assets) {
    if (!(await cache.match(url))) return false;
  }
  return true;
}

async function installShell() {
  if (await hasCompleteVersion()) return;
  // Stream each file into its own release cache. It cannot serve older
  // clients until the completion marker is written. A deployment mid-install
  // can return a successful HTML response from a different release.
  const cache = await caches.open(version);
  try {
    await Promise.all(
      Array.from(assets, async (url) => {
        const response = await fetch(
          new Request(url, {
            cache: "reload",
            credentials: "omit",
            redirect: "error",
          }),
        );
        if (
          !response.ok ||
          (response.type !== "basic" && response.type !== "default")
        ) {
          throw new Error(`Failed to cache ${url}: ${response.status}`);
        }
        if (
          response.url &&
          new URL(response.url).origin !== self.location.origin
        ) {
          throw new Error(`Refused cross-origin response for ${url}`);
        }
        if (url === shell) {
          const html = await response.clone().text();
          if (
            !html.includes(`<meta name="demiurge-build" content="${digest}"`)
          ) {
            throw new Error(
              "The page and worker belong to different releases.",
            );
          }
        }
        await cache.put(url, response);
      }),
    );
    await cache.put(
      metaUrl,
      new Response(JSON.stringify({ digest }), {
        headers: { "content-type": "application/json" },
      }),
    );
  } catch (error) {
    await caches.delete(version);
    throw error;
  }
}

function probeClient(client) {
  return new Promise((resolve) => {
    if (typeof MessageChannel === "undefined") {
      resolve(null);
      return;
    }
    const channel = new MessageChannel();
    let settled = false;
    const finish = (build) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      channel.port1.onmessage = null;
      channel.port1.close();
      resolve(build);
    };
    const timer = setTimeout(() => finish(null), PROBE_TIMEOUT_MS);
    channel.port1.onmessage = (event) => {
      const build =
        event.data && typeof event.data.build === "string" && event.data.build
          ? event.data.build
          : null;
      finish(build);
    };
    try {
      client.postMessage({ type: "demiurge:identify", activeBuild: digest }, [
        channel.port2,
      ]);
    } catch {
      finish(null);
    }
  });
}

async function notifyClients() {
  const windows = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  for (const client of windows) {
    try {
      client.postMessage({ type: "demiurge:active", build: digest });
    } catch {
      // Ignore windows that closed while notifying.
    }
  }
}

let pruning = null;
let pruneAgain = false;

async function pruneCaches() {
  if (pruning) {
    pruneAgain = true;
    return pruning;
  }
  pruning = (async () => {
    do {
      pruneAgain = false;
      await runPrunePass();
    } while (pruneAgain);
  })().finally(() => {
    pruning = null;
  });
  return pruning;
}

async function runPrunePass() {
  if (hasPendingWorker()) return;
  // Only consider caches that predate the probe. An outgoing worker must
  // never discover a newer release while waiting on a frozen tab.
  const names = (await caches.keys()).filter(
    (name) => isShellCache(name) && name !== version,
  );
  if (names.length === 0 || hasPendingWorker()) return;
  const windows = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  const probed = await Promise.all(
    windows.map(async (client) => ({
      id: client.id,
      build: await probeClient(client),
    })),
  );
  if (hasPendingWorker()) return;
  // Re-read live windows after probing so a tab that closed mid-probe does not
  // pin old caches and a tab that opened mid-probe is never evicted under foot.
  const liveWindows = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  const liveIds = new Set(liveWindows.map((client) => client.id));
  const probedIds = new Set(probed.map((entry) => entry.id));
  for (const id of liveIds) {
    if (!probedIds.has(id)) return;
  }
  const keep = new Set([version]);
  let hasUnverifiedLiveClient = false;
  for (const entry of probed) {
    if (!liveIds.has(entry.id)) continue;
    if (entry.build === null) {
      hasUnverifiedLiveClient = true;
    } else {
      keep.add(SHELL_PREFIX + entry.build);
      keep.add(LEGACY_PREFIX + entry.build);
    }
  }
  for (const name of names) {
    if (keep.has(name)) continue;
    if (hasPendingWorker()) return;
    if (hasUnverifiedLiveClient) {
      // A legacy or frozen tab may still need any complete older shell cache.
      if (isCurrentFormat(name)) {
        const cache = await caches.open(name);
        if (!(await isCompleteCache(name, cache))) {
          if (hasPendingWorker()) return;
          await caches.delete(name);
        }
      }
      continue;
    }
    await caches.delete(name);
  }
}

async function matchPreviousAsset(key) {
  const names = await caches.keys();
  for (const name of names) {
    if (name === version || !isShellCache(name)) continue;
    const cache = await caches.open(name);
    if (!(await isCompleteCache(name, cache))) continue;
    const cached = await cache.match(key);
    if (cached) return cached;
  }
  return undefined;
}

self.addEventListener("install", (event) => {
  event.waitUntil(installShell().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      await self.clients.claim();
      await notifyClients();
      await pruneCaches();
    })(),
  );
});

self.addEventListener("message", (event) => {
  const type = event.data && typeof event.data === "object" && event.data.type;
  const reply = event.ports?.[0];
  if (type === "demiurge:client-ready") {
    reply?.postMessage({ build: digest });
    event.waitUntil(pruneCaches());
    return;
  }
  if (type === "demiurge:prune") {
    event.waitUntil(pruneCaches());
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || hasCredentialHeader(req.headers)) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;
  url.hash = "";
  const navigation = req.mode === "navigate";
  if (navigation) url.search = "";
  const key = navigation && url.href === indexHtml ? shell : url.href;
  if (assets.has(key)) {
    event.respondWith(
      caches
        .open(version)
        .then((cache) => cache.match(key))
        .then((hit) => hit ?? fetch(req)),
    );
  } else if (!navigation && !url.search && key.startsWith(assetsPrefix)) {
    event.respondWith(matchPreviousAsset(key).then((hit) => hit ?? fetch(req)));
  }
});
