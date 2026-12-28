/** Decision 3 of mission worldcrafter-ezlm, row by row. */
import { describe, expect, test } from "bun:test";
import type { LoggedCollectionName } from "../../storage/change-log";
import type { JsonValue } from "../../storage/types";
import { type Conflict, GONE, type Text } from "./conflicts";
import { clustersChanged, mergeCluster, namesByCluster } from "./merge";
import {
  baseWorld,
  beat,
  edited,
  type Json,
  loadProblem,
  messageAt,
  nodeRecord,
  paragraph,
  pendingAt,
  reading,
  sceneRecord,
  segment,
} from "./trial-world";
import {
  changesBetween,
  nameOf,
  put,
  recordOf,
  remember,
  type World,
} from "./world";

type Change = (record: Json) => Json | undefined;
type Edit = (world: World) => World;

const base = baseWorld();
const on =
  (collection: LoggedCollectionName, key: string, change: Change): Edit =>
  (world) =>
    edited(world, collection, key, 100, change);
const both =
  (...edits: Edit[]): Edit =>
  (world) =>
    edits.reduce((next, edit) => edit(next), world);
const gone =
  (collection: LoggedCollectionName, key: string): Edit =>
  (world) =>
    edited(world, collection, key, 100, () => undefined);

/** Three states combined, for the rows of decision 3. */
function merge(agreed: World, server: World, local: World) {
  const wrote = (device: string, to: World) => {
    const records = changesBetween(agreed, to);
    return remember(agreed, [
      {
        kind: "edit",
        device,
        seq: 1,
        at: 1,
        version: "main",
        change: device,
        records,
        links: [],
      },
    ]);
  };
  const [theirs, ours] = [wrote("server", server), wrote("local", local)];
  const merging = {
    agreed,
    server: theirs.world,
    end: ours.world,
    sources: { server: theirs.sources, local: ours.sources },
  };
  const world = new Map(server);
  const conflicts: Conflict[] = [];
  const names = namesByCluster(clustersChanged(agreed, ours.world), [
    agreed,
    theirs.world,
    ours.world,
  ]);
  for (const [cluster, held] of names) {
    const merged = mergeCluster(cluster, merging, ours, held);
    for (const [name, record] of merged.records) put(world, name, record);
    conflicts.push(...merged.conflicts());
  }
  return { world, conflicts };
}

function combine(server: Edit, local: Edit) {
  const before = [server(base), local(base)] as const;
  const merged = merge(base, ...before);
  expect(loadProblem(merged.world)).toBeNull();
  // Nothing it found is in the world it returns.
  expect(
    [...merged.world.keys()].filter((name) => name.includes("sync-conflict")),
  ).toEqual([]);
  return merged;
}
const recordIn = (
  world: World,
  collection: LoggedCollectionName,
  key: string,
): Json | undefined => {
  const held = world.get(nameOf(collection, key));
  return held && (recordOf(held) as Json);
};
const dataIn = (...args: Parameters<typeof recordIn>) =>
  recordIn(...args)?.data as Json;
const listed = (conflicts: readonly Conflict[]) =>
  conflicts.map(({ key, unit, texts }) => [
    key,
    unit,
    texts.map(({ from: _, ...text }): Text => text),
  ]);
const value = (value: JsonValue): Text => ({ value });

const placed = <T>(items: readonly T[], at: number, ...more: T[]): T[] => [
  ...items.slice(0, at),
  ...more,
  ...items.slice(at),
];

// Documents
const doc = (change: (content: Json[]) => Json[]): Edit =>
  on("documents", "d1", (record) => ({
    ...record,
    content: change(record.content as Json[]),
  }));
const rewrite = (id: string, text: string): Edit =>
  doc((content) =>
    content.map((block) =>
      block.id === id
        ? paragraph(id, text)
        : block.type === "ai_segment"
          ? {
              ...block,
              children: (block.children as Json[]).map((child) =>
                child.id === id ? paragraph(id, text) : child,
              ),
            }
          : block,
    ),
  );
const without = (id: string): Edit =>
  doc((content) => content.filter((block) => block.id !== id));
const accept: Edit = doc((content) =>
  content.flatMap((block) =>
    block.type === "ai_segment" ? (block.children as Json[]) : [block],
  ),
);
const insert = (at: number, ...blocks: Json[]): Edit =>
  doc((content) => placed(content, at, ...blocks));
