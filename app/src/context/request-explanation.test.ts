import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { IDBFactory } from "fake-indexeddb";
import { draft, Repository } from "~/history/repository";
import { openIndexedDbStorage, openRevisionStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { JsonValue } from "~/storage/types";
import { exportWorld, importWorld } from "~/storage/world-file";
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

test("Git checkpoint keeps exact evidence and original versus edited requests", async () => {
  const factory = new IDBFactory();
  const name = crypto.randomUUID();
  const storage = (
    await openIndexedDbStorage({ factory, name })
  )._unsafeUnwrap();
  const revisions = (
    await openRevisionStorage({ factory, name })
  )._unsafeUnwrap();
  try {
    const requests = createRequestStore(storage);
    const saved = (await requests.save(assembled(), null))._unsafeUnwrap();
    const revised = (
      await requests.revise(saved.id, {
        ...saved.request,
        body: { prompt: "Edited text." },
      })
    )._unsafeUnwrap();
    const repository = new Repository(revisions, storage, {
      async flushAll() {},
      hasUnsavedChanges: () => false,
    });
    const checkpoint = (await repository.checkpoint())._unsafeUnwrap();
    (
      await requests.revise(saved.id, {
        ...saved.request,
        body: { prompt: "Later text." },
      })
    )._unsafeUnwrap();
    const later = (await repository.checkpoint())._unsafeUnwrap();
    (
      await repository.checkout({
        ...later,
        action: { kind: "restore", oid: draft(checkpoint.catalog).head },
      })
    )._unsafeUnwrap();
    expect((await requests.load(saved.id))._unsafeUnwrap()).toEqual(saved);
    expect((await requests.load(revised.id))._unsafeUnwrap()).toEqual(revised);
  } finally {
    storage.close();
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
