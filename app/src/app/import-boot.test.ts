import { expect, test } from "bun:test";
import { SPAWN_TIMEOUT_MS } from "~/test/spawn";

// A fresh process exercises main.tsx itself, including its early import branch,
// without sharing DOM globals or module caches with the normal app tests.
for (const address of [
  "https://app.test/?import",
  "https://app.test/?world=default&import&checkout=old#/doc/source",
  "https://app.test/?world=missing&worlds&import",
]) {
  test(
    `isolated import boot previews and cancels without opening source storage: ${address}`,
    async () => {
      const child = Bun.spawn(
        [
          process.execPath,
          "--preload",
          "./src/test/happy-dom.ts",
          "--eval",
          `
import { IDBFactory } from "fake-indexeddb";
import { openWorldRegistry } from "./src/storage/world-registry.ts";
import lighthouse from "./src/storage/fixtures/lighthouse-v3.json";
const factory = new IDBFactory();
Object.defineProperty(globalThis, "indexedDB", { value: factory, configurable: true });
const locks = [];
Object.defineProperty(navigator, "locks", { value: {
  async request(name, options, callback) { locks.push(name); await callback({}); }
} });
window.happyDOM.setURL(${JSON.stringify(address)});
const registry = (await openWorldRegistry({ factory }))._unsafeUnwrap();
(await registry.defaultIntent())._unsafeUnwrap();
(await registry.remove("default"))._unsafeUnwrap();
const before = (await registry.list())._unsafeUnwrap();
const root = document.createElement("div");
root.id = "root";
document.body.append(root);
function until(label, check) {
  return new Promise((resolve, reject) => {
    const observer = new MutationObserver(() => { if (check()) finish(); });
    const timeout = setTimeout(() => finish(Error("Import boot did not reach " + label + ": " + root.textContent)), 2000);
    function finish(error) { clearTimeout(timeout); observer.disconnect(); error ? reject(error) : resolve(); }
    observer.observe(root, { childList: true, subtree: true, attributes: true });
    if (check()) finish();
  });
}
await import("./src/app/main.tsx");
await until("file picker", () => root.querySelector("input[type=file]"));
const bootDatabases = await factory.databases();
const input = root.querySelector("input[type=file]");
Object.defineProperty(input, "files", { value: [new File([JSON.stringify(lighthouse)], "Lighthouse.json")] });
input.dispatchEvent(new Event("change", { bubbles: true }));
await until("preview", () => root.querySelector("#import-world-name"));
const previewDatabases = await factory.databases();
const previewRows = (await registry.list())._unsafeUnwrap();
const cancel = [...root.querySelectorAll("button")].find((b) => b.textContent === "Cancel");
cancel.click();
console.log(JSON.stringify({
  bootDatabases, previewDatabases, before, previewRows,
  after: (await registry.list())._unsafeUnwrap(),
  selected: (await registry.lastSelected())._unsafeUnwrap(), locks,
}));
registry.close();
`,
        ],
        { cwd: `${import.meta.dir}/../..`, stdout: "pipe", stderr: "pipe" },
      );
      const [stdout, stderr, code] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);
      expect(stderr).toBe("");
      expect(code).toBe(0);
      const result = JSON.parse(stdout);
      expect(result.bootDatabases).toEqual([
        { name: "demiurge:world-registry", version: 1 },
      ]);
      expect(result.previewDatabases).toEqual(result.bootDatabases);
      expect(result.previewRows).toEqual(result.before);
      expect(result.after).toEqual(result.before);
      expect(result.selected).toBeNull();
      expect(result.locks).toEqual([]);
    },
    SPAWN_TIMEOUT_MS,
  );
}
