/**
 * The part of `script-trial.ts` that runs in the page: it runs scripts in the
 * app's own sandbox, and reads and fills the world through the app's code.
 */

import { createRuleSandbox } from "../src/agent/rule-sandbox";
import type { ScriptEnd } from "../src/agent/script-host";
import { createScriptSandbox } from "../src/agent/script-sandbox";
import { ninefoldStory } from "../src/demo/ninefold-story";
import lighthouseFile from "../src/story/fixtures/lighthouse.story.json";
import { longStory } from "../src/story/fixtures/long-story";
import { RULE_WORLDS } from "../src/story/fixtures/rule-worlds";
import { RULE_TEMPLATES } from "../src/story/rule-templates";
import { readRule } from "../src/story/rule-types";
import { ruleWorldSnapshot } from "../src/story/rule-world";
import { type RunnableRule, runWorldRules } from "../src/story/rules";
import { loadStory } from "../src/story/store";
import { parseStory, type Story } from "../src/story/story";
import { listTopics } from "../src/talk/records";
import { seed, withStorage } from "./trial-world";

const lighthouse = parseStory(JSON.stringify(lighthouseFile))._unsafeUnwrap();
const NAMES = ["echo", "refuse"];

const run = (code: string, ms: number, signal?: AbortSignal) =>
  createScriptSandbox(ms).run({
    code,
    names: NAMES,
    call: async (name, value) =>
      name === "echo"
        ? { ok: true, value }
        : { ok: false, message: "refused here" },
    signal,
  });

const asRules = (codes: readonly string[]): RunnableRule[] =>
  codes.map((code, i) => ({ id: `r${i}`, name: `Rule ${i}`, code }));

/** Runs `work`, and says how long the page went without answering. */
async function watched<T>(work: () => Promise<T>) {
  let longest = 0;
  let last = performance.now();
  const tick = setInterval(() => {
    const now = performance.now();
    longest = Math.max(longest, now - last);
    last = now;
  }, 10);
  const from = performance.now();
  const end = await work();
  const took = performance.now() - from;
  // One more, for a page that is still busy as the work ends.
  await new Promise((done) => setTimeout(done, 30));
  clearInterval(tick);
  return {
    end,
    took: Math.round(took),
    longest: Math.round(longest),
    frames: document.querySelectorAll("iframe").length,
  };
}

const ruled = (story: Story, rules: readonly RunnableRule[]) =>
  runWorldRules(story, {
    // The app reads a rule's code in a worker of its build, which this page
    // hasn't. The turn at the end of the trial goes through that one.
    sandbox: createRuleSandbox(createScriptSandbox, async ({ code }) => ({
      kind: "done",
      value: readRule(code),
    })),
    rules,
  });

const trial = {
  /** These rules at once on a story, as a check of a world runs them. */
  rules: (codes: readonly string[]) =>
    watched(() => ruled(lighthouse, asRules(codes))),
  /** Each starter rule on a world that breaks it, and on others. */
  starters: () =>
    Promise.all(
      RULE_TEMPLATES.map(async (rule) => {
        const { broken, sound } = RULE_WORLDS[rule.id] ?? {};
        if (!broken || !sound) throw new Error(`no worlds for ${rule.id}`);
        return {
          name: rule.name,
          broken: await ruled(broken, [rule]),
          others: await Promise.all(
            [sound, lighthouse, ninefoldStory()].map((story) =>
              ruled(story, [rule]),
            ),
          ),
        };
      }),
    ),
  /** Ten rules on the largest of the example worlds, and on a long book. */
  async tenRules() {
    const everywhere = `(world) => {
      let known = 0;
      for (const { id } of world.story.timeline.events)
        for (const { state } of world.stateAt(id).knowledge)
          if (state.status === "holds") known++;
      for (const { id } of world.story.scenes) known += world.sceneAt(id).told.length;
      return known < 0 ? [{ message: "never" }] : [];
    }`;
    const rules = Array.from({ length: 10 }, (_, i) => ({
      id: `r${i}`,
      name: `Rule ${i}`,
      code: RULE_TEMPLATES[i % 4]?.code ?? everywhere,
    }));
    const measured = [];
    for (const [name, story] of [
      ["the lighthouse", lighthouse],
      ["the Ninefold", ninefoldStory()],
      ["a book of 200 scenes", longStory(200)],
    ] as const) {
      const from = performance.now();
      const text = JSON.stringify(await ruleWorldSnapshot(story));
      const built = Math.round(performance.now() - from);
      const { end, took, longest } = await watched(() => ruled(story, rules));
      measured.push({
        name,
        scenes: story.scenes.length,
        events: story.timeline.events.length,
        kilobytes: Math.round(text.length / 1000),
        built,
        took,
        longest,
        errors: end.errors,
      });
    }
    return measured;
  },
  seed,
  /** Something of the app's for a script to find, and ears for one that calls. */
  async secrets() {
    localStorage.setItem("secret", "key");
    await caches.open("secret");
    const heard: unknown[] = [];
    Object.assign(globalThis, { heard });
    new BroadcastChannel("secret").onmessage = ({ data }) => heard.push(data);
    addEventListener("message", ({ data }) => {
      if (data === "secret") heard.push(data);
    });
  },
  run: (code: string, ms = 5000) => run(code, ms),
  /** The same code with nothing around it, to show that the check can fail. */
  async bare(code: string): Promise<unknown> {
    const Script = (async () => {}).constructor as new (
      code: string,
    ) => () => Promise<unknown>;
    return new Script(code)();
  },
  /** Runs a script that never ends, and says how long the page went quiet. */
  async loop(code: string, ms: number, stopAfter?: number) {
    let longest = 0;
    let last = performance.now();
    const tick = setInterval(() => {
      const now = performance.now();
      longest = Math.max(longest, now - last);
      last = now;
    }, 10);
    const stop = new AbortController();
    if (stopAfter !== undefined) setTimeout(() => stop.abort(), stopAfter);
    const from = performance.now();
    const end: ScriptEnd = await run(code, ms, stop.signal);
    const took = performance.now() - from;
    clearInterval(tick);
    return {
      end,
      took,
      longest,
      frames: document.querySelectorAll("iframe").length,
    };
  },
  stored: () =>
    withStorage(async (storage) => {
      const story = (await loadStory(storage))._unsafeUnwrap();
      const documents = (await storage.documents.list())._unsafeUnwrap();
      const [topic] = (await listTopics(storage))._unsafeUnwrap();
      const text = (id: string | undefined) =>
        JSON.stringify(documents.find((each) => each.id === id)?.content) ?? "";
      const scene = (id: string) => story.scenes.find((each) => each.id === id);
      return {
        topic: topic?.id,
        dawn: text(scene("dawn")?.documentId),
        arrival: text("doc-arrival"),
        tags: story.scenes.map(({ tags = [] }) => tags.join()),
        trash: (story.trash ?? []).map(({ id }) => id),
      };
    }),
};

export type Trial = typeof trial;
Object.assign(globalThis, { trial });
