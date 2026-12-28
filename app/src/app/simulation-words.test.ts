import { expect, test } from "bun:test";
import { evaluateCounterfactual } from "~/story/counterfactual";
import { lighthouse } from "~/story/fixtures/lighthouse";
import { activeStory } from "~/story/trash";
import { editEffects } from "./simulation-words";

test("what an edit does names a new record by its words, on the story as a page has it", async () => {
  const diff = (
    await evaluateCounterfactual(lighthouse, [
      { type: "addFact", id: "brother", text: "He kept the light.", about: [] },
      {
        type: "setSceneLinks",
        id: "storm-night",
        how: "reveals",
        refs: [{ kind: "fact", id: "brother" }],
      },
    ])
  )._unsafeUnwrap();
  // Its trash is left out, and commands refuse such a story.
  const page = activeStory(lighthouse);
  expect(page).not.toBe(lighthouse);
  expect(editEffects(page, diff).moves).toContain(
    "“He kept the light.” first reaches the reader in “The night the light failed”.",
  );
});
