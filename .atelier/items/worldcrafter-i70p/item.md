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

`bun run check:story-trees` (`app/scripts/story-tree-trial.ts`, with `app/scripts/chrome.ts`) leaves nothing behind when it fails, and names the real problem when the app was never built.

Seen on master on 2026-12-22, after worldcrafter-l8bu merged:

- Run with no `app/dist/`, it failed with "timed out waiting for the app" after ten seconds. Nothing said to run `bun run build` first.
- That failed run left its headless Chrome running and its profile in `/tmp/demiurge-chrome-*`. `/tmp` is a 7.5 GB tmpfs with a quota, and the next commands failed with "Disk quota exceeded" until the Chrome was stopped and the profile deleted.

## Done when

- [ ] A run with no `app/dist/index.html` fails at once and says to run `bun run build`.
- [ ] A run that fails at any step stops its Chrome and deletes its profile directory. `check:first-prose` shares the helpers and does the same.
- [ ] `cd app && bun run check` passes.

## Scope

In: `app/scripts/chrome.ts`, `story-tree-trial.ts` and `first-prose.ts`. Out: the trials themselves.
