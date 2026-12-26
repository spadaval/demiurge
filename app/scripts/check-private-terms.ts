/** Run from anywhere in the checkout. Scan additions only, so removing a
 * leak is allowed. Never pass denylisted text to Git or print matched lines. */
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

function check() {
  const {
    values: { denylist, staged, range },
  } = parseArgs({
    options: {
      denylist: { type: "string" },
      staged: { type: "boolean" },
      range: { type: "string" },
    },
  });
  if (range !== undefined && (staged || !range || range.startsWith("-")))
    throw new Error("Use either --staged or --range BASE..HEAD.");
  const path =
    denylist ?? join(homedir(), ".config/demiurge/private-terms.txt");
  let contents: string;
  try {
    contents = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    console.log("Private terms check skipped (denylist absent).");
    return;
  }
  const terms = contents
    .split("\n")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      encoding: "utf8",
      maxBuffer: 128 * 1024 * 1024,
    });
  process.chdir(git("rev-parse", "--show-toplevel").trimEnd());
  const matches = new Set<string>();
  function scan(file: string, number: number, line: string) {
    const lower = line.toLowerCase();
    if (terms.some((term) => lower.includes(term)))
      matches.add(`${file}:${number}`);
  }
  function patch(diff: string) {
    let file = "",
      number = 0;
    for (const line of diff.split("\n")) {
      if (line.startsWith("diff --git ")) {
        file = "";
        number = 0;
      } else if (!number && line.startsWith("+++ ")) {
        file = line.slice(4).replace(/^b\//, "").trimEnd();
        scan(file, 0, file);
      } else if (line.startsWith("@@ ")) {
        number = Number(/^@@ -[\d,]+ \+(\d+)/.exec(line)?.[1]);
      } else if (number && line.startsWith("+"))
        scan(file, number++, line.slice(1));
      else if (number && line.startsWith(" ")) number++;
    }
  }
  const flags = [
    "--no-ext-diff",
    "--no-textconv",
    "--no-renames",
    "--text",
    "--unified=0",
    "--no-color",
    "--dst-prefix=b/",
  ];
  if (range !== undefined) {
    // A leak deleted again before HEAD is still published in its commit.
    patch(
      git(
        "log",
        "--format=",
        "--diff-merges=first-parent",
        "-p",
        ...flags,
        range,
        "--",
      ),
    );
  } else {
    patch(git("diff", "--cached", ...flags, "--"));
    if (!staged) {
      patch(git("diff", ...flags, "--"));
      for (const file of git(
        "ls-files",
        "--others",
        "--exclude-standard",
        "-z",
      ).split("\0")) {
        if (!file || !lstatSync(file).isFile()) continue;
        scan(file, 0, file);
        readFileSync(file, "utf8")
          .split("\n")
          .forEach((line, i) => {
            scan(file, i + 1, line);
          });
      }
    }
  }
  if (matches.size) {
    console.error("Private terms found (line 0 means the filename)");
    for (const where of matches) {
      let safe = where;
      for (const term of terms)
        safe = safe.replaceAll(
          new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"),
          "[hidden]",
        );
      console.error(safe);
    }
    process.exitCode = 1;
  } else console.log("Private terms check passed.");
}
if (import.meta.main) check();
