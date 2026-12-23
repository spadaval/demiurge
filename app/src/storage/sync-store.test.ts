/** The writes sync makes to a world (`sync-store.ts`), on both adapters. */
import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import type { ResultAsync } from "neverthrow";
import {
  type ChangeMade,
  documentSubject,
  EMPTY_STATE,
  type HistoryChange,
  type HistoryEntry,
  type RecordChange,
  receiveEntry,
  stateOf,
} from "./change-log";
import { FIXTURE_NAME, readStores } from "./fixtures/old-world";
import { openIndexedDbStorage } from "./indexeddb";
import { createMemoryStorage } from "./memory";
import type { ReceivedEntries, RecordWrite, SyncState } from "./sync-store";
import type { JsonValue, StorageAdapter } from "./types";

const ADAPTERS: [string, () => Promise<StorageAdapter>][] = [
  ["memory", async () => createMemoryStorage()],
  [
    "IndexedDB",
    async () =>
      value(openIndexedDbStorage({ name: "w", factory: new IDBFactory() })),
  ],
];

async function value<T, E>(result: ResultAsync<T, E>): Promise<T> {
  return (await result)._unsafeUnwrap();
}

const row = (id: string, note: string, updatedAt = 1) => ({
  id,
  kind: "probe",
  data: { note },
  updatedAt,
});
const doc = (id: string, words: string, updatedAt = 1) => ({
  id,
  title: id,
  content: [{ type: "p", id: "p1", children: [{ text: words }] }] as JsonValue,
  updatedAt,
});
const note = (id: string, documentId: string, text: string) => ({
  id,
  documentId,
  kind: "note",
  data: { text },
  updatedAt: 1,
});

/** Entry `seq` of another device, which sets one part of a story record. */
function theirs(
  seq: number,
  change: string,
  id: string,
  records: RecordChange[] = [
    {
      collection: "storyRecords",
      key: id,
      before: null,
      after: seq,
      parts: [
        { part: "field:kind", after: "probe" },
        { part: "data:note", after: `phone ${seq}` },
      ],
    },
  ],
): HistoryEntry {
  return {
    kind: "edit",
    device: "phone",
    seq,
    at: 1000 + seq,
    version: "main",
    change,
    records,
    links: [],
  };
}
const made = (id: string, more: Partial<ChangeMade> = {}): ChangeMade => ({
  id,
  version: "main",
  who: "agent",
  why: { session: "s" },
  label: "theirs",
  burst: null,
  ...more,
});
const received = (
  entries: HistoryEntry[],
  about: Record<string, string> = {},
): ReceivedEntries => ({
  device: "phone",
  entries,
  changes: [...new Set(entries.map(({ change }) => change))].map((id) =>
    made(id),
  ),
  starts: [],
  about,
});
const phoneStart: HistoryEntry = {
  ...theirs(1, "run", "probe/9", []),
  kind: "start",
  reason: "created",
  mark: { head: null, exact: false, snapshot: null },
};
const write = (id: string, record: JsonValue | null): RecordWrite => ({
  collection: "storyRecords",
  key: id,
  record,
  deletedAt: 77,
});

/** Everything a failed write must leave alone. */
const everything = async (storage: StorageAdapter) => ({
  records: await value(storage.dump()),
  tombstones: await value(storage.storyRecords.listTombstones()),
  state: await value(storage.sync.state()),
  place: await value(storage.sync.place()),
  agreed: await value(storage.sync.agreed()),
  revisions: await value(storage.sync.revisions()),
  log: await value(storage.history.log()),
  changes: await value(storage.history.changes()),
  phone: await value(
    storage.sync.entries({ device: "phone", first: 1, last: 99 }),
  ),
});