const move = (id: string, to: number): Edit =>
  doc((content) => {
    const block = content.find((other) => other.id === id) as Json;
    return placed(
      content.filter((other) => other !== block),
      to,
      block,
    );
  });
const outline = (world: World): unknown[] =>
  (recordIn(world, "documents", "d1")?.content as Json[]).map((block) =>
    block.type === "ai_segment"
      ? [block.id, (block.children as Json[]).map(({ id }) => id)]
      : block.id,
  );
const textsOf = (world: World) =>
  Object.fromEntries(
    (recordIn(world, "documents", "d1")?.content as Json[])
      .flatMap((block) =>
        block.type === "ai_segment" ? (block.children as Json[]) : [block],
      )
      .map((block) => [block.id, (block.children as Json[])[0]?.text]),
  );

describe("paragraphs", () => {
  test("changed in different places: both stay", () => {
    const { world, conflicts } = combine(
      rewrite("b1", "A"),
      rewrite("b2", "B"),
    );
    expect(textsOf(world)).toMatchObject({ b1: "A", b2: "B" });
    expect(conflicts).toEqual([]);
  });
  test("the same change: nothing to say", () => {
    const { world, conflicts } = combine(
      rewrite("b1", "A"),
      rewrite("b1", "A"),
    );
    expect(textsOf(world)).toMatchObject({ b1: "A" });
    expect(conflicts).toEqual([]);
  });
  test("both changed one: this device's stays and the other is listed", () => {
    const { world, conflicts } = combine(
      rewrite("b1", "A"),
      rewrite("b1", "B"),
    );
    expect(textsOf(world)).toMatchObject({ b1: "B" });
    expect(listed(conflicts)).toEqual([
      ["d1", "block:b1", [value(paragraph("b1", "A"))]],
    ]);
  });
  test("additions, removals and moves all apply", () => {
    const { world, conflicts } = combine(
      both(insert(1, paragraph("a", "A")), without("b2")),
      both(insert(1, paragraph("b", "B")), move("b3", 0)),
    );
    expect(outline(world)).toEqual([
      "b3",
      "b1",
      "a",
      "b",
      ["g1", ["c1", "c2"]],
    ]);
    expect(conflicts).toEqual([]);
  });
  test("both moved one: this device's place wins, unlisted", () => {
    const { world, conflicts } = combine(move("b3", 0), move("b3", 1));
    expect(outline(world)).toEqual(["b1", "b3", "b2", ["g1", ["c1", "c2"]]]);
    expect(conflicts).toEqual([]);
  });
  test("edited here, deleted there: it stays in its place, and is listed", () => {
    const { world, conflicts } = combine(without("b2"), rewrite("b2", "B"));
    expect(outline(world)).toEqual(["b1", "b2", ["g1", ["c1", "c2"]], "b3"]);
    expect(textsOf(world)).toMatchObject({ b2: "B" });
    expect(listed(conflicts)).toEqual([["d1", "block:b2", [GONE]]]);
  });
  test("deleted here, edited there: the same", () => {
    const { world, conflicts } = combine(rewrite("b2", "A"), without("b2"));
    expect(outline(world)).toEqual(["b1", "b2", ["g1", ["c1", "c2"]], "b3"]);
    expect(textsOf(world)).toMatchObject({ b2: "A" });
    expect(listed(conflicts)).toEqual([["d1", "block:b2", [GONE]]]);
  });
  test("moved on one device, deleted on the other: deleted", () => {
    expect(outline(combine(without("b3"), move("b3", 0)).world)).not.toContain(
      "b3",
    );
  });
});

