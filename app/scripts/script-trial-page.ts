/**
 * The part of `script-trial.ts` that runs in the page: it runs scripts in the
 * app's own sandbox, and reads and fills the world through the app's code.
 */
import type { ScriptEnd } from "../src/agent/script-host";
import { createScriptSandbox } from "../src/agent/script-sandbox";
import { loadStory } from "../src/story/store";
import { listTopics } from "../src/talk/records";
import { seed, withStorage } from "./trial-world";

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

const trial = {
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
