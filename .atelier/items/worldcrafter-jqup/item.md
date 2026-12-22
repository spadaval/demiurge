---
schema: atelier.item
schema_version: 3
id: worldcrafter-jqup
title: Give the type check a 3 GB heap so merges stop running out of memory
status: building
mission: worldcrafter-n5hu
labels: []
priority: medium
blocked_by: []
implementers:
- mcp:launch:fdf08aafb67e482a528cd54a239e6a7ad281e93f61bdf973ea1d06af6478bc2e
ready: null
trivial: null
caused_by: null
created_at: 2026-12-22T21:33:49.784Z
---

## Goal

`atelier merge` can run `bun run check` again. On master the type check already uses 1,585 MB of heap (`tsc --noEmit --extendedDiagnostics`), and Node's default limit on this machine is about 1,540 to 1,710 MB. worldcrafter-zni2 added enough types that `tsc` aborted with "JavaScript heap out of memory" in both merge attempts, though nothing in its code is wrong.

The `check` and `build` scripts in `app/package.json` now give `tsc` a 3,072 MB heap, which fits under this machine's 4 GB process limit. The flag is set for `tsc` alone.

## Ready for review

- [x] `cd app && bun run check` passes with the flag on this branch.
- [x] The same change lets the merged tree of worldcrafter-zni2 pass its type check.

## Report

The lead made this as a trivial change: two scripts gain `NODE_OPTIONS=--max-old-space-size=3072` in front of `tsc --noEmit`. It hides nothing, but it does not shrink the type check either. Memory use grows with the code, so if it nears 3 GB the fix is to find what makes the types so large, not to raise the number again.

## Scope
