import {
  indexPack,
  packObjects,
  readCommit,
  readObject,
  readTree,
  writeBlob,
  writeObject,
} from "isomorphic-git";
import type {
  Draft,
  RevisionState,
  RevisionStorage,
} from "~/storage/revisions";
import { storyFromRecords } from "~/story/store";
import {
  type GitFiles,
  gitFiles,
  json,
  objectPath,
  readJson,
  readWorld,
} from "./git";
import { attempt, checked, draft } from "./repository";

const metadata = "refs/demiurge/catalog";
const branch = (d: Draft) => (d.id === "main" ? "main" : `drafts/${d.id}`);
const signature = "# v2 git bundle";

/** Visit only reachable objects. A previously undone import may still be in
 * local operation history, but it must not leak into another export. */
async function reachable(git: GitFiles, heads: string[]) {
  const pending = [...heads];
  const objects = new Set<string>();
  const commits = new Map<string, string[]>();
  const trees = new Set<string>();
  async function visitTree(oid: string, depth: number) {
    if (depth > 1) throw new Error("Unexpected nested World directory");
    if (trees.has(oid)) return;
    trees.add(oid);
    objects.add(oid);
    for (const file of (await readTree({ ...git, oid })).tree) {
      if (file.type === "tree") await visitTree(file.oid, depth + 1);
      else if (file.type === "blob" && file.mode === "100644")
        objects.add(file.oid);
      else throw new Error("Only regular files are supported in a World");
    }
  }
  while (pending.length) {
    const oid = pending.pop();
    if (!oid || commits.has(oid)) continue;
    const { commit } = await readCommit({ ...git, oid });
    commits.set(oid, commit.parent);
    objects.add(oid);
    await visitTree(commit.tree, 0);
    pending.push(...commit.parent);
  }
  return { objects, commits };
}

export function exportBundle(store: RevisionStorage, state: RevisionState) {
  return attempt(async () => {
    const git = gitFiles(checked(await store.objects()));
    const { drafts } = state.catalog;
    const { objects } = await reachable(
      git,
      drafts.map((d) => d.head),
    );
    const info = await writeBlob({
      ...git,
      blob: json(drafts.map((d) => ({ ...d, ref: branch(d) }))),
    });
    objects.add(info);
    const { packfile } = await packObjects({ ...git, oids: [...objects] });
    if (!packfile) throw new Error("Git did not produce a pack");
    const lines = [
      signature,
      `${draft(state.catalog).head} HEAD`,
      ...drafts.map((d) => `${d.head} refs/heads/${branch(d)}`),
      `${info} ${metadata}`,
      "",
      "",
    ];
    const header = new TextEncoder().encode(lines.join("\n"));
    const bytes = new Uint8Array(header.length + packfile.length);
    bytes.set(header);
    bytes.set(packfile, header.length);
    return bytes;
  });
}

function header(data: Uint8Array) {
  const end = data
    .subarray(0, 1024 * 1024)
    .findIndex((v, i) => v === 10 && data[i + 1] === 10);
  if (end < 0) throw new Error("Missing Git bundle header");
  const [magic, ...lines] = new TextDecoder("utf8", { fatal: true })
    .decode(data.subarray(0, end))
    .split("\n");
  if (magic !== signature) throw new Error("Choose a complete Git v2 bundle.");
  const refs = new Map<string, string>();
  for (const line of lines) {
    const match = /^([a-f0-9]{40}) (\S+)$/.exec(line);
    if (!match?.[1] || !match[2] || refs.has(match[2]))
      throw new Error("Invalid or incremental Git bundle");
    refs.set(match[2], match[1]);
  }
  const heads = [...refs].filter(([name]) => name.startsWith("refs/heads/"));
  if (!heads.length || heads.length > 1000)
    throw new Error("Expected between 1 and 1,000 branches");
  return { pack: data.slice(end + 2), heads, refs };
}

async function unpack(pack: Uint8Array<ArrayBuffer>) {
  const view = new DataView(pack.buffer);
  if (
    pack.length < 32 ||
    view.getUint32(0) !== 0x5041434b ||
    view.getUint32(4) !== 2 ||
    view.getUint32(8) > 250000
  )
    throw new Error("Invalid or oversized Git pack");
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-1", pack.subarray(0, -20)),
  );
  if (!digest.every((b, i) => b === pack[pack.length - 20 + i]))
    throw new Error("Git pack checksum failed");
  const git = gitFiles();
  const filepath = "objects/pack/incoming.pack";
  git.files.set(`${git.gitdir}/${filepath}`, pack);
  const { oids } = await indexPack({ ...git, dir: git.gitdir, filepath });
  if (oids.length !== view.getUint32(8)) throw new Error("Incomplete Git pack");
  return git;
}