describe("a block is in the document once", () => {
  const cases: [string, Edit, Edit, unknown[]][] = [
    [
      "moved",
      move("b1", 2),
      rewrite("b1", "x"),
      ["b2", ["g1", ["c1", "c2"]], "b1", "b3"],
    ],
    ["accepted", accept, rewrite("c1", "x"), ["b1", "b2", "c1", "c2", "b3"]],
    [
      "deleted",
      without("b1"),
      rewrite("b1", "x"),
      ["b1", "b2", ["g1", ["c1", "c2"]], "b3"],
    ],
    // Rejected text that was edited stays unaccepted, in its segment.
    [
      "rejected",
      without("g1"),
      rewrite("c1", "x"),
      ["b1", "b2", ["g1", ["c1"]], "b3"],
    ],
  ];
  for (const [what, there, here, expected] of cases)
    test(`${what} on one device and edited on the other`, () => {
      for (const { world } of [combine(there, here), combine(here, there)]) {
        expect(outline(world)).toEqual(expected);
        expect(Object.values(textsOf(world))).toContain("x");
      }
    });
  test("both accepted the segment, and one moved a block of it", () => {
    const { world } = combine(accept, both(accept, move("c2", 0)));
    expect(outline(world)).toEqual(["c2", "b1", "b2", "c1", "b3"]);
  });
  test("accepted on one device while the other added to it", () => {
    const more = doc((content) =>
      content.map((block) =>
        block.id === "g1"
          ? segment("g1", [
              ...(block.children as Json[]),
              paragraph("c3", "new"),
            ])
          : block,
      ),
    );
    const { world } = combine(accept, more);
    // Nobody accepted what was added.
    expect(outline(world).flat(2).sort()).toEqual(
      ["b1", "b2", "b3", "c1", "c2", "c3", "g1"].sort(),
    );
    expect(outline(world)).toContainEqual(["g1", ["c3"]]);
  });
  test("an ID that names a segment on one device and a paragraph on the other", () => {
    const other = doc((content) =>
      content.map((block) =>
        block.id === "g1" ? paragraph("g1", "x") : block,
      ),
    );
    const { conflicts } = combine(rewrite("c1", "A"), other);
    expect(conflicts.map(({ unit }) => unit)).toEqual(["content"]);
  });
});

/** One text two devices can each change, in each kind of record. */
const FIELDS: [
  string,
  (text: string) => Edit,
  Edit,
  string,
  (w: World) => unknown,
][] = [
  [
    "a title",
    (title) => on("documents", "d1", (record) => ({ ...record, title })),
    rewrite("b1", "elsewhere"),
    "title",
    (world) => recordIn(world, "documents", "d1")?.title,
  ],
  [
    "a story field",
    (summary) =>
      on("storyRecords", "scene/s1", (record) => ({
        ...record,
        data: { ...(record.data as Json), summary },
      })),
    on("storyRecords", "scene/s1", (record) => ({
      ...record,
      data: { ...(record.data as Json), title: "elsewhere" },
    })),
    "data:summary",
    (world) => dataIn(world, "storyRecords", "scene/s1").summary,
  ],
  [
    "a tree node",
    (text) =>
      on("treeRecords", "tree1/node/n1", (record) => ({
        ...record,
        data: { ...(record.data as Json), text },
      })),
    on("treeRecords", "tree1/node/n1", (record) => ({
      ...record,
      data: { ...(record.data as Json), direction: "elsewhere" },
    })),
    "data:text",
    (world) => dataIn(world, "treeRecords", "tree1/node/n1").text,
  ],
];
for (const [what, write, elsewhere, unit, read] of FIELDS)
  describe(what, () => {
    test("changed in different parts: both stay", () => {
      const { world, conflicts } = combine(write("A"), elsewhere);
      expect(read(world)).toBe("A");
      expect(JSON.stringify([...world.values()].map(recordOf))).toContain(
        "elsewhere",
      );
      expect(conflicts).toEqual([]);
    });
    test("the same change: nothing to say", () => {
      expect(combine(write("A"), write("A")).conflicts).toEqual([]);
    });
    test("changed by both: this device's stays and the other is listed", () => {
      const { world, conflicts } = combine(write("A"), write("B"));
      expect(read(world)).toBe("B");
      expect(conflicts).toMatchObject([{ unit, texts: [value("A")] }]);
    });
  });

