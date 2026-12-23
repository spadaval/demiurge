import { expect, test } from "bun:test";
import { IDBFactory as TestDatabase } from "fake-indexeddb";
import {
  openIndexedDbStorage,
  openRevisionStorage,
  upgrade,
} from "~/storage/indexeddb";
import { SPAWN_TIMEOUT_MS } from "~/test/spawn";
import { draft, Repository } from "./repository";

async function fixture(
  factory = new TestDatabase(),
  name: string = crypto.randomUUID(),
) {
  const storage = (
    await openIndexedDbStorage({ name, factory })
  )._unsafeUnwrap();
  const store = (await openRevisionStorage({ name, factory }))._unsafeUnwrap();
  const repo = new Repository(store, storage, {
    async flushAll() {},
    hasUnsavedChanges: () => false,
  });
  const write = async (title: string) =>
    (
      await storage.documents.save({
        id: "one",
        title,
        updatedAt: 1,
        content: [{ id: "a", type: "p", children: [{ text: title }] }],
      })
    )._unsafeUnwrap();
  return { repo, storage, store, write };
}
test("restore a Git checkpoint without erasing newer history", async () => {
  const { repo, write, storage } = await fixture();
  await write("First");
  const first = (await repo.checkpoint())._unsafeUnwrap();
  await write("Second");
  const second = (await repo.checkpoint())._unsafeUnwrap();
  const old = draft(first.catalog).head;
  const restored = (
    await repo.checkout({ ...second, action: { kind: "restore", oid: old } })
  )._unsafeUnwrap();
  expect((await storage.documents.load("one"))._unsafeUnwrap().title).toBe(
    "First",
  );
  expect(
    (await repo.log(draft(restored.catalog).head))._unsafeUnwrap().length,
  ).toBe(3);
});

test("a Git bundle can restore an isolated draft without touching Main", async () => {
  const { exportBundle, importBundle } = await import("./bundle");
  const { repo, store, write } = await fixture();
  await write("A sea of stars");
  const initial = (await repo.checkpoint())._unsafeUnwrap();
  const state = (
    await repo.change(initial, {
      kind: "fork",
      name: "Test",
      from: draft(initial.catalog).head,
    })
  )._unsafeUnwrap();
  const bytes = (await exportBundle(store, state))._unsafeUnwrap();
  const other = await fixture();
  await other.write("Do not replace");
  const first = (await other.repo.checkpoint())._unsafeUnwrap();
  const imported = (
    await importBundle(other.store, first, bytes)
  )._unsafeUnwrap();
  expect(imported.catalog.drafts).toHaveLength(3);
  expect(draft(imported.catalog).head).toBe(draft(first.catalog).head);
  expect(
    (await other.repo.read(draft(initial.catalog).head))._unsafeUnwrap()
      .documents[0]?.title,
  ).toBe("A sea of stars");
  bytes[bytes.length - 1] = 0;
  bytes[bytes.length - 2] = 0;
  bytes[bytes.length - 3] = 255;
  expect((await importBundle(other.store, imported, bytes)).isErr()).toBe(true);
});

test("proposals preserve draft identity, and restoring an operation undoes adoption", async () => {
  const { repo, write, storage } = await fixture();
  await write("Original");
  const main = (await repo.checkpoint())._unsafeUnwrap();
  const fork = (
    await repo.change(main, {
      kind: "fork",
      from: draft(main.catalog).head,
      name: "Proposal",
    })
  )._unsafeUnwrap();
  const id = fork.catalog.drafts[1]?.id ?? "";
  const switched = (
    await repo.checkout({ ...fork, action: { kind: "switch", id } })
  )._unsafeUnwrap();
  const proposed = (
    await repo.change(switched, { kind: "propose", id, text: "Let her live" })
  )._unsafeUnwrap();
  await write("Changed");
  const changes = (await repo.checkpoint())._unsafeUnwrap();
  expect(draft(changes.catalog).proposal).toBe(
    draft(proposed.catalog).proposal,
  );
  const back = (
    await repo.checkout({ ...changes, action: { kind: "switch", id: "main" } })
  )._unsafeUnwrap();
  expect(draft(back.catalog).head).toBe(draft(main.catalog).head);
  (
    await storage.snapshots.save({
      documentId: "one",
      reason: "periodic",
      content: [],
    })
  )._unsafeUnwrap();
  const ready = (await repo.checkpoint())._unsafeUnwrap();
  const adopted = (
    await repo.checkout({ ...ready, action: { kind: "adopt", id } })
  )._unsafeUnwrap();
  expect((await storage.documents.load("one"))._unsafeUnwrap().title).toBe(
    "Changed",
  );
  expect((await storage.snapshots.list("one"))._unsafeUnwrap()).toHaveLength(1);
  const undone = (
    await repo.checkout({
      ...adopted,
      action: { kind: "operation", id: ready.version },
    })
  )._unsafeUnwrap();
  expect((await storage.documents.load("one"))._unsafeUnwrap().title).toBe(
    "Original",
  );
  expect(draft(undone.catalog, id).proposal).toBe("Let her live");
  expect((await repo.operations(undone.version))._unsafeUnwrap()[1]?.id).toBe(
    adopted.version,
  );
});