async function mainHistory(local: GitFiles, main: string) {
  // Set visits newly added parents in breadth-first order.
  const history = new Set([main]);
  for (const oid of history) {
    const { commit } = await readCommit({ ...local, oid });
    for (const parent of commit.parent) history.add(parent);
  }
  return history;
}

/** After an adoption both parents can be shared with an external branch.
 * Discard any common commit that is an ancestor of another common commit.
 * Every parent of a shared commit is itself shared, so recording immediate
 * parents across the entire intersection covers every strict ancestor. */
function mergeBase(
  main: Set<string>,
  incoming: Set<string>,
  commits: Map<string, string[]>,
) {
  const common = [...main].filter((id) => incoming.has(id));
  const superseded = new Set<string>();
  for (const id of common) {
    for (const parent of commits.get(id) ?? []) superseded.add(parent);
  }
  return common.find((id) => !superseded.has(id));
}

/** Import is additive. Even an incoming main becomes a separate draft.
 * Verify the pack, all object identities and each historical World before
 * publishing a single ref. Never use an imported filename as an OS path. */
export function importBundle(
  store: RevisionStorage,
  state: RevisionState,
  bytes: Uint8Array,
) {
  return attempt(async () => {
    if (state.working !== state.captured)
      throw new Error("Make a checkpoint first.");
    const { pack, heads, refs } = header(bytes);
    const incoming = await unpack(pack);
    const { objects, commits } = await reachable(
      incoming,
      heads.map(([, head]) => head),
    );
    const git = gitFiles();
    for (const oid of objects) {
      const raw = await readObject({ ...incoming, oid, format: "content" });
      if (
        raw.format !== "content" ||
        (await writeObject({
          ...git,
          object: raw.object,
          format: "content",
          type: raw.type,
        })) !== oid ||
        !git.files.has(objectPath(oid))
      )
        throw new Error("Invalid Git object");
    }
    const verified = new Set<string>();
    for (const oid of commits.keys()) {
      const { commit } = await readCommit({ ...git, oid });
      if (verified.has(commit.tree)) continue;
      const world = await readWorld(git, oid);
      if (storyFromRecords(world.storyRecords).isErr())
        throw new Error("Invalid story in Git history.");
      verified.add(commit.tree);
    }
    const info = refs.get(metadata);
    const labels = info ? await readJson(incoming, info) : null;
    const catalog = structuredClone(state.catalog);
    // A native Git author may have created a fresh branch without Demiurge
    // metadata. Only propose against a real ancestor of that branch.
    const main = draft(catalog, "main").head;
    let history: Set<string> | undefined;
    for (const [ref, head] of heads) {
      const ancestors = new Set<string>();
      const pending = [head];
      while (pending.length) {
        const id = pending.pop();
        if (id && !ancestors.has(id)) {
          ancestors.add(id);
          pending.push(...(commits.get(id) ?? []));
        }
      }
      const name = ref.slice("refs/heads/".length);
      const label: unknown = Array.isArray(labels)
        ? labels.find((d) => d?.ref === name && d?.head === head)
        : undefined;
      const data = label && typeof label === "object" ? label : {};
      const title =
        "name" in data && typeof data.name === "string" ? data.name : name;
      let base: string;
      if (
        "base" in data &&
        typeof data.base === "string" &&
        ancestors.has(data.base)
      ) {
        base = data.base;
      } else if (ancestors.has(main)) {
        base = main;
      } else {
        history ??= await mainHistory(gitFiles(undefined, store), main);
        base = mergeBase(history, ancestors, commits) ?? head;
      }
      const imported: Draft = {
        id: crypto.randomUUID(),
        name: `Imported · ${title.slice(0, 150)}`,
        base,
        head,
      };
      if ("proposal" in data && typeof data.proposal === "string")
        imported.proposal = data.proposal.slice(0, 200);
      catalog.drafts.push(imported);
    }
    return checked(
      await store.publish(
        state,
        catalog,
        git.files,
        `Imported ${heads.length} Git versions`,
      ),
    );
  });
}
