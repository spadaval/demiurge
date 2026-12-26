import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("scan the index, local files and each outgoing commit without printing the match", () => {
  const folder = mkdtempSync(join(tmpdir(), "term-check-"));
  const cwd = join(folder, "repo");
  const file = join(cwd, "story notes");
  const list = join(folder, "terms");
  const check = (...args: string[]) => {
    const p = Bun.spawnSync(
      [
        process.execPath,
        join(import.meta.dir, "check-private-terms.ts"),
        "--denylist",
        list,
        ...args,
      ],
      { cwd },
    );
    const output = p.stdout.toString() + p.stderr.toString();
    expect(output.toLowerCase()).not.toContain("tiny.test");
    return { code: p.exitCode, output };
  };
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.invalid",
        "-c",
        "commit.gpgSign=false",
        ...args,
      ],
      { cwd },
    );
  try {
    execFileSync("git", ["init", "-q", cwd]);
    expect(check()).toMatchObject({
      code: 0,
      output: expect.stringContaining("skipped"),
    });
    writeFileSync(list, "\n  tiny.test \n");
    writeFileSync(file, "tiny-test\n");
    git("add", ".");
    git("commit", "-qm", "base");
    expect(check().code).toBe(0);
    writeFileSync(join(cwd, "loose"), "tiny.test");
    expect(check().code).toBe(1);
    rmSync(join(cwd, "loose"));
    writeFileSync(file, "tiny-test\n++ TINY.Test\n");
    expect(check()).toMatchObject({
      code: 1,
      output: expect.stringContaining("story notes:2"),
    });
    expect(check("--staged").code).toBe(0);
    git("add", ".");
    writeFileSync(file, "tiny-test\n");
    expect(check("--staged").code).toBe(1);
    git("commit", "-qm", "first");
    git("commit", "-qam", "second");
    expect(check("--range", "HEAD~2..HEAD").code).toBe(1);
    expect(check("--range", "HEAD~1..HEAD").code).toBe(0);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
