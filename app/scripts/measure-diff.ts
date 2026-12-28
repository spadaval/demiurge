/**
 * How long reading a story's pacing and weighing an edit take, on the fixture
 * stories and on 200 scenes of 10 typed beats. Each story is a new object
 * every time, since what is worked out of one is kept with it.
 *
 *   bun scripts/measure-diff.ts
 */
import { ninefoldStory } from "../src/demo/ninefold-story";
import { applyStoryCommands } from "../src/story/commands";
import { storyContradictions } from "../src/story/contradictions";
import { evaluateStoryDiff } from "../src/story/counterfactual";
import { allEventChanges } from "../src/story/event-changes";
import { lighthouse } from "../src/story/fixtures/lighthouse";
import { longTypedStory } from "../src/story/fixtures/long-story";
import { analyzePacing } from "../src/story/pacing";
import type { Story } from "../src/story/story";
import { WORLD_FRAME } from "../src/time/timeline";
import { roost } from "./fixtures/roost";

const TIMES = 15;

function time(name: string, make: () => () => unknown) {
  const took = Array.from({ length: TIMES }, () => {
    const run = make();
    const from = performance.now();
    run();
    return performance.now() - from;
  }).sort((a, b) => a - b);
  const said = (ms = 0) => `${ms.toFixed(1)} ms`;
  console.log(
    `  ${name}: median ${said(took[TIMES >> 1])}, slowest ${said(took.at(-1))}`,
  );
}

for (const [name, make] of [
  ["lighthouse", () => structuredClone(lighthouse)],
  ["ninefold", ninefoldStory],
  ["roost", roost],
  ["200 scenes, 2,000 typed beats", () => longTypedStory()],
] as [string, () => Story][]) {
  const story = make();
  console.log(
    `${name}: ${story.scenes.length} scenes, ${story.beats.length} beats, ${story.timeline.events.length} events`,
  );
  time("analyzePacing", () => {
    const own = make();
    return () => analyzePacing(own);
  });
  const [first, last] = [story.scenes[0], story.scenes.at(-1)];
  const event = story.timeline.events[0];
  if (!first || !last || !event) continue;
  for (const [edit, command] of [
    ["a scene moved", { type: "moveScene", id: last.id, index: 0 }],
    [
      "an event moved",
      {
        type: "setPosition",
        event: event.id,
        frame: WORLD_FRAME,
        position: { start: 1_000, end: 1_000 },
      },
    ],
  ] as const)
    time(`evaluateStoryDiff, ${edit}`, () => {
      const own = make();
      const after = applyStoryCommands(own, [command])._unsafeUnwrap().story;
      return () => evaluateStoryDiff(own, after);
    });
  time("  of which storyContradictions, one side", () => {
    const own = make();
    return () => storyContradictions(own);
  });
  time("  of which allEventChanges, one side", () => {
    const own = make();
    return () => allEventChanges(own);
  });
}
