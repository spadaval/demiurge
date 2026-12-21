import { expect, test } from "bun:test";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import type { CommandError } from "~/workspace/workspace";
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
  expect(drafts.of("a")).toBe(drafts.of("a"));
  expect(drafts.of("a")).not.toBe(drafts.of("b"));
  const sent: string[] = [];
  const rename = (text: string) => {
    sent.push(text);
    return okAsync<Renamed, CommandError>(seen);
  };
  const draft = drafts.of("a");
  draft.commit(rename);
  draft.type("The storm");
  draft.commit(rename);
  draft.commit(rename);
  await flush();
  expect(sent).toEqual(["The storm"]);
  expect(draft.state.get()).toEqual({ text: null, problem: null });
});

test("a refused name stays with its problem and is sent again unchanged", async () => {
  const draft = createTitleDrafts().of("a");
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
  const draft = createTitleDrafts().of("a");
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
  const draft = drafts.of("a");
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
  drafts.of("scene").discard();
  expect(unchanged("scene")).toBe(true);
  drafts.of("unrelated").type("Other name");
  expect(unchanged("scene")).toBe(true);
  drafts.of("scene").type("New name");
  expect(unchanged("scene")).toBe(false);
  drafts.of("scene").discard();
  expect(drafts.of("scene").hasPending()).toBe(false);
  expect(unchanged("scene")).toBe(false);
  expect(drafts.checkpoint()("scene")).toBe(true);
});

test("discard cannot make a rename still on its way count as settled", async () => {
  const drafts = createTitleDrafts();
  const draft = drafts.of("scene");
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
  expect(drafts.checkpoint()("scene")).toBe(false);
  finish();
  await flush();
  expect(drafts.hasPending()).toBe(false);
  expect(drafts.checkpoint()("scene")).toBe(true);
});