describe.each(ADAPTERS)("what sync keeps, in %s", (_, open) => {
  /** A world that syncs, with one record and three entries. */
  async function syncing() {
    const storage = await open();
    await value(storage.storyRecords.save(row("probe/1", "one")));
    await value(storage.documents.save(doc("d", "Once")));
    const begun = await value(storage.sync.begin("token", "World"));
    const state: SyncState = {
      ...begun,
      world: "server-world",
      agreed: 1,
      sent: 3,
      upload: null,
    };
    await value(storage.sync.write({ from: begun, to: state }));
    return { storage, state };
  }

  test("turning sync on keeps the world as it is, and only once", async () => {
    const storage = await open();
    expect(await value(storage.sync.state())).toBeNull();
    await value(storage.storyRecords.save(row("probe/1", "one")));
    await value(
      storage.requests.save({
        id: "r",
        documentId: null,
        request: {},
        createdAt: 1,
      }),
    );
    const state = await value(storage.sync.begin("token", "World"));
    expect(state).toEqual({
      token: "token",
      world: null,
      version: "main",
      agreed: 0,
      sent: 0,
      upload: { through: 3, name: "World" },
      log: null,
    });
    expect(await value(storage.sync.state())).toEqual(state);
    // Later writing doesn't change what the first upload sends.
    await value(storage.storyRecords.save(row("probe/1", "two", 2)));
    expect(await value(storage.sync.agreed())).toEqual([
      { collection: "storyRecords", record: row("probe/1", "one") },
    ]);
    expect(
      (await storage.sync.begin("other", "World"))._unsafeUnwrapErr(),
    ).toEqual({ kind: "sync_moved" });
  });

  test("received entries land with their records and revision, as somebody else's", async () => {
    const { storage, state } = await syncing();
    const before = await value(storage.history.log());
    const mine = await value(storage.history.changes());
    const to = { ...state, agreed: 3 };
    const records = [
      write("probe/1", null),
      write("probe/2", row("probe/2", "phone 2", 2)),
    ];
    const gone: RecordChange = {
      collection: "storyRecords",
      key: "probe/1",
      before: 1,
      after: null,
      parts: [],
    };
    await value(
      storage.sync.write({
        from: state,
        to,
        agreed: records,
        live: { last: 3, records },
        received: [
          received([theirs(1, "run", "probe/1", [gone])]),
          received([theirs(2, "run", "probe/2")]),
        ],
        revisions: [
          { rev: 2, device: "phone", first: 1, last: 1 },
          { rev: 3, device: "phone", first: 2, last: 2 },
        ],
      }),
    );
    expect(await value(storage.sync.state())).toEqual(to);
    expect(await value(storage.storyRecords.list())).toEqual([
      row("probe/2", "phone 2", 2),
    ]);
    // Deleted when the other device deleted it.
    expect(await value(storage.storyRecords.listTombstones())).toEqual([
      { key: "probe/1", deletedAt: 77 },
    ]);
    // This device's own log hasn't changed.
    expect(await value(storage.history.log())).toEqual(before);
    expect(await value(storage.history.changes())).toEqual(mine);
    const entries = await value(
      storage.sync.entries({ device: "phone", first: 1, last: 2 }),
    );
    expect(entries.map(({ seq }) => seq)).toEqual([1, 2]);
    expect(await value(storage.sync.details(entries))).toEqual({
      changes: [made("run")],
      starts: [],
    });
    expect(
      (await value(storage.sync.revisions())).map(({ rev }) => rev),
    ).toEqual([2, 3]);
    // The next edit here takes this device's next place.
    await value(storage.storyRecords.save(row("probe/3", "mine")));
    expect((await value(storage.history.log())).at(-1)?.seq).toBe(4);
  });

  test.each([
    [
      "a record storage can't keep",
      [write("probe/1", null), write("bad", (() => 1) as never)],
      [theirs(1, "run", "probe/1")],
    ],
    [
      "an entry without its change",
      [write("probe/1", null)],
      [theirs(1, "run", "probe/1"), theirs(2, "lost", "probe/1")],
    ],
    [
      "an entry without any change",
      [write("probe/1", null)],
      [theirs(1, "run", "probe/1")],
      { changes: [] },
    ],
    ["a start without its state", [write("probe/1", null)], [phoneStart]],
    [
      "a state without its start",
      [write("probe/1", null)],
      [theirs(1, "run", "probe/1")],
      { starts: [{ seq: 1, state: EMPTY_STATE }] },
    ],
    [
      "an entry of a third device",
      [write("probe/1", null)],
      [{ ...theirs(1, "run", "probe/1"), device: "tablet" }],
    ],
    [
      "the same entry twice",
      [write("probe/1", null)],
      [theirs(1, "run", "probe/1"), theirs(1, "run", "probe/2")],
    ],
  ] as [
    string,
    RecordWrite[],
    HistoryEntry[],
    Partial<ReceivedEntries>?,
  ][])("nothing lands when a write fails on %s", async (_, ...[
    records,
    entries,
    more,
  ]) => {
    const { storage, state } = await syncing();
    const before = await everything(storage);
    const result = await storage.sync.write({
      from: state,
      to: { ...state, agreed: 2 },
      agreed: records,
      live: { last: 3, records },
      received: [{ ...received(entries), changes: [made("run")], ...more }],
      revisions: [{ rev: 2, device: "phone", first: 1, last: 1 }],
    });
    expect(result._unsafeUnwrapErr().kind).toBe("failure");
    expect(await everything(storage)).toEqual(before);
  });

  test("a push with nothing new for this device doesn't hide the one after it", async () => {
    const { storage, state } = await syncing();
    await value(
      storage.sync.write({
        from: state,
        to: { ...state, agreed: 3 },
        received: [received([]), received([theirs(1, "run", "probe/1")])],
      }),
    );
    expect(
      await value(storage.sync.entries({ device: "phone", first: 1, last: 9 })),
    ).toHaveLength(1);
  });

  test("a write worked out before this device wrote again changes nothing", async () => {
    const { storage, state } = await syncing();
    await value(storage.storyRecords.save(row("probe/1", "typed since", 5)));
    const before = await everything(storage);
    const next = {
      from: state,
      to: { ...state, agreed: 2 },
      live: { last: 3, records: [write("probe/1", null)] },
    };
    expect((await storage.sync.write(next))._unsafeUnwrapErr()).toEqual({
      kind: "sync_moved",
    });
    // So does one worked out from a state another sync has moved on.
    expect(
      (
        await storage.sync.write({
          from: { ...state, agreed: 0 },
          to: next.to,
        })
      )._unsafeUnwrapErr(),
    ).toEqual({ kind: "sync_moved" });
    expect(await everything(storage)).toEqual(before);
  });

  test("entries that arrive before older ones of their change can still be looked up", async () => {
    const { storage, state } = await syncing();
    const start: HistoryEntry = {
      ...theirs(1, "began", "probe/9", []),
      kind: "start",
      reason: "created",
      mark: { head: null, exact: false, snapshot: null },
    };
    const parts = [
      received([theirs(4, "run", "probe/9")]),
      {
        ...received([
          start,
          theirs(2, "run", "probe/9"),
          theirs(3, "run", "probe/8"),
        ]),
        starts: [
          {
            seq: 1,
            state: { ...EMPTY_STATE, storyRecords: [row("probe/9", "old")] },
          },
        ],
      },
    ];
    let from = state;
    for (const part of parts) {
      const to = { ...from, agreed: from.agreed + 1 };
      await value(storage.sync.write({ from, to, received: [part] }));
      from = to;
    }
    const at = (seq: number) =>
      value(
        storage.history.recordAt(
          { device: "phone", seq },
          "storyRecords",
          "probe/9",
        ),
      );
    expect(await at(1)).toEqual(row("probe/9", "old"));
    expect(await at(3)).toEqual(row("probe/9", "phone 2", 2));
    expect(await at(4)).toEqual(row("probe/9", "phone 4", 4));
  });

  test("a new world is filled from the server without recording a change", async () => {
    const storage = await open();
    const records = {
      ...EMPTY_STATE,
      storyRecords: [row("probe/1", "theirs")],
      documents: [doc("d", "Once")],
    };
    const state: SyncState = {
      token: null,
      world: "server-world",
      version: "main",
      agreed: 9,
      sent: 0,
      upload: null,
      log: { next: 1, through: 9 },
    };
    await value(storage.sync.open({ state, records, device: "tablet" }));
    expect(await value(storage.sync.state())).toEqual(state);
    expect(stateOf(await value(storage.dump()))).toEqual(records);
    expect(await value(storage.sync.agreed())).toHaveLength(2);
    expect(await value(storage.history.log())).toEqual([]);
    expect(await value(storage.history.starts())).toEqual([]);
    expect((await value(storage.history.changes())).changes).toEqual([]);
    expect(await value(storage.history.worldAt())).toEqual(records);

    // Its own history starts from what it was given.
    await value(storage.documents.save(doc("d", "Once more", 2)));
    const [entry] = await value(storage.history.log());
    expect(entry).toMatchObject({ device: "tablet", seq: 1 });
    expect(await value(storage.history.worldAt())).toEqual(
      stateOf(await value(storage.dump())),
    );
    expect(
      await value(
        storage.history.recordAt(
          { device: "tablet", seq: 1 },
          "documents",
          "d",
        ),
      ),
    ).toEqual(doc("d", "Once more", 2));
    expect((await storage.sync.open({ state, records })).isErr()).toBe(true);
  });

  test("a world that holds anything isn't filled from the server", async () => {
    const storage = await open();
    await value(storage.storyRecords.save(row("probe/1", "mine")));
    const before = await everything(storage);
    const state = { ...(await syncing()).state };
    expect(
      (
        await storage.sync.open({ state, records: EMPTY_STATE })
      )._unsafeUnwrapErr(),
    ).toEqual({ kind: "sync_moved" });
    expect(await everything(storage)).toEqual(before);
  });

  test("a device with a new ID goes on listing its whole history", async () => {
    const storage = await open();
    const save = (n: number, change = `c${n}`) =>
      value(
        storage.documents.save(doc("d", `words ${n}`, n), {
          who: "writer",
          change,
        }),
      );
    // Entry 1 is the start.
    await value(
      storage.annotations.save(note("n", "d", "why?"), {
        who: "agent",
        change: "both",
      }),
    );
    await save(3);
    await value(
      storage.annotations.save(note("n", "d", "because"), {
        who: "agent",
        change: "both",
      }),
    );
    await save(5);
    const was = (await value(storage.sync.place())).device;
    const read = async () => {
      const strip = <T extends { device: string }>(items: readonly T[]) =>
        items.map((item) => ({ ...item, device: "-" }));
      const pages = [];
      let before: number | undefined;
      do {
        const page = await value(
          storage.history.changes({
            limit: 2,
            ...(before === undefined ? {} : { before }),
          }),
        );
        pages.push(...strip(page.changes));
        before = page.next ?? undefined;
      } while (before !== undefined);
      return {
        pages,
        about: strip(
          (await value(storage.history.changes({ document: "d" }))).changes,
        ),
        both: strip(await value(storage.history.entries("both"))),
        log: strip(await value(storage.history.log())),
        part: strip(await value(storage.history.log({ after: 2, limit: 2 }))),
        starts: strip(await value(storage.history.starts())),
        worlds: await Promise.all(
          [1, 2, 3, 4, 5, undefined].map((seq) =>
            value(storage.history.worldAt(seq === undefined ? {} : { seq })),
          ),
        ),
      };
    };
    const before = await read();
    await value(storage.sync.rename({ was, device: "copy", after: 3 }));
    expect(await read()).toEqual(before);
    expect(await value(storage.sync.place())).toEqual({
      device: "copy",
      last: 5,
      version: "main",
      line: [{ device: was, through: 3 }],
    });
    expect(
      (await value(storage.history.log())).map(({ device }) => device),
    ).toEqual([was, was, was, "copy", "copy"]);
    for (const [device, seq, words] of [
      [was, 3, "words 3"],
      ["copy", 4, "words 3"],
      ["copy", 5, "words 5"],
    ] as const)
      expect(
        await value(
          storage.history.recordAt({ device, seq }, "documents", "d"),
        ),
      ).toEqual(doc("d", words, Number(words.at(-1))));

    // The other copy's entry 4 takes the place that is free now.
    const begun = await value(storage.sync.begin("token", "World"));
    await value(
      storage.sync.write({
        from: begun,
        to: { ...begun, agreed: 1 },
        received: [
          {
            ...received([{ ...theirs(4, "both", "probe/1"), device: was }]),
            device: was,
          },
        ],
      }),
    );
    expect(await read()).toEqual(before);
    const other = await value(
      storage.sync.entries({ device: was, first: 1, last: 9 }),
    );
    expect(other.map(({ seq }) => seq)).toEqual([1, 2, 3, 4]);
    expect(
      await value(
        storage.history.recordAt(
          { device: was, seq: 4 },
          "storyRecords",
          "probe/1",
        ),
      ),
    ).toEqual(row("probe/1", "phone 4", 4));

    // Typing goes on in the change it was in, and a second rename works too.
    await save(6, "c5");
    await value(
      storage.sync.rename({ was: "copy", device: "third", after: 5 }),
    );
    expect(await value(storage.history.entries("c5"))).toMatchObject([
      { device: "copy", seq: 5 },
      { device: "third", seq: 6 },
    ]);
    expect(await value(storage.history.worldAt())).toEqual(
      stateOf(await value(storage.dump())),
    );
    expect(
      (
        await storage.sync.rename({ was: "copy", device: "x", after: 6 })
      ).isErr(),
    ).toBe(true);
  });
});

