---
schema: atelier.item
schema_version: 3
id: worldcrafter-cys8
title: Move the Atelier policy from config.toml to atelier.ts, so the next atelier can read it
status: approved
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Af35d4c81-c9aa-47c6-9e68-cf63780045b0%3Adelegate-task%3A50592cc3-1b6a-47fb-a08d-bf6c89406820
- thread:delegated-task:command%3Amcp%3A9a608d33-fc40-494b-a503-a32a4760df64%3Adelegate-task%3A0fd8e73f-fb15-4012-bfc6-f6a5cb6e7a5c
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T14:30:37.890Z
---

## Goal

The next Atelier build reads a project's policy from `atelier.ts` at the root and has no reader for
`.atelier/config.toml`. One installed `atelier` serves every repository on a host, so this one has to
move before that build is installed, or every Atelier command, commit and push here is refused. What
is enforced on a merge must not change.

## Ready for review

- [x] `atelier.ts` declares the same slug, base, branch prefix, forge and merge checks as `.atelier/config.toml` did, with each check the same string in the same order, and nothing else.
- [x] `.atelier/config.toml` is deleted in the same commit.
- [x] The next build's `atelier check --at HEAD` passes on that commit.
- [x] The merge check passes on the commit, in a checkout with no `app/node_modules`.

## Scope

In: `atelier.ts`, `.atelier/config.toml`, and the line of `AGENTS.md` that named the old file.

## Report

Atelier enforces here exactly what it did. **Do not merge this on its own.** After it merges, the
installed 0.13.0 refuses every command, base commit and push in this clone until the next build is
installed and `atelier trust` is run here. It is to be merged in the sitting that installs that
build, and `master` is pushed after the install, because the old pre-push hook refuses it.

`scripts/cutover/convert_policy.ts` of `spadaval/atelier` wrote `atelier.ts`.

### Old beside new

| Setting | `.atelier/config.toml` | `atelier.ts` |
| --- | --- | --- |
| Slug | `worldcrafter` | `worldcrafter` |
| Base | `master` | `master` |
| Branch prefix | none | none |
| Forge | none | none |
| Check 1 | `cd app && bun install --frozen-lockfile > /dev/null && bun run check` | `cd app && bun install --frozen-lockfile > /dev/null && bun run check` |

I also parsed the old file at `origin/master` and evaluated the new one, and a strict comparison
of the two found them equal, with no field left over on either side.

### The next build's check

Built from `atelier-mob2` of `spadaval/atelier` at `c2c52dbea`, run as
`ATELIER_TRUST_EXTENSIONS=1 atelier check --at HEAD` on `1bdb261b`:

```
Every record reads.
The atelier.ts of 1bdb261b249b2af76d2b1bc28a3c4d69c7bd328e is valid (0 components).
```

It exited 0. Until this merges, `--at HEAD` is needed, because the base has no `atelier.ts` yet.

The comment that explained the check is carried over beside it, word for word.

### Merge check

It exited 0 on `1bdb261b`, in a worktree that had no `app/node_modules`: 7134 passed, 1 skipped, 0
failed, across 296 files. It took 5 min 52 s on a busy host, so allow the merge at least that long.
