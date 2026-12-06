import { expect, test } from "bun:test";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import type { CommandError } from "~/workspace/workspace";
import { createTitleDrafts } from "./title-drafts";

const refused: CommandError = {
  kind: "failure",
  operation: "save",
  message: "no",
  cause: null,
};
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a draft is one per key, and a second commit with nothing new sends nothing", async () => {
  const drafts = createTitleDrafts();
  expect(drafts.of("a")).toBe(drafts.of("a"));
  expect(drafts.of("a")).not.toBe(drafts.of("b"));
  const sent: string[] = [];
  const rename = (text: string) => {
    sent.push(text);
    return okAsync<string, CommandError>(text);
  };
  const draft = drafts.of("a");
  draft.commit(rename);
  draft.type("The storm");
  draft.commit(rename);
  draft.commit(rename);
  await flush();
  expect(sent).toEqual(["The storm"]);
  expect(draft.state.get()).toEqual({ text: "The storm", problem: null });
  draft.observe("The storm");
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
    return okAsync(text);
  });
  await flush();
  expect(sent).toEqual(["The storm"]);
  draft.observe("The storm");
  expect(draft.state.get()).toEqual({ text: null, problem: null });
});

test("typing after a commit outlasts it, and only the latest commit speaks", async () => {
  const draft = createTitleDrafts().of("a");
  let land = () => {};
  const held = ResultAsync.fromSafePromise<string, CommandError>(
    new Promise<string>((resolve) => {
      land = () => resolve("First");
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

test("a saved draft gives way only to the saved name or a later read of the store", async () => {
  const draft = createTitleDrafts().of("a");
  draft.observe("Untitled");
  draft.type("  The storm ");
  draft.commit(() => okAsync("The storm"));
  await flush();
  // The store hasn't been read back: the field keeps what was saved.
  draft.observe("Untitled");
  expect(draft.state.get().text).toBe("  The storm ");
  draft.observe("The storm");
  expect(draft.state.get().text).toBeNull();

  // A read showing another name (someone renamed it since) also takes over.
  draft.type("Landfall");
  draft.commit(() => okAsync("Landfall"));
  await flush();
  draft.observe("Ashore");
  expect(draft.state.get().text).toBeNull();
});