describe("a record one device deleted and the other edited", () => {
  const cases: [string, LoggedCollectionName, string, Edit][] = [
    ["a document", "documents", "d1", rewrite("b1", "x")],
    [
      "a scene",
      "storyRecords",
      "scene/s2",
      on("storyRecords", "scene/s2", (r) => ({
        ...r,
        data: { ...(r.data as Json), title: "x" },
      })),
    ],
    [
      "a tree node",
      "treeRecords",
      "tree1/node/n2",
      on("treeRecords", "tree1/node/n2", (r) => ({
        ...r,
        data: { ...(r.data as Json), text: "x" },
      })),
    ],
  ];
  for (const [what, collection, key, edit] of cases)
    test(`${what} stays whole, with the edit, and is listed`, () => {
      for (const { world, conflicts } of [
        combine(gone(collection, key), edit),
        combine(edit, gone(collection, key)),
      ]) {
        expect(recordIn(world, collection, key)).toEqual(
          recordIn(edit(base), collection, key) as Json,
        );
        expect(listed(conflicts)).toEqual([[key, null, [GONE]]]);
      }
    });
  test("goes when nobody edited it", () => {
    const { world, conflicts } = combine(gone("documents", "d1"), both());
    expect(recordIn(world, "documents", "d1")).toBeUndefined();
    expect(conflicts).toEqual([]);
  });
});

describe("scene order", () => {
  const order = (change: (ids: string[]) => string[]): Edit =>
    on("storyRecords", "sceneOrder", (record) => ({
      ...record,
      data: change(record.data as string[]),
    }));
  const add = (id: string, at: number): Edit =>
    both(
      on("storyRecords", `scene/${id}`, () => ({ ...sceneRecord(id) })),
      order((ids) => placed(ids, at, id)),
    );
  const remove = (id: string): Edit =>
    both(
      gone("storyRecords", `scene/${id}`),
      order((ids) => ids.filter((other) => other !== id)),
    );
  const orderIn = (world: World) =>
    recordIn(world, "storyRecords", "sceneOrder")?.data;

  test("additions, removals and moves all apply", () => {
    const { world, conflicts } = combine(
      both(add("a", 4), remove("s2")),
      both(
        add("b", 4),
        order(() => ["s4", "s1", "s2", "s3", "b"]),
      ),
    );
    expect(orderIn(world)).toEqual(["s4", "s1", "s3", "a", "b"]);
    expect(conflicts).toEqual([]);
  });
  test("both moved one scene: this device's place wins, unlisted", () => {
    const { world, conflicts } = combine(
      order(() => ["s4", "s1", "s2", "s3"]),
      order(() => ["s1", "s4", "s2", "s3"]),
    );
    expect(orderIn(world)).toEqual(["s1", "s4", "s2", "s3"]);
    expect(conflicts).toEqual([]);
  });
  test("a scene kept for its edit keeps its place", () => {
    const edit = on("storyRecords", "scene/s2", (record) => ({
      ...record,
      data: { ...(record.data as Json), title: "x" },
    }));
    for (const { world } of [
      combine(remove("s2"), edit),
      combine(edit, remove("s2")),
    ])
      expect(orderIn(world)).toEqual(["s1", "s2", "s3", "s4"]);
  });
});

const inData = (key: string, change: (data: Json) => Json): Edit =>
  on("annotations", key, (record) => ({
    ...record,
    data: change(record.data as Json),
  }));

describe("beats", () => {
  const key = "passage-beats:d1";
  const beats = (change: (beats: Json[]) => Json[]): Edit =>
    inData(key, (data) => ({ ...data, beats: change(data.beats as Json[]) }));
  const beatsIn = (world: World) =>
    (dataIn(world, "annotations", key).beats as Json[]).map(
      ({ id, summary }) => `${id} ${summary}`,
    );
  test("additions, removals, moves and edits of different ones apply", () => {
    const { world, conflicts } = combine(
      beats(([x1, x2]) => [x1 as Json, beat("a", "A"), x2 as Json]),
      beats(([x1]) => [beat("x2", "B"), x1 as Json, beat("b", "B")]),
    );
    expect(beatsIn(world)).toEqual(["x2 B", "x1 ‹x1›", "a A", "b B"]);
    expect(conflicts).toEqual([]);
  });
  test("changed by both: this device's stays and the other is listed", () => {
    const write = (text: string) =>
      beats(([, x2]) => [{ ...beat("x1", text), updatedAt: 9 }, x2 as Json]);
    const { world, conflicts } = combine(write("A"), write("B"));
    expect(beatsIn(world)[0]).toBe("x1 B");
    expect(conflicts.map(({ unit }) => unit)).toEqual(["beat:x1"]);
  });
  test("deleted by one, edited by the other: it stays and is listed", () => {
    const { world, conflicts } = combine(
      beats(([, x2]) => [x2 as Json]),
      beats(([, x2]) => [beat("x1", "B"), x2 as Json]),
    );
    expect(beatsIn(world)).toEqual(["x1 B", "x2 ‹x2›"]);
    expect(listed(conflicts)).toEqual([[key, "beat:x1", [GONE]]]);
  });
  test("two paragraphs assigned apart", () => {
    const assign = (block: string) =>
      inData(key, (data) => ({
        ...data,
        anchors: { ...(data.anchors as Json), [block]: "x2" },
      }));
    const { world } = combine(assign("b1"), assign("b2"));
    expect(dataIn(world, "annotations", key).anchors).toEqual({
      b1: "x2",
      b2: "x2",
    });
  });
});

