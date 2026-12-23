import { afterEach, describe, expect, test } from "bun:test";
import { SPAWN_TIMEOUT_MS } from "~/test/spawn";
import { countWords } from "./words";

const original = Object.getOwnPropertyDescriptor(Intl, "Segmenter");
afterEach(() => {
  if (original) Object.defineProperty(Intl, "Segmenter", original);
});

const replace = (value: unknown) =>
  Object.defineProperty(Intl, "Segmenter", { configurable: true, value });

describe("visible word boundaries", () => {
  test("word-like segments ignore punctuation and emoji, retain Unicode words", () => {
    for (const [text, words] of [
      ["can’t re-enter 3.14 café", 5],
      ["café cafe\u0301 don't 42", 4],
      ["你好世界", 2],
      ["مرحبا بالعالم", 2],
      ["… — * # [[ ]] 😀 👩‍🚀", 0],
      ["", 0],
    ] as const) {
      expect(countWords(text)).toEqual({ words, approximate: false });
    }
  });

  test("missing Segmenter uses an explicitly approximate Unicode fallback", () => {
    replace(undefined);
    for (const [text, words] of [
      ["can’t re-enter 3.14 café", 5],
      ["café cafe\u0301 don't 42", 4],
      ["你好世界", 1],
      ["مرحبا بالعالم", 2],
      ["… — * # [[ ]] 😀 👩‍🚀", 0],
    ] as const) {
      expect(countWords(text)).toEqual({ words, approximate: true });
    }
  });

  test("a constructor failure at use falls back", () => {
    replace(
      class {
        constructor() {
          throw new Error("no dictionary");
        }
      },
    );
    expect(countWords("Four plain written words.")).toEqual({
      words: 4,
      approximate: true,
    });
  });

  test("segment and iteration failures discard any partial total", () => {
    replace(
      class {
        segment() {
          throw new Error("unavailable");
        }
      },
    );
    expect(countWords("Two words")).toEqual({ words: 2, approximate: true });
    replace(
      class {
        *segment() {
          yield { isWordLike: true };
          throw new Error("dictionary stopped");
        }
      },
    );
    expect(countWords("Two words")).toEqual({ words: 2, approximate: true });
  });

  test(
    "startup tolerates absent and throwing Segmenter before module import",
    () => {
      for (const value of [
        "undefined",
        'class { constructor() { throw Error("missing"); } }',
      ]) {
        const code = `
        Object.defineProperty(Intl, "Segmenter", { configurable: true, value: ${value} });
        const { countWords } = await import(${JSON.stringify(new URL("./words.ts", import.meta.url).href)});
        const { projectManuscript } = await import(${JSON.stringify(new URL("./projection.ts", import.meta.url).href)});
        const projection = projectManuscript([{ type: "p", id: "a", children: [{ text: "Two [[private]] words" }] }])._unsafeUnwrap();
        console.log(JSON.stringify({ count: countWords("Two words"), projected: projection.count, text: projection.plain.text }));
      `;
        const run = Bun.spawnSync([process.execPath, "--eval", code]);
        expect(run.exitCode).toBe(0);
        expect(JSON.parse(run.stdout.toString())).toEqual({
          count: { words: 2, approximate: true },
          projected: { words: 2, approximate: true },
          text: "Two words",
        });
      }
    },
    SPAWN_TIMEOUT_MS,
  );
});
