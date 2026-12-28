/** The part of `rules-trial.ts` that runs in the page. */
import { longTypedStory } from "../src/story/fixtures/long-story";
import { RULE_WORLDS } from "../src/story/fixtures/rule-worlds";
import { RULE_TEMPLATES } from "../src/story/rule-templates";
import { loadStory, saveStory } from "../src/story/store";
import type { Story } from "../src/story/story";
import { withStorage } from "./trial-world";

const [starter] = RULE_TEMPLATES;
if (!starter) throw new Error("no starter rules");

const fill = (story: Story) =>
  withStorage(async (storage) => {
    (await saveStory(storage, story, 1000))._unsafeUnwrap();
    return true;
  });

const trial = {
  starter,
  /** A world that breaks the first starter rule, and has no rule yet. */
  broken: () => fill(RULE_WORLDS[starter.id]?.broken as Story),
  /**
   * A book of 200 scenes, with the starters, a rule that finds a scene
   * and one that never ends.
   */
  long: () =>
    fill({
      ...longTypedStory(),
      rules: [
        ...RULE_TEMPLATES.map((rule) => ({ ...rule, enabled: true })),
        {
          id: "names-a-scene",
          name: "Names a scene",
          description: "",
          enabled: true,
          code: '({ story }) => [{ message: "Here.", refs: ["scene:" + story.scenes[0].id] }]',
        },
        {
          id: "zz-forever",
          name: "Never ends",
          description: "",
          enabled: true,
          code: "() => {\n  while (true) {}\n}",
        },
      ],
    }),
  rules: () =>
    withStorage(async (storage) =>
      (await loadStory(storage))
        ._unsafeUnwrap()
        .rules.map(({ name, code, enabled }) => ({ name, code, enabled })),
    ),
};

export type Trial = typeof trial;
Object.assign(globalThis, { trial });
