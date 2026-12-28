/**
 * The demo's world with laws of its own, for the screenshots of World rules
 * and Continuity: rules that pass, find something, can't be read, break and
 * are off, beside a contradiction and a signal of pacing the demo has.
 */
import { ninefoldStory } from "../src/demo/ninefold-story";
import { RULE_TEMPLATES } from "../src/story/rule-templates";
import type { StoryRule } from "../src/story/story";
import { seedStory } from "./timeline-seed";

const RULES: readonly Omit<StoryRule, "createdAt" | "id">[] = [
  ...RULE_TEMPLATES.slice(0, 1).map(({ id: _, ...rule }) => ({
    ...rule,
    enabled: true,
  })),
  {
    name: "Every scene has someone to see it through",
    description: "Finds a scene without a point of view.",
    enabled: true,
    code: `(world: RuleWorld): RuleFinding[] => {
  const findings: RuleFinding[] = [];
  for (const scene of world.story.scenes) {
    if (scene.viewpoint) continue;
    findings.push({
      message: \`"\${scene.title}" is seen through nobody.\`,
      refs: [\`scene:\${scene.id}\`, ...scene.depicts.map((id) => \`event:\${id}\`)],
    });
  }
  return findings;
}`,
  },
  {
    name: "Tidecraft always costs something",
    description:
      "Finds an event tagged tidecraft that takes nothing from the one who works it.",
    enabled: true,
    code: `(world: RuleWorld): RuleFinding[] => {
  const { events } = world.story.timeline;
  const worked = events.filter(({ tags }) => tags?.includes("tidecraft"));
  return worked
    .filter(({ tags } => !tags.includes("cost"))
    .map(({ id, label }) => ({
      message: \`"\${label}" is worked for nothing.\`,
      refs: [\`event:\${id}\`],
    }));
}`,
  },
  {
    name: "The archive drowns only once",
    description: "",
    enabled: true,
    code: `(world: RuleWorld): RuleFinding[] => {
  const drowned = world.story.timeline.events.find(({ id }) => id === "drowning");
  return world.stateAt(drowned.id).knowledge.length > 0
    ? []
    : [{ message: "Nobody knows that the archive drowned.", refs: ["event:archive"] }];
}`,
  },
  {
    name: "No scene is longer than its chapter’s first",
    description: "",
    enabled: false,
    code: "(world: RuleWorld): RuleFinding[] => []",
  },
];

const world = (rules: readonly Omit<StoryRule, "createdAt" | "id">[]) =>
  seedStory({
    ...ninefoldStory(),
    rules: rules.map((rule, i) => ({ ...rule, id: `rule-${i}`, createdAt: i })),
  });

export const RULES_WORLD = world(RULES);
/** One never ends, so for two seconds they are all being run. */
export const RUNNING_WORLD = world([
  ...RULES.slice(0, 2),
  {
    name: "The bells ring until the tide turns",
    description: "",
    enabled: true,
    code: "() => {\n  while (true) {}\n}",
  },
]);
