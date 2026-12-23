import {
  hashBlob,
  readBlob,
  readCommit,
  readTree,
  type TreeEntry,
  writeBlob,
  writeCommit,
  writeTree,
} from "isomorphic-git";
import { isLinked, STORY_IDENTITY_PREFIX } from "~/storage/change-log";
import type { RevisionStorage } from "~/storage/revisions";
import {
  COLLECTION_NAMES,
  type CollectionName,
  type CollectionRecords,
  type StoredAgentRecord,
  type WorldRecords,
} from "~/storage/types";
import {
  checkStoredRecord,
  parseWorldFile,
  WORLD_FILE_FORMAT,
  worldFileCollections,
  worldFileVersion,
} from "~/storage/world-file";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
export const gitdir = "/repo";
export const oidPattern = /^[0-9a-f]{40}$/;
export const objectPath = (oid: string) =>
  `${gitdir}/objects/${oid.slice(0, 2)}/${oid.slice(2)}`;
export const json = (value: unknown) =>
  encoder.encode(`${JSON.stringify(value, null, 2)}\n`);

const unsupported = async () => {
  throw new Error("Unsupported Git filesystem operation");
};
function missing() {
  return Object.assign(new Error("Missing Git object"), { code: "ENOENT" });
}

/** Git plumbing only needs loose objects and, during import, a temporary pack.
 * New files live here until the adapter publishes the entire ref transaction. */
export function gitFiles(
  files = new Map<string, Uint8Array>(),
  storage?: RevisionStorage,
) {
  const cache = new Map<string, Uint8Array>();
  const promises = {
    async readFile(path: string) {
      const local = files.get(path) ?? cache.get(path);
      if (local) return local;
      if (storage && path?.startsWith("/repo/objects/")) {
        const result = await storage.object(path);
        if (result.isErr())
          throw new Error(
            result.error.kind === "failure"
              ? result.error.message
              : "Could not read Git storage",
          );
        if (result.value) {
          cache.set(path, result.value);
          return result.value;
        }
      }
      throw missing();
    },
    async writeFile(path: string, data: Uint8Array) {
      files.set(path, new Uint8Array(data));
    },
    async readdir(path: string) {
      return [...files.keys()]
        .filter((key) => key.startsWith(`${path}/`))
        .map((key) => key.slice(path.length + 1));
    },
    async stat(path: string) {
      if (!files.has(path)) throw missing();
      return {};
    },
    async mkdir() {},
    lstat: unsupported,
    rmdir: unsupported,
    unlink: unsupported,
    readlink: unsupported,
    symlink: unsupported,
  };
  return { fs: { promises }, gitdir, cache: {}, files };
}
export type GitFiles = ReturnType<typeof gitFiles>;
type RecordValue = CollectionRecords[CollectionName];
export const recordKey = (record: RecordValue) =>
  String("id" in record ? record.id : record.documentId);

const encodeKey = (key: string) =>
  [...encoder.encode(key)]
    .map((byte) =>
      (byte >= 97 && byte <= 122) || (byte >= 48 && byte <= 57) || byte === 45
        ? String.fromCharCode(byte)
        : `_${byte.toString(16).padStart(2, "0")}`,
    )
    .join("");

// Portable even on case-insensitive filesystems. Prefix protects device names.
async function pathOf(record: RecordValue) {
  const key = recordKey(record);
  const safe = encodeKey(key);
  return safe.length < 180
    ? `r-${safe}.json`
    : `key-${(await hashBlob({ object: json(key) })).oid}.json`;
}
const blob = (path: string, oid: string): TreeEntry => ({
  path,
  oid,
  mode: "100644",
  type: "blob",
});
export async function documentTree(
  git: GitFiles,
  records: WorldRecords,
  previous?: string,
) {
  const root: TreeEntry[] = [];
  const manifest = {
    format: WORLD_FILE_FORMAT,
    version: worldFileVersion(records),
  };
  root.push(
    blob("world.json", await writeBlob({ ...git, blob: json(manifest) })),
  );
  const old = previous ? await readTree({ ...git, oid: previous }) : null;
  for (const name of COLLECTION_NAMES) {
    const items = records[name];
    if (!items.length) continue;
    const prior = old?.tree.find((entry) => entry.path === name);
    const lookup = new Map(
      (prior ? (await readTree({ ...git, oid: prior.oid })).tree : []).map(
        (file) => [file.path, file.oid],
      ),
    );
    const entries: TreeEntry[] = [];
    for (const record of items) {
      const path = await pathOf(record);
      const bytes = json(record);
      const last = lookup.get(path);
      const oid =
        last && (await hashBlob({ object: bytes })).oid === last
          ? last
          : await writeBlob({ ...git, blob: bytes });
      entries.push(blob(path, oid));
    }
    root.push({
      type: "tree",
      path: name,
      mode: "040000",
      oid: await writeTree({ ...git, tree: entries }),
    });
  }
  return writeTree({ ...git, tree: root });
}

