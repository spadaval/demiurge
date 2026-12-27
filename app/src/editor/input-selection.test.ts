import { expect, test } from "bun:test";
import { SPAWN_TIMEOUT_MS } from "~/test/spawn";

test(
  "native Slate typing reconciles a browser selection without taking over replacement or composition",
  async () => {
    // Slate detects native beforeinput support at import time. Keep that DOM
    // capability isolated so the rest of the happy-dom suites are unchanged.
    const child = Bun.spawn(
      [process.execPath, "./src/editor/fixtures/input-selection.tsx"],
      { cwd: `${import.meta.dir}/../..`, stdout: "pipe", stderr: "pipe" },
    );
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    expect({ code, stderr, stdout }).toEqual({
      code: 0,
      stderr: "",
      stdout: "Native input selection regressions passed\n",
    });
    const baseline = Bun.spawn(
      [
        process.execPath,
        "./src/editor/fixtures/input-selection.tsx",
        "--baseline",
      ],
      { cwd: `${import.meta.dir}/../..`, stdout: "pipe", stderr: "pipe" },
    );
    const [baselineError, baselineCode] = await Promise.all([
      new Response(baseline.stderr).text(),
      baseline.exited,
    ]);
    expect(baselineCode).toBe(1);
    expect(baselineError).toContain("AssertionError");
    expect(baselineError).toContain("8 !== 1");
    const compositionBaseline = Bun.spawn(
      [
        process.execPath,
        "./src/editor/fixtures/input-selection.tsx",
        "--composition-baseline",
      ],
      { cwd: `${import.meta.dir}/../..`, stdout: "pipe", stderr: "pipe" },
    );
    const [compositionError, compositionCode] = await Promise.all([
      new Response(compositionBaseline.stderr).text(),
      compositionBaseline.exited,
    ]);
    expect(compositionCode).toBe(1);
    expect(compositionError).toContain("composition start keeps browser caret");
    const arrowBaseline = Bun.spawn(
      [
        process.execPath,
        "./src/editor/fixtures/input-selection.tsx",
        "--arrow-baseline",
      ],
      { cwd: `${import.meta.dir}/../..`, stdout: "pipe", stderr: "pipe" },
    );
    const [arrowError, arrowCode] = await Promise.all([
      new Response(arrowBaseline.stderr).text(),
      arrowBaseline.exited,
    ]);
    expect(arrowCode).toBe(1);
    expect(arrowError).toContain("ArrowRight to 1");
  },
  SPAWN_TIMEOUT_MS,
);

test(
  "Android input and composition selection stay with its input manager",
  async () => {
    const child = Bun.spawn(
      [
        process.execPath,
        "./src/editor/fixtures/input-selection.tsx",
        "--android",
      ],
      { cwd: `${import.meta.dir}/../..`, stdout: "pipe", stderr: "pipe" },
    );
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    expect({ code, stderr, stdout }).toEqual({
      code: 0,
      stderr: "",
      stdout: "Android selection stays with its input manager\n",
    });
  },
  SPAWN_TIMEOUT_MS,
);
