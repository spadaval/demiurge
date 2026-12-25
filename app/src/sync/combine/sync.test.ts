/** Named sequences of devices that sync, on the model server. */
import { describe, expect, test } from "bun:test";
import { diffStates } from "../../storage/change-log";
import { GONE, type Text } from "./conflicts";
import { openConflict } from "./merge";
import { ModelDevice, ModelServer } from "./model";
import { rebase } from "./rebase";
import { settle as settleIn } from "./settle";
import { undoEntry, undoOf } from "./trial-steps";
import {
  baseWorld,
  edited,
  type Json,
  loadProblem,
  messageAt,
  paragraph,
  topicRecord,
} from "./trial-world";
import {
  changesBetween,
  recordOf,
  remember,
  replay,
  stateOfWorld,
  type World,
  worldOf,
} from "./world";

let clock = 100;
const tick = () => ++clock;

function setUp() {
  const start = baseWorld();
  const server = new ModelServer(start);
  const [a, b, c] = ["A", "B", "C"].map((id) => new ModelDevice(id, start)) as [
    ModelDevice,
    ModelDevice,
    ModelDevice,
  ];
  return { start, server, a, b, c };
}
const pull = (device: ModelDevice, server: ModelServer) =>
  device.take(server.pull(device.agreed.rev), tick());
function push(device: ModelDevice, server: ModelServer) {
  const built = device.build();
  if (built === null) return null;
  const answer = server.push(built);
  device.hear(built, answer);
  return answer.kind;
}
function sync(device: ModelDevice, server: ModelServer) {
  pull(device, server);
  expect(push(device, server) ?? "taken").toBe("taken");
}

const write = (device: ModelDevice, block: string, text: string) =>
  device.save(
    edited(device.world, "documents", "d1", tick(), (record) => ({
      ...record,
      content: (record.content as Json[]).map((other) =>
        other.id === block ? paragraph(block, text) : other,
      ),
    })),
    clock,
  );
const remove = (device: ModelDevice, document = "d1") =>
  device.save(
    edited(device.world, "documents", document, tick(), () => undefined),
    clock,
  );
const undo = (
  device: ModelDevice,
  entry = device.unsent.at(-1) ?? device.landed.at(-1),
) => {
  if (entry)
    device.save(
      undoEntry(device.world, entry, tick()),
      clock,
      undoOf(entry.change, device),
    );
};
const read = (world: World, block: string) => {
  const held = world.get("documents/d1");
  const content = held ? (recordOf(held).content as Json[]) : [];
  const found = content.find(({ id }) => id === block);
  return (found?.children as Json[] | undefined)?.[0]?.text;
};
const open = (world: World) =>
  [...world.values()].flatMap((held) => {
    const conflict = openConflict(held, world);
    if (conflict === null) return [];
    const texts = conflict.texts.map(({ from: _, ...text }): Text => text);
    return [{ ...conflict, texts }];
  });
const p = (id: string, text: string): Text => ({ value: paragraph(id, text) });
const jsonOfPassages = () =>
  recordOf(
    baseWorld().get("annotations/passage-branches:d1") as Parameters<
      typeof recordOf
    >[0],
  ).data as Json;
const settle = (device: ModelDevice, text?: Text) => {
  const [conflict] = open(device.world);
  if (!conflict) throw new Error("no conflict");
  const next = settleIn(device.world, conflict, text ?? null, tick());
  if (!next) throw new Error("it can't be taken");
  device.save(next, tick());
};
function agree(server: ModelServer, ...devices: ModelDevice[]) {
  for (let round = 0; round < 2; round++)
    for (const device of devices) sync(device, server);
  for (const device of devices)
    expect(changesBetween(server.records, device.world)).toEqual([]);
}
/** A lands "A" in b1, and B, which wrote "B" there, has combined them. */
function clash() {
  const all = setUp();
  write(all.a, "b1", "A");
  sync(all.a, all.server);
  write(all.b, "b1", "B");
  pull(all.b, all.server);
  return all;
}

