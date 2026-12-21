import { expect, test } from "bun:test";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import type { CommandError } from "~/workspace/workspace";
import { articleDraftKey, documentDraftKey } from "./draft-key";
import { createTitleDrafts, type Renamed } from "./title-drafts";

const refused: CommandError = {
  kind: "failure",
  operation: "save",
  message: "no",
  cause: null,
};
const seen: Renamed = { seen: true, reading: "after" };
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a draft is one per key, and a second commit with nothing new sends nothing", async () => {
  const drafts = createTitleDrafts();
  expect(drafts.of(documentDraftKey("a"))).toBe(
    drafts.of(documentDraftKey("a")),
  );
  expect(drafts.of(documentDraftKey("a"))).not.toBe(
    drafts.of(documentDraftKey("b")),
  );
  const sent: string[] = [];
  const rename = (text: string) => {
    sent.push(text);
    return okAsync<Renamed, CommandError>(seen);
  };
  const draft = drafts.of(documentDraftKey("a"));
  draft.commit(rename);
  draft.type("The storm");
  draft.commit(rename);
  draft.commit(rename);
  await flush();
  expect(sent).toEqual(["The storm"]);
  expect(draft.state.get()).toEqual({ text: null, problem: null });
});

test("a refused name stays with its problem and is sent again unchanged", async () => {
  const draft = createTitleDrafts().of(documentDraftKey("a"));
  draft.type("The storm");
  draft.commit(() => errAsync(refused));
  await flush();
  expect(draft.state.get()).toEqual({ text: "The storm", problem: refused });
  const sent: string[] = [];
  draft.commit((text) => {
    sent.push(text);
    return okAsync(seen);
  });
  await flush();
  expect(sent).toEqual(["The storm"]);
  expect(draft.state.get()).toEqual({ text: null, problem: null });
});

test("typing after a commit outlasts it, and only the latest commit speaks", async () => {
  const draft = createTitleDrafts().of(documentDraftKey("a"));
  let land = () => {};
  const held = ResultAsync.fromSafePromise<Renamed, CommandError>(
    new Promise<Renamed>((resolve) => {
      land = () => resolve(seen);
    }),
  );
  draft.type("First");
  draft.commit(() => held);
  draft.type("Second");
  land();
  await flush();
  expect(draft.state.get().text).toBe("Second");
  draft.commit(() => errAsync(refused));
  await flush();
  expect(draft.state.get()).toEqual({ text: "Second", problem: refused });
});

test("a save the views did not read back keeps the draft until a new reading, whatever name it shows", async () => {
  const drafts = createTitleDrafts();
  const draft = drafts.of(documentDraftKey("a"));
  draft.type("The storm");
  expect(drafts.hasPending()).toBe(true);
  draft.commit(() => okAsync({ seen: false, reading: "old" }));
  await flush();
  expect(drafts.hasPending()).toBe(false);
  // The same reading again (a failed read keeps it): the draft stays.
  draft.observe("old");
  expect(draft.state.get()).toEqual({ text: "The storm", problem: null });
  // A new reading takes over, even one with the earlier name.
  draft.observe("new");
  expect(draft.state.get()).toEqual({ text: null, problem: null });
});

test("a checkpoint scopes edits by key and catches a draft begun and discarded later", () => {
  const drafts = createTitleDrafts();
  const unchanged = drafts.checkpoint();
  drafts.of(documentDraftKey("scene")).discard();
  expect(unchanged(documentDraftKey("scene"))).toBe(true);
  drafts.of(documentDraftKey("unrelated")).type("Other name");
  expect(unchanged(documentDraftKey("scene"))).toBe(true);
  drafts.of(documentDraftKey("scene")).type("New name");
  expect(unchanged(documentDraftKey("scene"))).toBe(false);
  drafts.of(documentDraftKey("scene")).discard();
  expect(drafts.of(documentDraftKey("scene")).hasPending()).toBe(false);
  expect(unchanged(documentDraftKey("scene"))).toBe(false);
  expect(drafts.checkpoint()(documentDraftKey("scene"))).toBe(true);
});

test("discard cannot make a rename still on its way count as settled", async () => {
  const drafts = createTitleDrafts();
  const draft = drafts.of(documentDraftKey("scene"));
  let finish = () => {};
  draft.type("On its way");
  draft.commit(() =>
    ResultAsync.fromSafePromise(
      new Promise<Renamed>((resolve) => {
        finish = () => resolve(seen);
      }),
    ),
  );
  draft.discard();
  expect(draft.state.get().text).toBeNull();
  expect(drafts.hasPending()).toBe(true);
  expect(drafts.checkpoint()(documentDraftKey("scene"))).toBe(false);
  finish();
  await flush();
  expect(drafts.hasPending()).toBe(false);
  expect(drafts.checkpoint()(documentDraftKey("scene"))).toBe(true);
});

for (const kind of ["actor", "object", "entity"] as const) {
  test(`${kind} and arbitrary document IDs keep independent title saves, discards and checkpoints`, async () => {
    const drafts = createTitleDrafts();
    const subject = { kind, id: 'a:"\\🪶' };
    const articleKey = articleDraftKey(subject);
    const keys = [
      articleKey,
      ...[
        `article:${kind}:${subject.id}`,
        articleKey,
        documentDraftKey(articleKey),
      ].map(documentDraftKey),
    ];
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) {
      const selected = drafts.of(key);
      const unchanged = drafts.checkpoint();
      selected.type("Only this field");
      expect(drafts.peek(key)).toBe(selected);
      for (const other of keys.filter((k) => k !== key)) {
        expect(drafts.of(other).state.get().text).toBeNull();
        expect(unchanged(other)).toBe(true);
      }
      selected.commit(() => errAsync(refused));
      await flush();
      expect(selected.state.get().problem).toBe(refused);
      selected.discard();
      expect(unchanged(key)).toBe(false);
      selected.type("Save this field");
      selected.commit(() => okAsync(seen));
      await flush();
      expect(selected.hasPending()).toBe(false);
      for (const other of keys)
        expect(drafts.of(other).state.get().text).toBeNull();
    }
  });
}