test("a stale view, changed Main or failed transaction never overwrites prose", async () => {
  const { repo, store, write, storage } = await fixture();
  await write("Original");
  const main = (await repo.checkpoint())._unsafeUnwrap();
  const fork = (
    await repo.change(main, {
      kind: "fork",
      from: draft(main.catalog).head,
      name: "Alternate",
    })
  )._unsafeUnwrap();
  expect(
    (
      await repo.change(main, {
        kind: "fork",
        name: "stale",
        from: draft(main.catalog).head,
      })
    ).isErr(),
  ).toBe(true);
  const id = fork.catalog.drafts[1]?.id ?? "";
  const switched = (
    await repo.checkout({ ...fork, action: { kind: "switch", id } })
  )._unsafeUnwrap();
  await write("Candidate");
  expect(
    (
      await repo.checkout({
        ...switched,
        action: { kind: "switch", id: "main" },
      })
    ).isErr(),
  ).toBe(true);
  const changes = (await repo.checkpoint())._unsafeUnwrap();
  const proposed = (
    await repo.change(changes, { kind: "propose", id, text: "New ending" })
  )._unsafeUnwrap();
  (
    await repo.checkout({ ...proposed, action: { kind: "switch", id: "main" } })
  )._unsafeUnwrap();
  await write("Newer Main");
  const changed = (await repo.checkpoint())._unsafeUnwrap();
  expect(
    (
      await repo.checkout({ ...changed, action: { kind: "adopt", id } })
    ).isErr(),
  ).toBe(true);
  const records = (await storage.dump())._unsafeUnwrap();
  const broken = {
    ...records,
    documents: [
      {
        id: "bad",
        title: "invalid",
        content: [],
        updatedAt: 1,
        extra: () => false,
      },
    ],
  };
  expect(
    (
      await store.publish(changed, changed.catalog, new Map(), "failed", {
        kind: "restore",
        records: broken,
      })
    ).isErr(),
  ).toBe(true);
  expect((await storage.dump())._unsafeUnwrap()).toEqual(records);
  expect((await store.state())._unsafeUnwrap()).toEqual(changed);
});

test("no-op saves don't grow history and changing a single document reuses other blobs", async () => {
  const { repo, write, store, storage } = await fixture();
  await write("First");
  (
    await storage.documents.save({
      id: "../A/☕",
      title: "Other",
      content: [],
      updatedAt: 2,
    })
  )._unsafeUnwrap();
  const main = (await repo.checkpoint())._unsafeUnwrap();
  await write("First");
  const unchanged = (await repo.checkpoint())._unsafeUnwrap();
  expect(unchanged.version).toEqual(main.version);
  const size = (await store.objects())._unsafeUnwrap().size;
  await write("Second");
  const revision = (await repo.checkpoint())._unsafeUnwrap();
  expect((await store.objects())._unsafeUnwrap().size - size).toBe(4);
  expect(
    (await repo.read(draft(revision.catalog).head))._unsafeUnwrap(),
  ).toEqual((await storage.dump())._unsafeUnwrap());
  const blocked = new Repository(store, storage, {
    flushAll: async () => {},
    hasUnsavedChanges: () => true,
  });
  expect((await blocked.checkpoint("blocked")).isErr()).toBe(true);
  expect((await store.state())._unsafeUnwrap()).toEqual(revision);
});

test(
  "native Git can propose successive commits on the same branch",
  () => nativeProposals(false),
  SPAWN_TIMEOUT_MS,
);
test(
  "native Git proposals survive automatic recovery snapshots",
  () => nativeProposals(true),
  SPAWN_TIMEOUT_MS,
);

