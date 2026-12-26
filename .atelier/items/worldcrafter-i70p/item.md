---
schema: atelier.item
schema_version: 3
id: worldcrafter-i70p
title: Say when the build is missing instead of timing out in the headless-Chrome checks
status: open
mission: null
labels: []
priority: low
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-22T22:56:07.941Z
---

## Goal

A headless-Chrome check run without a build says so at once. On 2026-12-22, `bun run check:story-trees` with no `app/dist/` failed with "timed out waiting for the app" after ten seconds, and nothing said to run `bun run build` first. `serveApp` in `app/scripts/chrome.ts` still answers "Not found" for every file then.

The other half of this item, stopping Chrome and deleting its profile after a failure, was done by 664d6c73.

## Done when

- [ ] A check that uses `serveApp` with no `app/dist/index.html` fails at once and says to run `bun run build`.
- [ ] `cd app && bun run check` passes.

## Scope

In: `app/scripts/chrome.ts`. Out: the trials themselves.