describe("a push that is refused", () => {
  test("the same paragraph edited before each try: only the newest is offered", () => {
    const { server, a, b } = clash();
    expect(open(b.world)[0]?.texts).toEqual([p("b1", "A")]);
    write(b, "b1", "B, typing on");
    write(a, "b1", "A again");
    sync(a, server);
    expect(push(b, server)).toBe("moved");
    sync(b, server);
    expect(read(b.world, "b1")).toBe("B, typing on");
    expect(open(b.world).map(({ texts }) => texts)).toEqual([
      [p("b1", "A again")],
    ]);
    agree(server, a, b);
  });

  test("what arrives next is about something else: the first conflict stays", () => {
    const { server, a, b } = clash();
    const before = open(b.world);
    write(a, "b3", "elsewhere");
    sync(a, server);
    expect(push(b, server)).toBe("moved");
    sync(b, server);
    expect(open(b.world)).toEqual(before);
    expect(read(b.world, "b3")).toBe("elsewhere");
    agree(server, a, b);
  });

  test("a third device wrote over a text it never saw: that text stays listed", () => {
    const { server, a, b, c } = clash();
    write(c, "b1", "C");
    sync(c, server);
    // B and C both listed "A", which neither had in view.
    expect(push(b, server)).toBe("moved");
    sync(b, server);
    expect(read(b.world, "b1")).toBe("B");
    expect(open(b.world)[0]?.texts).toEqual([p("b1", "A"), p("b1", "C")]);
    agree(server, a, b, c);
  });

  test("the writer went back to the text that arrived: nothing older is offered", () => {
    const { server, a, b } = clash();
    undo(b, b.unsent[0]);
    expect(read(b.world, "b1")).toBe("A");
    write(a, "b1", "A again");
    sync(a, server);
    sync(b, server);
    expect(read(b.world, "b1")).toBe("A again");
    expect(open(b.world)).toEqual([]);
  });
});

test("an answer lost before another device pushes: nothing is applied twice", () => {
  const { server, a, b } = setUp();
  write(b, "b1", "B");
  const built = b.build();
  if (!built) throw new Error("nothing to send");
  expect(server.push(built).kind).toBe("taken");
  expect(b.sentUpTo).toBe(0);
  write(a, "b1", "A");
  sync(a, server);
  write(b, "b1", "B, later");
  pull(b, server);
  expect(b.sentUpTo).toBe(1);
  expect(push(b, server)).toBe("taken");
  expect(read(b.world, "b1")).toBe("B, later");
  // A had B's first text listed, and wrote before its second.
  expect(open(b.world)[0]?.texts).toEqual([p("b1", "A")]);
  agree(server, a, b);
  expect(server.log.filter(({ entry }) => entry.device === "B")).toHaveLength(
    3,
  );
});

test("a text listed in one document stays listed when that document is deleted", () => {
  const { server, a, b } = clash();
  sync(b, server);
  remove(b);
  sync(b, server);
  // For A its own text is still in place, in the document that goes.
  write(a, "b2", "A");
  undo(a);
  sync(a, server);
  expect(a.world.has("documents/d1")).toBe(false);
  expect(open(a.world)[0]?.texts).toEqual([p("b1", "A")]);
  agree(server, a, b);
});

test("two devices each keep a deleted document for an edit of their own", () => {
  const { server, a, b, c } = setUp();
  remove(c);
  sync(c, server);
  write(a, "b2", "A");
  pull(a, server);
  write(b, "b1", "B");
  sync(b, server);
  expect(push(a, server)).toBe("moved");
  sync(a, server);
  // A never touched b1, so its old text there is no writing of A's.
  expect(read(a.world, "b1")).toBe("B");
  expect(read(a.world, "b2")).toBe("A");
  expect(open(a.world).map(({ unit, texts }) => [unit, texts])).toEqual([
    [null, [GONE]],
  ]);
  agree(server, a, b, c);
});

