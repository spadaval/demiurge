// The production build supplies the exact shell URLs and their content hash.
// Wait for the last old tab to close before retiring its lazy chunks.
const prefix = "demiurge-shell-";
const shell = new URL("./", self.registration.scope).href;
const assets = new Set(files.map((file) => new URL(file, shell).href));
const version = prefix + digest;
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(version)
      .then((cache) =>
        cache.addAll(
          Array.from(
            assets,
            (url) => new Request(url, { cache: "reload", credentials: "omit" }),
          ),
        ),
      ),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith(prefix) && name !== version)
          await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || req.headers.has("authorization")) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  url.hash = "";
  if (req.mode === "navigate") url.search = "";
  const key = url.href;
  if (!assets.has(key)) return;
  event.respondWith(
    (async () => {
      const cached = await (await caches.open(version)).match(key);
      return cached ?? fetch(req);
    })(),
  );
});
