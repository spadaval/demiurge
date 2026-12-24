/** No change to a world's model settings goes unmarked, whoever makes it. */
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  createAgentDefaultsStore,
  replaceAgentDefaults,
} from "~/agent/defaults";
import { createProviderStore } from "./providers";
import { settingsChanged, settingsRecorded } from "./settings-keys";

const SRC = join(import.meta.dir, "..");

test("only settings-keys.ts names the settings' keys, so nothing else can write them", () => {
  const naming = readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path))
    // What tests share, and the demo, which is made anew in memory.
    .filter((path) => !/^(test|demo)\//.test(path))
    .filter((path) =>
      /backend-profile|agent-defaults/.test(
        readFileSync(join(SRC, path), "utf8"),
      ),
    );
  expect(naming).toEqual(["generate/settings-keys.ts"]);
});

test("every store marks its change before it writes it, and doesn't mark what it takes over", () => {
  const data = new Map<string, string>();
  const unmarked: string[] = [];
  const keyValue = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem(key: string, text: string) {
      data.set(key, text);
      if (!settingsChanged(keyValue, "w")) unmarked.push(key);
    },
  };
  const providers = createProviderStore(keyValue, "w");
  const defaults = createAgentDefaultsStore(keyValue, "w");
  let heard = 0;
  defaults.subscribe(() => heard++);

  providers.save(providers.get())._unsafeUnwrap();
  expect(unmarked).toEqual([]);
  settingsRecorded(keyValue, "w");
  expect(settingsChanged(keyValue, "w")).toBe(false);
  unmarked.length = 0;
  defaults.save("p", "plan", { maxSteps: 7 })._unsafeUnwrap();
  expect(unmarked).toEqual([]);
  expect(settingsChanged(keyValue, "w")).toBe(true);
  expect(heard).toBe(1);

  settingsRecorded(keyValue, "w");
  replaceAgentDefaults(keyValue, "w", { p: { plan: { maxSteps: 9 } } });
  providers.adopt(providers.get())._unsafeUnwrap();
  expect(settingsChanged(keyValue, "w")).toBe(false);
  expect(defaults.get("p", "plan").maxSteps).toBe(9);
});