test("an alternative kept for being in use gives way to an edit of it", () => {
  const { server, a, b, c } = setUp();
  const alternatives = (
    device: ModelDevice,
    change: (branch: Json, versions: Json[]) => void,
  ) =>
    device.save(
      edited(
        device.world,
        "annotations",
        "passage-branches:d1",
        tick(),
        (record) => {
          const [branch] = (record.data as Json).branches as Json[];
          if (branch) change(branch, branch.versions as Json[]);
          return record;
        },
      ),
      clock,
    );
  const inPlace = (world: World) =>
    JSON.stringify(
      world.get("annotations/passage-branches:d1")?.parts.get("version:r1/v2"),
    );
  alternatives(c, (_, versions) => versions.splice(1, 1));
  alternatives(b, (branch) => {
    branch.activeVersionId = "v2";
  });
  alternatives(a, (_, versions) => {
    (versions[1] as Json).blocks = [paragraph("v2-text", "A")];
  });
  sync(c, server);
  pull(b, server);
  sync(a, server);
  // B chose the alternative and never wrote in it.
  sync(b, server);
  expect(inPlace(b.world)).toContain('"A"');
  expect(open(b.world).map(({ texts }) => texts)).toEqual([[GONE]]);
  agree(server, a, b, c);
});

test("a document kept for an edit comes back as it stood when it was deleted", () => {
  const { server, a, b, c } = setUp();
  write(a, "b1", "A");
  sync(a, server);
  remove(a);
  write(c, "b2", "C");
  sync(a, server);
  // C has not seen "A", which was there until the document went.
  sync(c, server);
  expect(read(c.world, "b1")).toBe("A");
  expect(read(c.world, "b2")).toBe("C");
  expect(open(c.world).map(({ texts }) => texts)).toEqual([[GONE]]);
  // The same when the device that deleted it syncs second.
  write(b, "b1", "B");
  remove(b);
  sync(b, server);
  expect(read(b.world, "b2")).toBe("C");
  agree(server, a, b, c);
});

test("a deletion is undone after another device kept the document: both texts are there", () => {
  const { server, a, b, c } = setUp();
  write(a, "b1", "A");
  sync(a, server);
  const before = a.world;
  remove(a);
  sync(a, server);
  write(c, "b1", "C");
  c.take(server.pull(c.agreed.rev), 900);
  expect(read(c.world, "b1")).toBe("C");
  // A puts the document back before C has sent its own.
  a.save(before, 901);
  sync(a, server);
  sync(c, server);
  expect(read(c.world, "b1")).toBe("C");
  expect(open(c.world).flatMap(({ texts }) => texts)).toContainEqual(
    p("b1", "A"),
  );
  agree(server, a, b, c);
});

test("a document put back here and kept elsewhere is still combined by paragraph", () => {
  const { server, a, b, c } = setUp();
  const start = c.world;
  remove(c);
  sync(c, server);
  // B keeps the document for an edit, and then takes the edit back.
  const { content } = recordOf(
    b.world.get("documents/d1") as Parameters<typeof recordOf>[0],
  ) as { content: Json[] };
  b.save(
    edited(b.world, "documents", "d1", tick(), (record) => ({
      ...record,
      content: [...content, paragraph("new", "B")],
    })),
    clock,
  );
  undo(b);
  sync(b, server);
  write(a, "b3", "A");
  c.save(start, tick());
  pull(c, server);
  sync(a, server);
  sync(c, server);
  expect(open(c.world).map(({ unit }) => unit)).not.toContain("content");
  expect(c.world.get("documents/d1")?.parts.has("order")).toBe(true);
  agree(server, a, b, c);
  expect(read(c.world, "b3")).toBe("A");
});

