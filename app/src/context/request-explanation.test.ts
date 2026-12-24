import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { IDBFactory } from "fake-indexeddb";
import { p } from "~/content/test-trees";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { JsonValue } from "~/storage/types";
import { exportWorld, importWorld } from "~/storage/world-file";
import { fromBackup, versionsOf } from "~/test/versions";
import { buildContext } from "./builder";
import captures from "./request-explanation-captures.json";
import { explanationInputs } from "./request-explanation-fixture";
import { createRequestStore, REQUEST_RECORD_VERSION } from "./requests";

// Captured with master at 42d59df15d10. Strip only optional display evidence:
// every original request byte and every original budget decision is pinned.
for (const { name, input } of explanationInputs()) {
  test(`${name}: preserves the pre-explanation payload and budget decisions`, () => {
    const actual = buildContext(input).map((v) => ({
      ...v,
      breakdown: {
        ...v.breakdown,
        cards: v.breakdown.cards.map(
          ({ selection: _selection, ...card }) => card,
        ),
      },
    }));
    expect(
      createHash("sha256").update(JSON.stringify(actual)).digest("hex"),
    ).toBe(captures[name as keyof typeof captures]);
  });
}
const assembled = () => {
  const capture = explanationInputs().find((c) => c.name === "chat/5000/mixed");
  if (!capture) throw Error("Missing capture");
  return buildContext(capture.input)._unsafeUnwrap();
};

test("keeps manual pin, scene link and matched alias together", () => {
  const cards = assembled().breakdown.cards;
  expect(cards.find((c) => c.entry === "a")).toMatchObject({
    reasons: ["pinned", "mentioned"],
    selection: { manualPin: true, sceneLink: true },
    mention: { name: "the Red Queen" },
  });
  expect(cards.find((c) => c.entry === "b")).toMatchObject({
    reasons: ["pinned"],
    selection: { manualPin: false, sceneLink: true },
  });
  expect(cards.find((c) => c.entry === "z")).toMatchObject({
    reasons: ["mentioned"],
    selection: { manualPin: false, sceneLink: false },
    mention: { name: "Old Salt" },
  });
});

test("JSON round trip keeps evidence and original versus edited requests without current world data", async () => {
  const storage = createMemoryStorage();
  const restored = createMemoryStorage();
  try {
    const requests = createRequestStore(storage);
    const saved = (await requests.save(assembled(), null))._unsafeUnwrap();
    const revised = (
      await requests.revise(saved.id, {
        ...saved.request,
        body: { prompt: "Edited completely." },
      })
    )._unsafeUnwrap();
    (
      await importWorld(restored, (await exportWorld(storage))._unsafeUnwrap())
    )._unsafeUnwrap();
    expect(
      (await createRequestStore(restored).load(saved.id))._unsafeUnwrap(),
    ).toEqual(saved);
    expect(
      (await createRequestStore(restored).load(revised.id))._unsafeUnwrap(),
    ).toEqual(revised);
    expect(REQUEST_RECORD_VERSION).toBe(3);
  } finally {
    storage.close();
    restored.close();
  }
});

test("going back, switching versions and a backup keep exact evidence and original versus edited requests", async () => {
  const storage = (
    await openIndexedDbStorage({
      factory: new IDBFactory(),
      name: crypto.randomUUID(),
    })
  )._unsafeUnwrap();
  const versions = versionsOf(storage);
  const requests = createRequestStore(storage);
  const saved = (await requests.save(assembled(), null))._unsafeUnwrap();
  const edit = async (prompt: string) =>
    (
      await requests.revise(saved.id, {
        ...saved.request,
        body: { prompt },
      })
    )._unsafeUnwrap();
  const revised = await edit("Edited text.");
  const then = await versions.now();
  const later = await edit("Later text.");
  const id = await versions.start("Another", then);
  await versions.restore(then);
  await versions.open(id);
  for (const world of [storage, await fromBackup(storage)]) {
    const kept = createRequestStore(world);
    for (const request of [saved, revised, later])
      expect((await kept.load(request.id))._unsafeUnwrap()).toEqual(request);
    world.close();
  }
});

for (const selection of [
  null,
  {},
  { manualPin: "yes", sceneLink: false },
  { manualPin: true },
  { manualPin: false, sceneLink: false },
]) {
  test(`rejects malformed or contradictory selection ${JSON.stringify(selection)}`, async () => {
    const storage = createMemoryStorage();
    try {
      const requests = createRequestStore(storage);
      const saved = (await requests.save(assembled(), null))._unsafeUnwrap();
      const raw = (await storage.requests.load(saved.id))._unsafeUnwrap();
      const body = JSON.parse(JSON.stringify(raw.request));
      body.breakdown.cards[0].selection = selection;
      (
        await storage.requests.save({ ...raw, request: body as JsonValue })
      )._unsafeUnwrap();
      expect((await requests.load(saved.id))._unsafeUnwrapErr()).toMatchObject({
        kind: "invalid_request_record",
      });
      delete body.breakdown.cards[0].selection;
      (
        await storage.requests.save({ ...raw, request: body as JsonValue })
      )._unsafeUnwrap();
      const old = (await requests.load(saved.id))._unsafeUnwrap();
      expect(
        old.origin === "assembled" && old.breakdown.cards[0]?.selection,
      ).toBeUndefined();
      expect(
        (await storage.requests.load(saved.id))._unsafeUnwrap().request,
      ).toEqual(body);
    } finally {
      storage.close();
    }
  });
}

