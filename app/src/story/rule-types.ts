/**
 * Reads a rule's code and takes the types out of it. This is the only file
 * that imports `sucrase`, so it is imported where a rule is run and nowhere
 * else: the app has it in a worker (`../agent/rule-types-worker.ts`).
 */
import { transform } from "sucrase";

export interface RuleMistake {
  readonly message: string;
  /** The line of the code, from 1. */
  readonly line?: number;
}

const START = "const rule = ";

/** `(world: RuleWorld): RuleFinding[] =>`, before a body in braces. */
const ARROW = /^\s*\([^()]*\)\s*(?::[^=(){}]*)?=>(?=\s*\{)/;

const strip = (code: string) =>
  transform(`${START}${code}\n;`, {
    transforms: ["typescript"],
    disableESTransforms: true,
  }).code;

function mistakeIn(code: string): string | null {
  try {
    strip(code);
    return null;
  } catch (cause) {
    return cause instanceof Error ? cause.message : String(cause);
  }
}

/** The code as JavaScript, on the lines it was on, or what is wrong with it. */
export function readRule(code: string): string | RuleMistake {
  const mistake = mistakeIn(code);
  if (mistake === null)
    return strip(code).slice(START.length).replace(/\n;$/, "");
  // It gives up on an arrow function at its first line, wherever the mistake
  // is. The same body in a plain function shows the place.
  const text =
    mistakeIn(
      code.replace(
        ARROW,
        (head) => `function (world)${head.replace(/[^\n]/g, "")}`,
      ),
    ) ?? mistake;
  // `Unexpected token (3:5)`, the lines as the code has them.
  const line = /\((\d+):\d+\)/.exec(text)?.[1];
  return {
    message: `${text.replace(/\s*\(\d+:\d+\)/, "").replace(/^Error transforming [^:]*: /, "")}. The code has to be one function: (world: RuleWorld): RuleFinding[] => { … }`,
    ...(line === undefined ? {} : { line: Number(line) }),
  };
}