test("a listed text is listed again when the deletion that took it away is undone", () => {
  const { server, a, b } = clash();
  // B lists "A" and has not sent its own; A deletes the document and undoes it.
  expect(open(b.world).map(({ texts }) => texts)).toEqual([[p("b1", "A")]]);
  const before = a.world;
  remove(a);
  sync(a, server);
  pull(b, server);
  expect(read(b.world, "b1")).toBe("B");
  a.save(before, tick());
  sync(a, server);
  sync(b, server);
  expect(read(b.world, "b1")).toBe("B");
  expect(open(b.world).flatMap(({ texts }) => texts)).toContainEqual(
    p("b1", "A"),
  );
  agree(server, a, b);
});

test("a message put back under a number that was used again is not lost", () => {
  const { server, a, b } = setUp();
  const start = b.world;
  const say = (device: ModelDevice, index: number, body: string) =>
    device.save(
      edited(
        edited(
          device.world,
          "talkRecords",
          messageAt(index, body).id,
          tick(),
          () => messageAt(index, body),
        ),
        "talkRecords",
        "talk1/topic",
        clock,
        () => topicRecord(index),
      ),
      clock,
    );
  say(b, 3, "B one");
  say(b, 4, "B two");
  const full = b.world;
  sync(b, server);
  // A takes both messages away and says something else.
  pull(a, server);
  a.save(start, tick());
  say(a, 3, "A one");
  sync(a, server);
  // B's next message, its fifth, becomes the fourth.
  say(b, 5, "B three");
  pull(b, server);
  b.save(full, tick());
  say(a, 4, "A two");
  sync(a, server);
  sync(b, server);
  const said = JSON.stringify([...b.world.values()].map(recordOf));
  for (const body of ["A two", "B one", "B two"]) expect(said).toContain(body);
  agree(server, a, b);
});

describe("undo", () => {
  test("an edit made and undone while apart leaves the other's change alone", () => {
    const { server, a, b } = setUp();
    write(b, "b1", "B");
    undo(b);
    write(a, "b1", "A");
    sync(a, server);
    sync(b, server);
    expect(read(b.world, "b1")).toBe("A");
    expect(open(b.world)).toEqual([]);
    agree(server, a, b);
  });

  test("undoing the later of two clashing edits brings back the other's text", () => {
    const { server, a, b } = clash();
    const edit = b.unsent[0];
    sync(b, server);
    undo(b, edit);
    expect(read(b.world, "b1")).toBe("A");
    agree(server, a, b);
    expect(read(a.world, "b1")).toBe("A");
  });

  test("undoing an edit to a document deleted elsewhere removes it again", () => {
    const { server, a, b } = setUp();
    remove(a);
    sync(a, server);
    write(b, "b1", "B");
    sync(b, server);
    expect(open(b.world)[0]).toMatchObject({ key: "d1", unit: null });
    expect(open(b.world)[0]?.texts).toEqual([GONE]);
    expect(read(b.world, "b2")).toBe("‹b2›");
    undo(
      b,
      b.landed.find(({ device }) => device === "B"),
    );
    expect(b.world.has("documents/d1")).toBe(false);
    agree(server, a, b);
  });
});

