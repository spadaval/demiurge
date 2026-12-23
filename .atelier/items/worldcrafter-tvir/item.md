---
schema: atelier.item
schema_version: 3
id: worldcrafter-tvir
title: Give tests that start a child process 30 seconds, so a busy machine doesn't fail the check
status: building
mission: worldcrafter-ezlm
labels:
- enabler
priority: medium
blocked_by: []
implementers:
- mcp:a74d37f6-8309-493e-a9ef-de12e71d1607
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T05:49:58.333Z
---

## Goal

`bun run check` failed twice on master `6fa0f03e` with nothing wrong: `src/app/find-dialog.app.test.tsx` "native input after established and rapid focus" timed out at 5,027 ms. The worldcrafter-cphx reviewer saw the same in `src/editor/input-selection.test.ts`. Both tests start a child `bun` process. It takes about 0.5 s alone and passed three times alone, but with the machine's load average at 12 to 16 from other threads' checks it passed bun's default of 5 s. A failed check refuses every `atelier merge`.

Every test that starts a child process now gets `SPAWN_TIMEOUT_MS` (30 s) from `app/src/test/spawn.ts`: eight files, eleven tests. A hang in one of them is now reported after 30 s and not 5.

## Ready for review

- [x] The eight test files that call `Bun.spawn` or `Bun.spawnSync` pass together: 138 pass, 0 fail.
- [x] `bun run lint` passes. Ignoring whitespace the diff is 69 lines added and 22 removed, all a third argument to `test` and its import; the rest is Biome re-indenting the test bodies.

## Report

Trivial: only test time limits change. What this doesn't fix is the load itself. Any other test that needs more than 5 s under that load can still fail the check.

## Scope