async function nativeProposals(withSnapshot: boolean) {
  const { mkdtemp, rm, readFile, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { exportBundle, importBundle } = await import("./bundle");
  const dir = await mkdtemp(join(tmpdir(), "demiurge-git-"));
  const git = (...args: string[]) => {
    const cmd = Bun.spawnSync(
      [
        "git",
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@demiurge.invalid",
        "-c",
        "commit.gpgsign=false",
        "-c",
        "core.hooksPath=/dev/null",
        ...args,
      ],
      {
        cwd: dir,
        env: { PATH: process.env.PATH, HOME: dir, GIT_CONFIG_NOSYSTEM: "1" },
      },
    );
    if (cmd.exitCode !== 0) throw Error(cmd.stderr.toString());
    return cmd.stdout.toString().trim();
  };
  try {
    const { store, repo, write, storage } = await fixture();
    await write("First");
    const main = (await repo.checkpoint())._unsafeUnwrap();
    await writeFile(
      join(dir, "out.bundle"),
      (await exportBundle(store, main))._unsafeUnwrap(),
    );
    git("clone", "out.bundle", "repo");
    git("-C", "repo", "fsck", "--full", "--strict");
    expect(git("-C", "repo", "rev-parse", "HEAD")).toBe(
      draft(main.catalog).head,
    );
    git("-C", "repo", "checkout", "-b", "revision");
    const path = join(dir, "repo", "documents", "r-one.json");
    const body = await readFile(path, "utf8");
    await writeFile(path, body.replaceAll("First", "After the storm"));
    git("-C", "repo", "commit", "-am", "Change the ending");
    git("-C", "repo", "bundle", "create", "../in.bundle", "revision");
    const bytes = new Uint8Array(await readFile(join(dir, "in.bundle")));
    // A real edit on Main must block adoption, but still show the branch's
    // actual starting point and changes in the comparison.
    await write("Intervening edit");
    const moved = (await repo.checkpoint())._unsafeUnwrap();
    const diverged = (await importBundle(store, moved, bytes))._unsafeUnwrap();
    const external = diverged.catalog.drafts[1];
    if (!external) throw Error("Missing external branch");
    expect(external.base).toBe(draft(main.catalog).head);
    expect(
      (await repo.sameWork(external.base, external.head))._unsafeUnwrap(),
    ).toBe(false);
    const blocked = (
      await repo.change(diverged, {
        kind: "propose",
        id: external.id,
        text: "Alternative",
      })
    )._unsafeUnwrap();
    expect(
      (
        await repo.checkout({
          ...blocked,
          action: { kind: "adopt", id: external.id },
        })
      ).isErr(),
    ).toBe(true);
    expect((await storage.documents.load("one"))._unsafeUnwrap().title).toBe(
      "Intervening edit",
    );
    (
      await repo.checkout({
        ...blocked,
        action: { kind: "operation", id: main.version },
      })
    )._unsafeUnwrap();
    // A recovery snapshot and a named checkpoint move Main without editing it.
    if (withSnapshot) {
      (
        await storage.snapshots.save({
          documentId: "one",
          reason: "periodic",
          content: [],
        })
      )._unsafeUnwrap();
      (await repo.checkpoint())._unsafeUnwrap();
      (await repo.checkpoint("Before import"))._unsafeUnwrap();
    }
    const reopened = (await store.state())._unsafeUnwrap();
    const imported = (
      await importBundle(store, reopened, bytes)
    )._unsafeUnwrap();
    expect(imported.catalog.drafts[1]?.base).toBe(draft(main.catalog).head);
    const id = imported.catalog.drafts[1]?.id ?? "";
    const proposed = (
      await repo.change(imported, {
        kind: "propose",
        id,
        text: "A different ending",
      })
    )._unsafeUnwrap();
    const adopted = (
      await repo.checkout({ ...proposed, action: { kind: "adopt", id } })
    )._unsafeUnwrap();
    expect((await storage.documents.load("one"))._unsafeUnwrap().title).toBe(
      "After the storm",
    );
    expect((await storage.snapshots.list("one"))._unsafeUnwrap()).toHaveLength(
      withSnapshot ? 1 : 0,
    );

    // Main has two parents after adoption. The shared draft tip descends
    // from the old Main, even if both parents are one hop away.
    const firstTip = git("-C", "repo", "rev-parse", "HEAD");
    await writeFile(path, body.replaceAll("First", "Landfall"));
    git("-C", "repo", "commit", "-am", "Continue the ending");
    git("-C", "repo", "bundle", "create", "../next.bundle", "revision");
    const nextBytes = new Uint8Array(await readFile(join(dir, "next.bundle")));
    const next = (
      await importBundle(store, adopted, nextBytes)
    )._unsafeUnwrap();
    const followUp = next.catalog.drafts.at(-1);
    if (!followUp) throw Error("Missing follow-up");
    expect(followUp.base).toBe(firstTip);
    const proposal = (
      await repo.change(next, {
        kind: "propose",
        id: followUp.id,
        text: "Continue the ending",
      })
    )._unsafeUnwrap();
    (
      await repo.checkout({
        ...proposal,
        action: { kind: "adopt", id: followUp.id },
      })
    )._unsafeUnwrap();
    expect((await storage.documents.load("one"))._unsafeUnwrap().title).toBe(
      "Landfall",
    );
    await writeFile(path, "{}");
    git("-C", "repo", "commit", "-am", "Invalid record");
    git("-C", "repo", "bundle", "create", "../invalid.bundle", "revision");
    const before = (await store.state())._unsafeUnwrap();
    const invalid = new Uint8Array(await readFile(join(dir, "invalid.bundle")));
    expect((await importBundle(store, before, invalid)).isErr()).toBe(true);
    expect((await store.state())._unsafeUnwrap()).toEqual(before);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("an existing version 5 World becomes Main without changing any records", async () => {
  const name = "worldcrafter-default";
  const factory = new TestDatabase();
  const document = { id: "one", title: "Ferry", updatedAt: 3, content: [] };
  const topic = {
    id: "t/topic",
    topicId: "t",
    kind: "topic",
    data: { title: "Crossing" },
    updatedAt: 4,
  };
  await new Promise<void>((resolve, reject) => {
    const open = factory.open(name, 5);
    open.onupgradeneeded = () => upgrade(open.result, 0, 5);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(["documents", "talkRecords"], "readwrite");
      tx.objectStore("documents").put(document);
      tx.objectStore("talkRecords").put(topic);
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
    };
  });
  const { repo, storage, store, write } = await fixture(factory, name);
  const original = (await storage.dump())._unsafeUnwrap();
  expect(original.documents).toEqual([document]);
  expect(original.talkRecords).toEqual([topic]);
  const first = (await repo.checkpoint())._unsafeUnwrap();
  expect(draft(first.catalog).id).toBe("main");
  expect((await storage.dump())._unsafeUnwrap()).toEqual(original);
  const oid = draft(first.catalog).head;
  await write("A new crossing");
  const newer = (await repo.checkpoint())._unsafeUnwrap();
  storage.close();
  store.close();
  const reopened = await fixture(factory, name);
  (
    await reopened.repo.checkout({ ...newer, action: { kind: "restore", oid } })
  )._unsafeUnwrap();
  expect((await reopened.storage.dump())._unsafeUnwrap()).toEqual(original);
});

test("only a concurrent publication can be skipped by automatic history", async () => {
  const { store, storage, write, repo } = await fixture();
  await write("saved");
  const initial = (await repo.checkpoint())._unsafeUnwrap();
  await write("earlier");
  const racing = new Repository(
    {
      ...store,
      publish(...args) {
        // IDB orders these transactions. The newer write must win.
        void write("newest");
        return store.publish(...args);
      },
    },
    storage,
    { async flushAll() {}, hasUnsavedChanges: () => false },
  );
  const lost = await racing.checkpoint();
  expect(lost._unsafeUnwrapErr().kind).toBe("concurrent");
  expect((await store.state())._unsafeUnwrap().version).toBe(initial.version);
  const latest = (await repo.checkpoint())._unsafeUnwrap();
  expect(
    (await repo.read(draft(latest.catalog).head))._unsafeUnwrap().documents[0]
      ?.title,
  ).toBe("newest");
  store.close();
  expect((await repo.checkpoint())._unsafeUnwrapErr().kind).toBe("history");
});

test("blank milestone and proposal labels cannot add or withdraw activity", async () => {
  const { repo, store } = await fixture();
  const first = (await repo.checkpoint())._unsafeUnwrap();
  const fork = (
    await repo.change(first, {
      kind: "fork",
      from: draft(first.catalog).head,
      name: "alternate",
    })
  )._unsafeUnwrap();
  const id = fork.catalog.drafts[1]?.id ?? "";
  for (const text of ["", "   "]) {
    expect((await repo.checkpoint(text)).isErr()).toBe(true);
    expect(
      (await repo.change(fork, { kind: "propose", id, text })).isErr(),
    ).toBe(true);
  }
  expect((await store.state())._unsafeUnwrap()).toEqual(fork);
  const proposed = (
    await repo.change(fork, { kind: "propose", id, text: "What if?" })
  )._unsafeUnwrap();
  const withdrawn = (
    await repo.change(proposed, { kind: "withdraw", id })
  )._unsafeUnwrap();
  expect(draft(withdrawn.catalog, id).proposal).toBeUndefined();
  expect((await repo.change(withdrawn, { kind: "withdraw", id })).isErr()).toBe(
    true,
  );
});