describe("alternatives", () => {
  const key = "passage-branches:d1";
  const branch = (change: (branch: Json, versions: Json[]) => Json): Edit =>
    inData(key, (data) => ({
      ...data,
      branches: (data.branches as Json[]).map((branch) =>
        change(branch, branch.versions as Json[]),
      ),
    }));
  const inBranch = (world: World) =>
    (dataIn(world, "annotations", key).branches as Json[])[0];
  const versionsIn = (world: World) =>
    (inBranch(world)?.versions as Json[]).map(({ id }) => id);
  const add = (id: string) =>
    branch((branch, versions) => ({
      ...branch,
      versions: [...versions, reading(id, id)],
    }));
  const write = (text: string) =>
    branch((branch, [v1]) => ({
      ...branch,
      versions: [v1 as Json, reading("v2", text)],
    }));
  const drop = branch((branch, [v1]) => ({
    ...branch,
    versions: [v1 as Json],
  }));

  test("both added one: both stay", () => {
    const { world, conflicts } = combine(add("a"), add("b"));
    expect(versionsIn(world)).toEqual(["v1", "v2", "a", "b"]);
    expect(conflicts).toEqual([]);
  });
  test("one changed by both: this device's stays and the other is listed", () => {
    const { conflicts } = combine(write("A"), write("B"));
    expect(listed(conflicts)).toEqual([
      [key, "version:r1/v2", [value(reading("v2", "A"))]],
    ]);
  });
  test("deleted by one, edited by the other: it stays and is listed", () => {
    const { world, conflicts } = combine(drop, write("B"));
    expect(versionsIn(world)).toEqual(["v1", "v2"]);
    expect(listed(conflicts)).toEqual([[key, "version:r1/v2", [GONE]]]);
  });
  test("deleted by one, chosen by the other: it stays and is listed", () => {
    const choose = branch((branch) => ({ ...branch, activeVersionId: "v2" }));
    for (const { world, conflicts } of [
      combine(drop, choose),
      combine(choose, drop),
    ]) {
      expect(versionsIn(world)).toEqual(["v1", "v2"]);
      expect(inBranch(world)?.activeVersionId).toBe("v2");
      expect(listed(conflicts)).toEqual([[key, "version:r1/v2", [GONE]]]);
    }
  });
  test("each chose another: this device's choice stays and the other is listed", () => {
    const three = add("v3")(base);
    const choose = (id: string) =>
      branch((branch) => ({ ...branch, activeVersionId: id }))(three);
    const { world, conflicts } = merge(three, choose("v2"), choose("v3"));
    expect(inBranch(world)?.activeVersionId).toBe("v3");
    expect(conflicts.map(({ unit }) => unit)).toEqual(["branch:r1"]);
    expect(conflicts[0]?.texts).toMatchObject([
      { value: { activeVersionId: "v2" } },
    ]);
  });
  test("the passage deleted by one, an alternative edited by the other", () => {
    const none = inData(key, (data) => ({ ...data, branches: [] }));
    const { world, conflicts } = combine(none, write("B"));
    expect(versionsIn(world)).toEqual(["v1", "v2"]);
    expect(listed(conflicts)).toEqual([[key, "branch:r1", [GONE]]]);
  });
});

