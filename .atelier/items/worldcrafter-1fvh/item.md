---
schema: atelier.item
schema_version: 3
id: worldcrafter-1fvh
title: Stop bun run check failing when several threads run it at once
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T06:12:39.487Z
---

## Goal

`bun run check` is the merge check, and on 2026-12-23 it failed three times in four runs on trees with nothing wrong, because other threads were running it too. The machine has 12 cores and the load average stood between 12 and 26. A run that takes 270 seconds alone took 476.

Seen so far:

- Tests that start a child process passed bun's default limit of 5 seconds. worldcrafter-tvir gave those eleven tests 30 seconds.
- `src/agent/runner.test.ts`, "cancelling > drops the model call in flight": it sleeps 5 ms and expects the stream to have delivered a delta by then. It should wait for the delta, not for time.
- A second test failed in the same run and its name was lost from the output kept.

Some threads already run `bun test --timeout 20000` by hand, which hides the same problem one run at a time.

## Ready for review

- [ ] The tests that wait for time where they mean an event are found and wait for the event. `runner.test.ts` is one; the search covers `Bun.sleep` and `setTimeout` in test files.
- [ ] Either checks from different checkouts of this repository no longer run at once (a lock around `check`, with a message saying what it waits for), or the Report says why that is worse than the failures.
- [ ] `bun run check` passes five times in a row while a second copy runs in another checkout.

## Scope

In: test files, `app/package.json` scripts and `.atelier/config.toml`'s merge check. Out: making the suite faster.