export function commitTree(
  git: GitFiles,
  tree: string,
  parent: string[],
  message: string,
  now: number,
) {
  const author = {
    name: "Demiurge",
    email: "writer@demiurge.invalid",
    timestamp: Math.floor(now / 1000),
    timezoneOffset: 0,
  };
  return writeCommit({
    ...git,
    commit: { tree, parent, message, author, committer: author },
  });
}

export async function readJson(git: GitFiles, oid: string): Promise<unknown> {
  return JSON.parse(decoder.decode((await readBlob({ ...git, oid })).blob));
}

/** Check tree shape, stable file identities and the ordinary import contract
 * before using historical or externally edited content as a working copy. */
export async function readWorld(
  git: GitFiles,
  oid: string,
): Promise<WorldRecords> {
  const { commit } = await readCommit({ ...git, oid });
  const root = (await readTree({ ...git, oid: commit.tree })).tree;
  const records: Partial<Record<CollectionName, RecordValue[]>> = {};
  const names = new Set<string>();
  let version: number | undefined;
  for (const dir of root) {
    if (names.has(dir.path)) throw new Error("Duplicate Git path");
    names.add(dir.path);
    if (dir.path === "world.json" && dir.mode === "100644") {
      const manifest = await readJson(git, dir.oid);
      if (
        !manifest ||
        typeof manifest !== "object" ||
        !("format" in manifest) ||
        manifest.format !== WORLD_FILE_FORMAT ||
        !("version" in manifest) ||
        typeof manifest.version !== "number" ||
        ![3, 4, 5, 6, 7].includes(manifest.version)
      )
        throw new Error("Unsupported World manifest");
      version = manifest.version;
      continue;
    }
    const name = COLLECTION_NAMES.find((n) => n === dir.path);
    if (!name || dir.type !== "tree")
      throw new Error(`Unexpected World path: ${dir.path}`);
    const rows: RecordValue[] = [];
    for (const file of (await readTree({ ...git, oid: dir.oid })).tree) {
      if (file.mode !== "100644")
        throw new Error("Expected a regular record file");
      const record = checkStoredRecord(name, await readJson(git, file.oid));
      if (record.isErr() || (await pathOf(record.value)) !== file.path)
        throw new Error(`Invalid record in ${name}/${file.path}`);
      rows.push(record.value);
    }
    records[name] = rows.sort((a, b) =>
      name === "snapshots"
        ? Number(recordKey(a)) - Number(recordKey(b))
        : recordKey(a) < recordKey(b)
          ? -1
          : 1,
    );
  }
  if (!names.has("world.json")) throw new Error("Missing world.json");
  // An empty collection has no directory. Fill in only those this version
  // holds, so one it doesn't hold is refused like an unknown key in a file.
  for (const name of worldFileCollections(version) ?? []) records[name] ??= [];
  const result = parseWorldFile(
    JSON.stringify({
      format: WORLD_FILE_FORMAT,
      version,
      records,
    }),
  );
  if (result.isErr()) throw new Error("Invalid or duplicate World records");
  return result.value;
}

export interface Revision {
  id: string;
  message: string;
  time: number;
  parent: string | undefined;
  root: string;
}

export async function revision(git: GitFiles, oid: string): Promise<Revision> {
  if (!oidPattern.test(oid)) throw new Error("Invalid revision");
  const { commit } = await readCommit({ ...git, oid });
  return {
    id: oid,
    message: commit.message.trim(),
    time: commit.author.timestamp * 1000,
    parent: commit.parent[0],
    root: commit.tree,
  };
}

/** Just opening an editor can append a recovery snapshot, and stored requests
 * and agent sessions stay through a switch (`installCheckout`), so they reach
 * the next checkpoint of whichever version is open. Both change the archival
 * tree but don't make a competing edit to the manuscript. */
export async function sameWork(git: GitFiles, a: string, b: string) {
  if (a === b) return true;
  const work = async (oid: string) => {
    const files: string[][] = [];
    for (const { path, oid: found } of (await readTree({ ...git, oid })).tree) {
      // The manifest's version only says which collections are in use.
      if (["snapshots", "requests", "world.json"].includes(path)) continue;
      if (path !== "agentRecords") files.push([path, found]);
      else files.push(...(await identityFiles(git, found)));
    }
    return JSON.stringify(files);
  };
  return (await work(a)) === (await work(b));
}

/** Of the agent records, the story's identity markers belong to a version. */
async function identityFiles(git: GitFiles, oid: string) {
  const files: string[][] = [];
  for (const file of (await readTree({ ...git, oid })).tree) {
    // A long key's path is a hash, so its record has to say what it is.
    const record = file.path.startsWith("key-")
      ? await readJson(git, file.oid)
      : null;
    const marker = record
      ? !isLinked("agentRecords", recordKey(record as StoredAgentRecord))
      : file.path.startsWith(`r-${encodeKey(STORY_IDENTITY_PREFIX)}`);
    if (marker) files.push([file.path, file.oid]);
  }
  return files;
}