test("a received edit of an annotation can be found by its document", async () => {
  const factory = new IDBFactory();
  const storage = await value(
    openIndexedDbStorage({ name: FIXTURE_NAME, factory }),
  );
  const begun = await value(storage.sync.begin("token", "World"));
  const edit: RecordChange = {
    collection: "annotations",
    key: "n",
    before: 1,
    after: 2,
    parts: [
      { part: "field:data", before: { text: "a" }, after: { text: "b" } },
    ],
  };
  await value(
    storage.sync.write({
      from: begun,
      to: { ...begun, agreed: 1 },
      received: [received([theirs(1, "run", "", [edit])], { n: "d" })],
    }),
  );
  const { stores } = await readStores(factory);
  expect(JSON.stringify(stores.historyTouches)).toContain(
    JSON.stringify(documentSubject("d")),
  );
});

test("every record reads as it was after each entry, however often the ID changed", async () => {
  for (const [, open] of ADAPTERS) {
    const storage = await open();
    const save = async (from: number, to: number) => {
      for (let n = from; n <= to; n += 1)
        await value(
          storage.documents.save(
            {
              ...doc("d", `words ${n}`, n),
              // Only the first entry gives the title.
              title: "Tides",
            },
            { who: "writer", change: `c${n >> 1}` },
          ),
        );
    };
    await save(2, 9);
    const read = async () => {
      const log = await value(storage.history.log());
      return Promise.all(
        log.map(async ({ device, seq }) => [
          seq,
          await value(
            storage.history.recordAt({ device, seq }, "documents", "d"),
          ),
        ]),
      );
    };
    const before = await read();
    expect(before[4]).toEqual([
      5,
      { ...doc("d", "words 5", 5), title: "Tides" },
    ]);
    // Two that keep entries, one that keeps none, and one more that does.
    for (const [device, after] of [
      ["second", 3],
      ["third", 6],
      ["fourth", 6],
      ["fifth", 8],
    ] as const) {
      const { device: was } = await value(storage.sync.place());
      await value(storage.sync.rename({ was, device, after }));
      expect(await read()).toEqual(before);
    }
    // What another copy wrote after "second" can't be read alone: this
    // device doesn't know what it followed. It says so.
    const begun = await value(storage.sync.begin("token", "World"));
    const entry = { ...theirs(7, "x", "probe/1"), device: "second" };
    await value(
      storage.sync.write({
        from: begun,
        to: { ...begun, agreed: 1 },
        received: [{ ...received([entry]), device: "second" }],
      }),
    );
    expect(
      await value(
        storage.history.recordAt(
          { device: "second", seq: 7 },
          "documents",
          "d",
        ),
      ),
    ).toBeNull();
    expect(await read()).toEqual(before);
  }
});

test("a change is the same whatever order its entries arrive in", () => {
  const entries = [1, 2, 3].map((seq) => theirs(seq, "run", "probe/9"));
  const changeOf = (order: readonly number[]) => {
    let held: HistoryChange | undefined;
    for (const seq of order)
      held = receiveEntry(
        entries[seq - 1] as HistoryEntry,
        made("run"),
        held,
        () => undefined,
      ).change;
    return held;
  };
  const inOrder = changeOf([1, 2, 3]);
  expect(inOrder).toMatchObject({
    device: "phone",
    firstSeq: 1,
    lastSeq: 3,
    startedAt: 1001,
    endedAt: 1003,
    entries: 3,
  });
  for (const order of [
    [3, 1, 2],
    [2, 3, 1],
  ])
    expect(changeOf(order)).toEqual(inOrder);
});
