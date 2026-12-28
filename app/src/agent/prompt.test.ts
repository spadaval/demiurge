import { expect, test } from "bun:test";
import { estimateTokens } from "../llm/client";
import { STORY_TOOLS } from "../story/tools";
import { WRITE_FIELDS } from "../story/write-schema";
import { CO_AUTHOR_TOOLS, coAuthorToolDefinition } from "./co-author-tools";
import {
  CRAFT_GUIDANCE,
  defaultSystemPrompt,
  PLANNING_PRESETS,
  PROSE_GUIDANCE,
  promptForTools,
  TOOL_MECHANICS,
} from "./prompt";

test("the craft guidance is craft.md, word for word", async () => {
  const craft = await Bun.file(
    new URL("../../../.agents/skills/story-sketch/craft.md", import.meta.url),
  ).text();
  expect(CRAFT_GUIDANCE).toBe(craft);
});

test("only Story Sketch adds the craft guidance to the planning prompt", () => {
  expect(PLANNING_PRESETS[0].prompt).toBe(defaultSystemPrompt("plan"));
  expect(defaultSystemPrompt("plan")).not.toContain(CRAFT_GUIDANCE.trim());
  const { prompt } = PLANNING_PRESETS[1];
  const craftAt = prompt.indexOf(CRAFT_GUIDANCE.trim());
  expect(craftAt).toBeGreaterThan(0);
  expect(prompt.indexOf(TOOL_MECHANICS)).toBeGreaterThan(craftAt);
  expect(prompt.endsWith(TOOL_MECHANICS)).toBe(true);
});

test("the prose prompt is the drafting guidance", () => {
  const prompt = defaultSystemPrompt("prose");
  expect(prompt.endsWith(PROSE_GUIDANCE)).toBe(true);
  expect(prompt).not.toContain(CRAFT_GUIDANCE.trim());
});

test("the mechanics teach the tools, their fields, and no tool that is gone", () => {
  const tools = new Set(CO_AUTHOR_TOOLS.map(({ name }) => name));
  expect([...tools]).toEqual([
    "search",
    "read",
    "write",
    "editProse",
    "remove",
    "check",
    "simulate",
    "run",
  ]);
  for (const name of tools)
    expect(TOOL_MECHANICS).toMatch(new RegExp(`\\b${name}\\b`));
  // The camelCase words are tools, or fields the tools take.
  const sent = JSON.stringify(CO_AUTHOR_TOOLS.map(coAuthorToolDefinition));
  const camelCase = TOOL_MECHANICS.match(/\b[a-z]+[A-Z][A-Za-z]*\b/g) ?? [];
  expect(camelCase.filter((word) => !sent.includes(`"${word}"`))).toEqual([]);
  expect(promptForTools(defaultSystemPrompt("plan"))).toBe(
    defaultSystemPrompt("plan"),
  );
});

test("a prompt that teaches the old tools says they have changed, once", () => {
  for (const name of [
    "addActor",
    "setSceneLinks",
    "readerOrder",
    "readProse",
  ]) {
    const sent = promptForTools(`Use ${name}.`);
    expect(sent).toContain("# Your tools have changed");
    expect(promptForTools(sent)).toBe(sent);
  }
  expect(promptForTools("Be brief.")).toBe("Be brief.");
});

test("every story command is reached by a tool, or listed with why not", async () => {
  const planner = await Bun.file(
    new URL("../story/write.ts", import.meta.url),
  ).text();
  const doc = await Bun.file(
    new URL("../../../docs/rebuild/story-agent.md", import.meta.url),
  ).text();
  const listed = doc.slice(doc.indexOf("### Commands no tool gives"));
  const unreached = STORY_TOOLS.filter(
    ({ kind, name }) => kind !== "query" && !planner.includes(`"${name}"`),
  ).map(({ name }) => name);
  expect(unreached.filter((name) => !listed.includes(`\`${name}\``))).toEqual(
    [],
  );
});

test("the definitions stay small: they go with every request", () => {
  const sent = JSON.stringify(CO_AUTHOR_TOOLS.map(coAuthorToolDefinition));
  expect(estimateTokens(sent)).toBeLessThan(7000);
  // The mission that added beats allows 16,500 for them, world rules and
  // simulation together (`docs/rebuild/coauthor-eval.md`). With pacing and
  // supposed edits in `check` they came to 14,915, and with `simulate` to
  // 15,960. Whatever comes next has the rest.
  expect(defaultSystemPrompt("plan").length + sent.length).toBeLessThanOrEqual(
    16000,
  );
});

test("the one write tool still teaches nested and less common fields", () => {
  const writes = CO_AUTHOR_TOOLS.filter((t) => t.name === "write").map(
    coAuthorToolDefinition,
  );
  expect(writes).toHaveLength(1);
  const fields = writes[0]?.function.parameters?.properties;
  if (!fields || typeof fields !== "object" || Array.isArray(fields))
    throw new Error("Missing write properties");
  expect(Object.keys(fields)).toEqual(Object.keys(WRITE_FIELDS));
  for (const [key, hints] of Object.entries({
    actors: ["memberOf", "since", "until", "joining event ref"],
    events: ["parent", "when", "start", "order"],
    world: ["eras", "epoch", "backward", "forward"],
    versions: ["event", "by:[actor ref]"],
    counts: ["values", "at!", "value!:number", "more_than_half"],
    candidates: ["candidate:question-id/its-id", "touches"],
    readerQuestions: ["opensAt", "answeredAt"],
    deliberateGaps: ["gap!", "reason!"],
    books: ["wordTarget", "after"],
    chapters: ["book", "after"],
    folders: ["parent", "defaultKind"],
    scenes: ["chapter", "depicts"],
  })) {
    for (const hint of hints)
      expect(JSON.stringify(fields[key])).toContain(hint);
  }
});
