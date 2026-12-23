/** Puts a story tree in the world a page has open, for the scripts here. */
export interface Seed {
  readonly id: string;
  readonly parent: string | null;
  /** What was asked and written, where it matters what they say. */
  readonly direction?: string;
  readonly text?: string;
}

const TEXT =
  "The bells ring under the water, and nobody living pulls the ropes. ".repeat(
    18,
  );

/** JavaScript that puts a tree in the world's own database, as sync would. */
export const seedTree = (
  tree: string,
  nodes: readonly Seed[],
  title = `Tree ${tree}`,
) => `(async () => {
  const world = new URLSearchParams(location.search).get("world");
  const name = (await indexedDB.databases()).map((d) => d.name).find((n) => n === "worldcrafter-" + world);
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open(name);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  const tx = db.transaction("treeRecords", "readwrite");
  const save = (id, kind, data) => tx.objectStore("treeRecords").put({ id: ${JSON.stringify(tree)} + "/" + id, treeId: ${JSON.stringify(tree)}, kind, data: { version: 1, ...data }, updatedAt: 1 });
  save("tree", "tree", { id: ${JSON.stringify(tree)}, title: ${JSON.stringify(title)}, createdAt: 1 });
  ${JSON.stringify(nodes)}.forEach(({ id, parent, direction, text }, i) =>
    save("node/" + id, "node", { id, parent, direction: direction ?? "What happens at bell " + i + ", and who hears it?", text: text ?? "Bell " + i + ". " + ${JSON.stringify(TEXT)}, createdAt: 2 + i }));
  await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
  db.close();
  localStorage.setItem("worldcrafter:" + world + ":backend-profile", JSON.stringify({ name: "Stub", kind: "generic", baseUrl: location.origin + "/v1", model: "stub", sampler: {} }));
  return true;
})()`;