describe("story trees", () => {
  test("both added a node: both stay", () => {
    const add = (id: string): Edit =>
      on("treeRecords", `tree1/node/${id}`, () => ({
        ...nodeRecord(id, "n1", id),
      }));
    const { world, conflicts } = combine(add("a"), add("b"));
    expect(recordIn(world, "treeRecords", "tree1/node/a")).toBeDefined();
    expect(recordIn(world, "treeRecords", "tree1/node/b")).toBeDefined();
    expect(conflicts).toEqual([]);
  });
  test("both pruned a node: what either hid is hidden, unlisted", () => {
    const prune = (...nodes: string[]): Edit =>
      on("treeRecords", "tree1/pruned/n1", () => ({
        id: "tree1/pruned/n1",
        treeId: "tree1",
        kind: "pruned",
        data: { version: 1, nodes },
      }));
    const { world, conflicts } = combine(prune("n1", "a"), prune("n1", "b"));
    expect(dataIn(world, "treeRecords", "tree1/pruned/n1").nodes).toEqual([
      "n1",
      "a",
      "b",
    ]);
    expect(conflicts).toEqual([]);
  });
});

describe("a discussion", () => {
  const topic = (change: Json): Edit =>
    on("talkRecords", "talk1/topic", (record) => {
      const data = { ...(record.data as Json), ...change };
      for (const [field, value] of Object.entries(change))
        if (value === null && field === "pending") delete data[field];
      return { ...record, data };
    });
  const say = (index: number, body: string, change: Json = {}): Edit =>
    both(
      on("talkRecords", messageAt(index, body).id, () => ({
        ...messageAt(index, body),
      })),
      topic({ messages: index, ...change }),
    );
  const bodies = (world: World) =>
    [...world.values()]
      .filter(({ key }) => key.startsWith("talk1/message/"))
      .map((held) => recordOf(held).data as Json)
      .sort((a, b) => Number(a.index) - Number(b.index))
      .map(({ index, body }) => `${index} ${body}`);

  test("both replied: this device's messages follow the server's", () => {
    const { world, conflicts } = combine(
      say(3, "A"),
      both(say(3, "B"), say(4, "B2")),
    );
    expect(bodies(world)).toEqual(["1 ‹m1›", "2 ‹m2›", "3 A", "4 B", "5 B2"]);
    // No session has seen all of it, so the next reply starts one.
    expect(dataIn(world, "talkRecords", "talk1/topic")).toMatchObject({
      messages: 5,
      session: null,
      answered: 0,
    });
    expect(conflicts).toEqual([]);
  });
  test("this device still waits for an answer: it goes on waiting", () => {
    const { world } = combine(
      say(3, "A"),
      say(3, "B", { pending: pendingAt(3, 2) }),
    );
    expect(dataIn(world, "talkRecords", "talk1/topic").pending).toEqual(
      pendingAt(4, 1),
    );
  });
  test("this device's turn has a message added to it: both wait, under their new numbers", () => {
    const waits = pendingAt(4, 2);
    const { world } = combine(
      both(say(3, "A"), say(4, "A2")),
      both(
        say(3, "B"),
        say(4, "B2", { pending: { ...waits, first: messageAt(3, "").id } }),
      ),
    );
    expect(bodies(world).slice(2)).toEqual(["3 A", "4 A2", "5 B", "6 B2"]);
    expect(dataIn(world, "talkRecords", "talk1/topic").pending).toEqual({
      ...pendingAt(6, 1),
      first: messageAt(5, "").id,
    });
  });
  test("the other device still waits: its question is kept and passed over", () => {
    const { world } = combine(
      say(3, "A", { pending: pendingAt(3, 2) }),
      say(3, "B"),
    );
    expect(bodies(world).slice(2)).toEqual(["3 A", "4 B"]);
    expect(dataIn(world, "talkRecords", "talk1/topic").pending).toBeUndefined();
  });
  test("one replied while the other renamed it: both stay", () => {
    const { world, conflicts } = combine(
      say(3, "A", { answered: 2 }),
      topic({ title: "B" }),
    );
    expect(dataIn(world, "talkRecords", "talk1/topic")).toMatchObject({
      title: "B",
      messages: 3,
      answered: 2,
      session: "session1",
    });
    expect(conflicts).toEqual([]);
  });
  test("both renamed it: this device's title stays and the other is listed", () => {
    const { conflicts } = combine(topic({ title: "A" }), topic({ title: "B" }));
    expect(listed(conflicts)).toEqual([
      ["talk1/topic", "data:title", [value("A")]],
    ]);
  });
  test("an earlier state restored here, and replied to, while the other replied", () => {
    const { world } = combine(
      say(3, "A"),
      both(
        gone("talkRecords", messageAt(2, "").id),
        topic({ messages: 1 }),
        say(2, "B"),
      ),
    );
    expect(bodies(world)).toEqual(["1 ‹m1›", "3 A", "4 B"]);
  });
});

