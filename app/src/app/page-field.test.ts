import { expect, test } from "bun:test";
import { err, ok, type Result } from "neverthrow";
import { createPageField } from "./page-field";

/** Writes that settle when told to, in the order they were asked for. */
function held() {
  const asked: {
    text: string;
    settle: (result: Result<boolean, string>) => void;
  }[] = [];
  return {
    asked,
    write: (text: string) =>
      new Promise<Result<boolean, string>>((settle) => {
        asked.push({ text, settle });
      }),
  };
}
const rest = () => new Promise((resolve) => setTimeout(resolve));

test("words typed and saved while a save runs are saved after it", async () => {
  const field = createPageField();
  const { asked, write } = held();
  field.type("one");
  const first = field.save(write);
  field.type("two");
  const second = field.save(write);
  expect(asked.map((a) => a.text)).toEqual(["one"]);
  asked[0]?.settle(ok(true));
  await rest();
  expect(asked.map((a) => a.text)).toEqual(["one", "two"]);
  expect(field.state.get()).toMatchObject({ dirty: true, saving: true });
  asked[1]?.settle(ok(true));
  await Promise.all([first, second]);
  expect(field.state.get()).toEqual({
    text: null,
    dirty: false,
    saving: false,
    problem: null,
  });
});

test("later words are tried even when the running save fails", async () => {
  const field = createPageField();
  const { asked, write } = held();
  field.type("one");
  const saving = field.save(write);
  field.type("two");
  void field.save(write);
  asked[0]?.settle(err("Disk full"));
  await rest();
  expect(asked.map((a) => a.text)).toEqual(["one", "two"]);
  asked[1]?.settle(err("Disk full"));
  await saving;
  expect(field.state.get()).toEqual({
    text: "two",
    dirty: true,
    saving: false,
    problem: "Disk full",
  });
});

test("words nobody asked to save stay unsaved, and typing back needs no second save", async () => {
  const field = createPageField();
  const { asked, write } = held();
  field.type("one");
  const first = field.save(write);
  field.type("one more");
  asked[0]?.settle(ok(true));
  await first;
  expect(field.state.get()).toMatchObject({ text: "one more", dirty: true });
  const second = field.save(write);
  field.type("other");
  field.type("one more");
  void field.save(write);
  asked[1]?.settle(ok(true));
  await second;
  expect(asked).toHaveLength(2);
  expect(field.state.get()).toMatchObject({ text: null, dirty: false });
});
