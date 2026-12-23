---
schema: atelier.item
schema_version: 3
id: worldcrafter-o9xv
title: Stop a browser trial's headless Chrome when the trial fails
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T07:24:43.172Z
---

## Goal

A browser trial that fails no longer leaves its headless Chrome running. On 2026-12-23 this machine held dozens of orphaned `demiurge-chrome` processes from failed trials, up to 70 minutes old. The load average reached 29, `bun run check` took over 500 seconds, and tests timed out in merge checks.

## Done when

- [ ] Every trial that uses `app/scripts/chrome.ts` stops its Chrome and removes its `/tmp/demiurge-chrome-*` directory when it passes, fails, throws or is interrupted. A test or scripted run shows no Chrome left after a trial that fails while opening its page.
- [ ] A trial that starts finds and stops Chromes of this app whose trial has exited, so a crash that skips cleanup doesn't build up.
- [ ] `cd app && bun run check` passes.

## Scope

In: `app/scripts/chrome.ts` and the trials that use it. Out: the trials' own checks.
