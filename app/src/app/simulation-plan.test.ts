import { describe, expect, test } from "bun:test";
import { evaluateCounterfactual } from "~/story/counterfactual";
import { lighthouse } from "~/story/fixtures/lighthouse";
import { movedBeats } from "./simulation-plan";
import { editEffects, partName } from "./simulation-words";

describe("movedBeats", () => {
  const moved = (was: string, now: string) =>
    [...movedBeats([...was], [...now])].sort().join("");
  test("is the one that was dragged, and not those it passed", () => {
    expect(moved("abcde", "eabcd")).toBe("e");
    expect(moved("abcde", "acdbe")).toBe("b");
  });
  test("is both of two that changed places", () => {
    expect(moved("abc", "bac")).toBe("ab");
  });
  test("is none when beats were added or removed around them", () => {
    expect(moved("abc", "xaybzc")).toBe("");
    expect(moved("abcd", "ad")).toBe("");
  });
});

test("where something was left out is said without its path", () => {
  const at = (path: string) => partName({ path, said: "", reason: "" });
  expect(at("beats[1].reveals[0]")).toBe("Beat 2, what it reveals");
  expect(at("retconSuggestions[0]")).toBe("Change upstream 1");
  expect(at("beats")).toBe("Beats");
});

test("what an edit does is said by name, with no ref in it", async () => {
  const story = lighthouse;
  const told = story.scenes.flatMap(({ id, reveals }) =>
    reveals.length > 0 ? [id] : [],
  );
  const [scene] = told;
  if (!scene) throw new Error("the fixture reveals nothing");
  const diff = (
    await evaluateCounterfactual(story, [
      { type: "setSceneLinks", id: scene, how: "reveals", refs: [] },
    ])
  )._unsafeUnwrap();
  const { moves } = editEffects(story, diff);
  expect(moves.length).toBeGreaterThan(0);
  expect(moves.join(" ")).toMatch(/reaches the reader/);
  expect(moves.join(" ")).not.toMatch(/\b(fact|scene|event|drive):[\w-]/);
});
