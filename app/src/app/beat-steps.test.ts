import { expect, test } from "bun:test";
import type { Ref } from "~/story/story";
import { beatsStep } from "./beat-steps";
import type { Beat } from "./passages-model";

const beat = (id: string, more: Partial<Beat> = {}): Beat => ({
  id,
  name: id,
  summary: "",
  purpose: "",
  learns: "",
  holdsBack: "",
  createdAt: 1,
  updatedAt: 1,
  ...more,
});
const fact = (id: string): Ref => ({ kind: "fact", id });
const plan = (beats: Beat[], anchors: Record<string, string | null> = {}) => ({
  beats,
  anchors,
});
const ids = ({ beats }: { beats: readonly Beat[] }) => beats.map((b) => b.id);

test("nothing changed is no step, whatever the clock says", () => {
  expect(
    beatsStep(plan([beat("a")]), plan([beat("a", { updatedAt: 9 })])),
  ).toBeNull();
});

test("taking back a link leaves one the co-author made since", () => {
  const before = plan([beat("a", { reveals: [fact("one")] })]);
  const after = plan([beat("a", { reveals: [fact("one"), fact("two")] })]);
  const now = plan([
    beat("a", {
      name: "reworded",
      reveals: [fact("one"), fact("two"), fact("three")],
    }),
  ]);
  const step = beatsStep(before, after);
  const undone = step?.replay(now, "undo");
  expect(undone?.beats[0]).toMatchObject({
    name: "reworded",
    reveals: [fact("one"), fact("three")],
  });
  const again = undone && step?.replay(undone, "redo");
  expect(again?.beats[0]?.reveals).toHaveLength(3);
});

test("a removed beat comes back in its place, among beats added since", () => {
  const step = beatsStep(
    plan([beat("a"), beat("b"), beat("c")], { p: "b" }),
    plan([beat("a"), beat("c")], { p: null }),
  );
  const undone = step?.replay(
    plan([beat("a"), beat("c"), beat("d")], { p: null }),
    "undo",
  );
  expect(undone && ids(undone)).toEqual(["a", "b", "c", "d"]);
  expect(undone?.anchors).toEqual({ p: "b" });
});

test("a paragraph given to another beat since stays with it", () => {
  const step = beatsStep(
    plan([beat("a"), beat("b")], { p: "b" }),
    plan([beat("a")], { p: null }),
  );
  expect(step?.replay(plan([beat("a")], { p: "a" }), "undo").anchors).toEqual({
    p: "a",
  });
});

test("a new beat reworded since is made again as it was last", () => {
  const step = beatsStep(plan([beat("a")]), plan([beat("a"), beat("b")]));
  const undone = step?.replay(
    plan([beat("a"), beat("b", { name: "later" })], { p: "b" }),
    "undo",
  );
  expect(undone).toEqual(plan([beat("a")], { p: null }));
  const again = undone && step?.replay(undone, "redo");
  expect(again?.beats[1]?.name).toBe("later");
  expect(again?.anchors).toEqual({ p: "b" });
});

test("a sentence changed again since stays, and what else the step did goes", () => {
  const step = beatsStep(
    plan([beat("a")]),
    plan([beat("a", { name: "mine", holdsBack: "who" })]),
  );
  const now = plan([beat("a", { name: "theirs", holdsBack: "who" })]);
  expect(step?.replay(now, "undo").beats[0]).toMatchObject({
    name: "theirs",
    holdsBack: "",
  });
});
