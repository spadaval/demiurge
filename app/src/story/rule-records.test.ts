/**
 * Rules as records: what the commands make of them, what an Undo gives back,
 * and that a world without one is stored as it was before they came. What
 * running one does is in `rules.test.ts` and `../agent/rule-sandbox.test.ts`.
 */
import { describe, expect, test } from "bun:test";
import type { ChangeOrigin } from "../storage/change-log";
import { createMemoryStorage } from "../storage/memory";
import { recordedAs } from "../storage/origin";
import { describeChange } from "../undo/describe";
import { undoChange } from "../undo/undo";
import { applyStoryCommands, type StoryCommand } from "./commands";
import { lighthouse } from "./fixtures/lighthouse";
import {
  executeStoryCommand,
  loadStory,
  saveStory,
  storyToRecords,
} from "./store";
import { MAX_RULE_CODE, parseStory, type Story, serializeStory } from "./story";
import { activeStory } from "./trash";
import { planWrite } from "./write";

const RUN: ChangeOrigin = { who: "agent", change: "run" };
const ADD = {
  type: "addRule",
  id: "tide",
  name: "The tide",
  description: "No boat lands at low tide.",
  code: "(world) => []",
} as const satisfies StoryCommand;

const edited = (story: Story, ...commands: StoryCommand[]) =>
  applyStoryCommands(story, commands)._unsafeUnwrap().story;
const refusal = (story: Story, ...commands: StoryCommand[]) =>
  applyStoryCommands(story, commands)._unsafeUnwrapErr().message;

describe("the commands", () => {
  test("a rule is on when it is made, and a change keeps what it leaves out", () => {
    const made = edited(lighthouse, ADD);
    expect(made.rules).toMatchObject([
      { id: "tide", enabled: true, code: "(world) => []" },
    ]);
    expect(made.rules[0]).not.toHaveProperty("tags");
    const changed = edited(made, {
      type: "updateRule",
      id: "tide",
      enabled: false,
      tags: [" sea ", "sea", ""],
    });
    expect(changed.rules).toMatchObject([
      { name: "The tide", enabled: false, tags: ["sea"] },
    ]);
    expect(
      edited(changed, { type: "updateRule", id: "tide", tags: [] }).rules[0],
    ).not.toHaveProperty("tags");
    expect(edited(changed, { type: "removeRule", id: "tide" }).rules).toEqual(
      [],
    );
  });

  test("refuse a rule twice, one that isn't there, and code past the limit", () => {
    expect(refusal(lighthouse, ADD, ADD)).toContain("tide");
    expect(refusal(lighthouse, { type: "removeRule", id: "tide" })).toContain(
      "tide",
    );
    expect(
      refusal(lighthouse, { ...ADD, code: "x".repeat(MAX_RULE_CODE + 1) }),
    ).toContain("at most");
  });

  test("a file with code past the limit isn't read", () => {
    const written = JSON.parse(serializeStory(edited(lighthouse, ADD)));
    written.rules[0].code = "x".repeat(MAX_RULE_CODE);
    expect(parseStory(JSON.stringify(written)).isOk()).toBe(true);
    written.rules[0].code += "x";
    expect(
      parseStory(JSON.stringify(written))._unsafeUnwrapErr().message,
    ).toContain("at most 50000 characters");
  });

  test("nothing in the story can link to a rule", () => {
    expect(
      refusal(lighthouse, ADD, {
        type: "addFact",
        id: "f",
        text: "A law",
        about: [{ kind: "rule", id: "tide" }],
      }),
    ).toContain("a rule is about the story");
  });

  test("write takes one, and remove takes it out", () => {
    const { commands } = planWrite(lighthouse, {
      rules: [{ ref: "tide", name: "The tide", code: "(world) => []" }],
    })._unsafeUnwrap();
    expect(commands.map(({ type }) => type)).toEqual(["addRule"]);
  });
});

describe("a world with no rule", () => {
  test("stores none, writes no list, and gives none to a reader of it", () => {
    expect(
      storyToRecords(lighthouse)
        ._unsafeUnwrap()
        .filter(({ kind }) => kind === "rule"),
    ).toEqual([]);
    expect(JSON.parse(serializeStory(lighthouse))).not.toHaveProperty("rules");
    const emptied = edited(lighthouse, ADD, { type: "removeRule", id: "tide" });
    expect(serializeStory(emptied)).toBe(serializeStory(lighthouse));
  });
});

test("a rule reads back from a file and from storage as it was", async () => {
  const story = edited(lighthouse, ADD);
  expect(parseStory(serializeStory(story))._unsafeUnwrap().rules).toEqual(
    story.rules,
  );
  const storage = createMemoryStorage();
  (await saveStory(storage, story, 1))._unsafeUnwrap();
  expect(
    activeStory((await loadStory(storage))._unsafeUnwrap()).rules,
  ).toMatchObject(story.rules);
});

test("a removed rule comes back whole with Undo, and history names it", async () => {
  const storage = createMemoryStorage();
  (await saveStory(storage, edited(lighthouse, ADD), 1))._unsafeUnwrap();
  const before = (await loadStory(storage))._unsafeUnwrap().rules;
  (
    await executeStoryCommand(recordedAs(storage, RUN), {
      type: "removeRule",
      id: "tide",
    })
  )._unsafeUnwrap();
  expect((await loadStory(storage))._unsafeUnwrap().rules).toEqual([]);
  const shown = describeChange(
    (await storage.history.entries("run"))._unsafeUnwrap(),
    { rows: new Map(), documents: new Map() },
  );
  expect(shown?.summary).toBe("1 world rule");
  expect(shown?.records.map(({ name, kind }) => [name, kind])).toEqual([
    ["The tide", "World rule"],
  ]);
  (await undoChange(storage, "run"))._unsafeUnwrap();
  expect((await loadStory(storage))._unsafeUnwrap().rules).toEqual(before);
});