const windowInput = () => {
  const { input } = explanationInputs().find(
    (c) => c.name === "chat/5000/mixed",
  ) ?? { input: null };
  if (!input) throw Error("Missing capture");
  const { task: _task, ...rest } = input;
  return { ...rest, pins: [], budget: { limit: 20_000 } };
};
const sentText = (built: ReturnType<typeof assembled>) =>
  JSON.stringify(built.request.body);

test("a scene with no text yet follows on from the end of the ones before it", () => {
  const input = { ...windowInput(), content: [] };
  const built = buildContext({
    ...input,
    earlier: `${"Long ago. ".repeat(50)}Old Salt slept.`,
    window: { minimum: 10, preferred: 100 },
  })._unsafeUnwrap();
  const { earlier, text } = built.breakdown.window;
  expect(text).toBe("");
  expect(earlier).toEndWith("Old Salt slept.");
  expect(earlier?.length).toBeLessThanOrEqual(100);
  expect(sentText(built)).toContain("Old Salt slept.\\n\\n***\\n\\n");
  expect(
    built.breakdown.cards.find((c) => c.title === "Saltcombe")?.mention,
  ).toMatchObject({ name: "Old Salt", within: "earlier" });
});

test("the scenes before are left out once this one fills the window or the budget", () => {
  const input = { ...windowInput(), earlier: "Old Salt slept." };
  const filled = buildContext({
    ...input,
    window: { minimum: 10, preferred: 40 },
  })._unsafeUnwrap();
  expect(filled.breakdown.window.earlier).toBeUndefined();
  expect(sentText(filled)).not.toContain("Old Salt slept.");

  const blank = {
    ...input,
    content: [],
    earlier: "Rain. ".repeat(500),
    window: { minimum: 10, preferred: 6000 },
  };
  const roomy = buildContext(blank)._unsafeUnwrap();
  const tight = buildContext({
    ...blank,
    budget: { limit: 1500 },
  })._unsafeUnwrap();
  expect(roomy.breakdown.window.earlier).toHaveLength(3000);
  expect(tight.breakdown.window.earlier?.length).toBeLessThan(1500);
  expect(tight.breakdown.window.earlier).toEndWith("Rain. ");
});

test("who a scene's title names comes with it until it has text, and the evidence is kept", async () => {
  const input = {
    ...windowInput(),
    content: [],
    earlier: "The tide turned.",
    about: "Saltcombe burns\nThe warden runs.",
  };
  const built = buildContext(input)._unsafeUnwrap();
  expect(
    built.breakdown.cards.find((c) => c.title === "Saltcombe"),
  ).toMatchObject({
    included: true,
    mention: { name: "Saltcombe", within: "about" },
  });
  const storage = createMemoryStorage();
  try {
    const requests = createRequestStore(storage);
    const saved = (await requests.save(built, null))._unsafeUnwrap();
    const loaded = (await requests.load(saved.id))._unsafeUnwrap();
    expect(loaded.origin === "assembled" && loaded.breakdown).toEqual(
      built.breakdown,
    );
  } finally {
    storage.close();
  }
});

test("a task and a title change nothing about a scene that has its own text", () => {
  for (const { input } of explanationInputs()) {
    const { task: _task, ...rest } = input;
    const base = { ...rest, content: [p("p1", { text: "The rain fell." })] };
    const sentCards = (more: object) =>
      buildContext({ ...base, ...more }).map((b) =>
        b.breakdown.cards.filter((c) => c.included).map((c) => c.title),
      );
    const task = "Rewrite this passage: Saltcombe burns.";
    expect(buildContext({ ...base, about: "Saltcombe" })).toEqual(
      buildContext(base),
    );
    const cards = sentCards({ task });
    if (cards.isOk()) expect(cards.value).not.toContain("Saltcombe");
  }
});

test("a scene with text under the cursor is not one still to be written", () => {
  const input = {
    ...windowInput(),
    content: [p("p0", { text: "" }), p("p1", { text: "The rain fell." })],
    cursor: { blockId: "p0", offset: 0 },
    about: "Saltcombe burns",
  };
  const built = buildContext(input)._unsafeUnwrap();
  expect(built.breakdown.cards.some((c) => c.title === "Saltcombe")).toBe(
    false,
  );
});
