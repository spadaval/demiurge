import { describe, expect, test } from "bun:test";
import { applyStoryCommands, type StoryCommand } from "~/story/commands";
import { evaluateCounterfactual } from "~/story/counterfactual";
import { lighthouse } from "~/story/fixtures/lighthouse";
import type { Story } from "~/story/story";
import { landedIn, movedBeats, sinceLanded } from "./simulation-plan";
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

test("a beat is compared with the answer that put it there, not an earlier one with the same ID", () => {
  const sceneId = "confession";
  const on = (story: Story, ...commands: StoryCommand[]) =>
    applyStoryCommands(story, commands)._unsafeUnwrap().story;
  const add = (id: string): StoryCommand => ({
    type: "addBeat",
    sceneId,
    id,
    name: id,
    summary: "",
    purpose: "",
  });
  const one = on(lighthouse, add("a"), add("b"));
  const first = landedIn(one, sceneId, new Set(["a", "b"]), "1");
  const two = on(
    one,
    { type: "removeBeat", sceneId, id: "b" },
    add("new"),
    add("b"),
  );
  const second = landedIn(two, sceneId, new Set(["new", "b"]), "2");
  const untouched = (story: Story) =>
    sinceLanded(story, sceneId, [first, second], new Set()).untouched.map(
      ({ id }) => id,
    );
  expect(untouched(two)).toEqual(["a", "new", "b"]);
  // Moved past the other one, as the first answer had it.
  const moved = on(two, { type: "moveBeat", sceneId, id: "b", index: 1 });
  expect(untouched(moved)).toEqual(["a"]);
});