describe("kept whole", () => {
  test("an outline: one stays and the other is listed", () => {
    const write = (title: string): Edit =>
      on("outlines", "o1", (record) => ({
        ...record,
        books: [{ id: "k", title, chapters: [] }],
      }));
    const { world, conflicts } = combine(write("A"), write("B"));
    expect(JSON.stringify(recordIn(world, "outlines", "o1"))).toContain("B");
    expect(listed(conflicts)).toEqual([
      ["o1", "field:books", [value([{ id: "k", title: "A", chapters: [] }])]],
    ]);
  });
});

describe("fields that only make sense together", () => {
  const count = (change: Json): Edit =>
    on("storyRecords", "count/n1", (record) => ({
      ...record,
      data: { ...(record.data as Json), ...change },
    }));
  test("a count given a total on one device and an `of` on the other", () => {
    const { world, conflicts } = combine(
      count({ total: 5 }),
      count({ of: "voters" }),
    );
    expect(dataIn(world, "storyRecords", "count/n1")).toMatchObject({
      of: "voters",
    });
    expect(listed(conflicts)).toEqual([
      ["count/n1", "data:total+data:of", [value({ "data:total": 5 })]],
    ]);
  });
  const others: [string, LoggedCollectionName, string, Json, Json, string][] = [
    [
      "a position's start moved on one device and its end on the other",
      "storyRecords",
      "position/e1/world",
      { start: 2 },
      { end: 30 },
      "data:start+data:end+data:precision",
    ],
    [
      "a topic resolved on one device and archived on the other",
      "talkRecords",
      "talk1/topic",
      { status: "resolved", closedAt: 5 },
      { status: "archived", closedAt: 6 },
      "data:status+data:closedAt",
    ],
  ];
  for (const [what, collection, key, theirs, ours, unit] of others)
    test(`${what}: this device's stays and the other is listed`, () => {
      const set = (change: Json) =>
        on(collection, key, (record) => ({
          ...record,
          data: { ...(record.data as Json), ...change },
        }));
      const { world, conflicts } = combine(set(theirs), set(ours));
      const { start } = dataIn(world, collection, key);
      expect(dataIn(world, collection, key)).toMatchObject(ours);
      if (start !== undefined) expect(start).not.toBe(theirs.start);
      expect(conflicts.map((conflict) => conflict.unit)).toEqual([unit]);
      const fields = Object.entries(theirs).map(([k, v]) => [`data:${k}`, v]);
      expect(conflicts[0]?.texts).toMatchObject([
        { value: Object.fromEntries(fields) },
      ]);
    });
  test("a scene put in another book on one device and chapter on the other", () => {
    const place = (change: Json): Edit =>
      on("storyRecords", "scene/s1", (record) => ({
        ...record,
        data: { ...(record.data as Json), ...change },
      }));
    const { world, conflicts } = combine(
      place({ bookId: "k2", chapterId: "h9" }),
      place({ chapterId: "h2" }),
    );
    expect(listed(conflicts)).toEqual([
      [
        "scene/s1",
        "data:bookId+data:chapterId",
        [value({ "data:bookId": "k2", "data:chapterId": "h9" })],
      ],
    ]);
    expect(dataIn(world, "storyRecords", "scene/s1")).toMatchObject({
      bookId: "k1",
      chapterId: "h2",
    });
  });
});

test("which copy of a record a mark names is not writing, so it isn't listed", () => {
  const mark = (token: string): Edit =>
    on("agentRecords", "story-identities/scene%2Fs9", () => ({
      id: "story-identities/scene%2Fs9",
      sessionId: "story-identities",
      kind: "story-identity",
      data: { recordId: "scene/s9", token },
    }));
  const { world, conflicts } = combine(mark("A"), mark("B"));
  expect(
    dataIn(world, "agentRecords", "story-identities/scene%2Fs9").token,
  ).toBe("B");
  expect(conflicts).toEqual([]);
});

test("the worlds given are left as they were", () => {
  const server = rewrite("b1", "A")(base);
  const local = rewrite("b1", "B")(base);
  const before = JSON.stringify([[...server], [...local]]);
  merge(base, server, local);
  expect(JSON.stringify([[...server], [...local]])).toBe(before);
});