describe("a conflict", () => {
  test("typing in the paragraph again doesn't end it", () => {
    const { server, a, b } = clash();
    write(b, "b1", "B, typing on");
    expect(open(b.world)[0]?.texts).toEqual([p("b1", "A")]);
    agree(server, a, b);
    expect(open(a.world)[0]?.texts).toEqual([p("b1", "A")]);
  });

  test("dismissed on one device, it ends on every one", () => {
    const { server, a, b } = clash();
    agree(server, a, b);
    settle(a);
    agree(server, a, b);
    expect(read(b.world, "b1")).toBe("B");
    expect(open(b.world)).toEqual([]);
  });

  test("dismissed when the listed text had been typed in place, it ends everywhere", () => {
    const { server, a, b } = clash();
    write(b, "b1", "A");
    agree(server, b, a);
    expect(open(a.world).map(({ texts }) => texts)).toEqual([[p("b1", "A")]]);
    settle(a);
    sync(a, server);
    write(b, "b2", "elsewhere");
    agree(server, b, a);
    expect(open(server.records)).toEqual([]);
  });

  test("dismissed after its passage was deleted, it doesn't come back", () => {
    const { server, a, b } = setUp();
    const passages = (device: ModelDevice, change: (data: Json) => void) =>
      device.save(
        edited(
          device.world,
          "annotations",
          "passage-branches:d1",
          tick(),
          (record) => {
            change(record.data as Json);
            return record;
          },
        ),
        clock,
      );
    const first = (data: Json) => (data.branches as Json[])[0] as Json;
    // A deletes the alternative that B edits: it stays, and is listed.
    passages(a, (data) => {
      first(data).versions = (first(data).versions as Json[]).slice(0, 1);
    });
    sync(a, server);
    passages(b, (data) => {
      const version = (first(data).versions as Json[])[1] as Json;
      version.blocks = [paragraph("v2-text", "B")];
    });
    agree(server, b, a);
    expect(open(a.world).map(({ texts }) => texts)).toEqual([[GONE]]);
    passages(a, (data) => {
      data.branches = [];
    });
    agree(server, a, b);
    settle(a);
    sync(a, server);
    // B is in the same record, unsent, when it hears of it.
    passages(b, (data) => {
      const added = structuredClone(first(jsonOfPassages())) as Json;
      data.branches = [{ ...added, id: "r2" }];
    });
    agree(server, b, a);
    expect(open(server.records)).toEqual([]);
  });

  test("putting a deleted passage back settles nothing another device deleted in it", () => {
    const { server, a, c } = setUp();
    const passages = (device: ModelDevice, change: (data: Json) => void) =>
      device.save(
        edited(
          device.world,
          "annotations",
          "passage-branches:d1",
          tick(),
          (record) => {
            change(record.data as Json);
            return record;
          },
        ),
        clock,
      );
    const first = (data: Json) => (data.branches as Json[])[0] as Json;
    // C chooses an alternative, deletes the passage, and puts it back.
    passages(c, (data) => {
      first(data).activeVersionId = "v2";
    });
    passages(c, (data) => {
      data.branches = [];
    });
    sync(c, server);
    undo(c);
    // A, who has heard of none of it, deletes that alternative.
    passages(a, (data) => {
      first(data).versions = (first(data).versions as Json[]).slice(0, 1);
    });
    agree(server, a, c);
    // It is in use, so it stays, and A's deletion of it is still to settle.
    expect(open(c.world).map(({ unit, texts }) => [unit, texts])).toEqual([
      ["version:r1/v2", [GONE]],
    ]);
    expect(open(a.world)).toEqual(open(c.world));
  });

  test("taking the other text beats a dismissal made apart, whoever syncs first", () => {
    for (const first of [0, 1]) {
      const { server, a, b } = clash();
      agree(server, a, b);
      settle(a, p("b1", "A"));
      settle(b);
      const order = first === 0 ? [a, b] : [b, a];
      agree(server, ...order);
      expect(read(server.records, "b1")).toBe("A");
      expect(open(server.records)).toEqual([]);
    }
  });

  test("two devices that take different texts make a new clash", () => {
    const { server, a, b, c } = clash();
    write(c, "b1", "C");
    sync(c, server);
    sync(b, server);
    agree(server, a, b, c);
    expect(open(a.world)[0]?.texts).toEqual([p("b1", "A"), p("b1", "C")]);
    settle(a, p("b1", "A"));
    settle(c, p("b1", "C"));
    sync(a, server);
    sync(c, server);
    expect(read(c.world, "b1")).toBe("C");
    expect(open(c.world)[0]?.texts).toEqual([p("b1", "A")]);
    agree(server, a, b, c);
  });

  test("dismissed there while this device listed a newer text: only that is left", () => {
    const { server, a, b, c } = clash();
    agree(server, a, b, c);
    write(c, "b1", "C");
    settle(a);
    write(a, "b1", "A again");
    sync(a, server);
    sync(c, server);
    expect(read(c.world, "b1")).toBe("C");
    expect(open(c.world)[0]?.texts).toEqual([p("b1", "A again")]);
  });
});

test("an earlier state restored here keeps what another device wrote since", () => {
  const { start, server, a, b } = setUp();
  write(b, "b1", "B");
  sync(b, server);
  sync(a, server);
  write(a, "b1", "A");
  write(a, "b3", "A elsewhere");
  sync(a, server);
  b.save(start, tick());
  sync(b, server);
  expect(read(b.world, "b1")).toBe("‹b1›");
  expect(read(b.world, "b3")).toBe("A elsewhere");
  expect(open(b.world)[0]?.texts).toEqual([p("b1", "A")]);
  agree(server, a, b);
});

describe("rebasing", () => {
  test("keeps each entry's name, and the ones nobody else touched as they were", () => {
    const { server, a, b } = setUp();
    write(a, "b1", "A");
    sync(a, server);
    write(b, "b1", "B");
    b.save(
      edited(b.world, "outlines", "o1", tick(), (record) => ({
        ...record,
        books: [],
      })),
      clock,
    );
    write(b, "b1", "‹b1›");
    const before = [...b.unsent];
    const { entries, world } = rebase(
      b.agreed.kept,
      remember(
        b.agreed.kept,
        server.log.map(({ entry }) => entry),
      ),
      before,
    );
    expect(entries.map(({ records: _, ...name }) => name)).toEqual(
      before.map(({ records: _, ...name }) => name),
    );
    expect(entries[1]).toBe(before[1] as (typeof before)[number]);
    // The writer went back, so all along the other's text is the one there.
    expect(entries[0]?.records[0]?.parts ?? []).toEqual([]);
    expect(entries[2]?.records[0]?.parts ?? []).toEqual([]);
    expect(read(world, "b1")).toBe("A");
    expect(loadProblem(world)).toBeNull();
  });

  test("an entry from before this device wrote a paragraph has the other's text there", () => {
    const { server, a, b } = setUp();
    write(a, "b1", "A");
    sync(a, server);
    write(b, "b3", "elsewhere");
    write(b, "b1", "B");
    pull(b, server);
    const changed = b.unsent.map(({ records }) =>
      records.flatMap(({ key, parts }) =>
        key === "d1" ? parts.map(({ part }) => part) : [],
      ),
    );
    expect(changed[0]).not.toContain("block:b1");
    expect(changed[1]).toContain("block:b1");
  });

  test("an entry left with no difference stays, empty", () => {
    const { server, a, b } = setUp();
    write(a, "b1", "same");
    sync(a, server);
    write(b, "b1", "same");
    pull(b, server);
    expect(b.unsent).toHaveLength(1);
    expect(b.unsent[0]).toMatchObject({ device: "B", seq: 1, records: [] });
    expect(push(b, server)).toBe("taken");
  });
});

describe("the server", () => {
  test("takes a push only on the newest revision and in step", () => {
    const { server, a } = setUp();
    write(a, "b1", "A");
    const built = a.build();
    if (!built) throw new Error("nothing to send");
    expect(server.push({ ...built, base: 1 }).kind).toBe("moved");
    const [entry] = built.entries;
    if (!entry) throw new Error("no entry");
    expect(
      server.push({ ...built, entries: [{ ...entry, seq: 2 }] }).kind,
    ).toBe("out_of_step");
    expect(server.push(built)).toEqual({ kind: "taken", rev: 1 });
    // The same push again, late.
    expect(server.push(built).kind).toBe("moved");
    expect(server.log).toHaveLength(1);
  });
});

test("a world taken apart is the world storage holds", () => {
  const start = baseWorld();
  const state = stateOfWorld(start);
  expect(worldOf(state)).toEqual(new Map(start));
  const next = edited(start, "documents", "d1", 9, (record) => ({
    ...record,
    title: "x",
    content: [],
  }));
  const changes = changesBetween(start, next);
  expect(changes).toEqual(diffStates(state, stateOfWorld(next)));
  expect(replay(start, [{ records: changes }])).toEqual(new Map(next));
});
