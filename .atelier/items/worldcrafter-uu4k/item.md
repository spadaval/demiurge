---
schema: atelier.item
schema_version: 3
id: worldcrafter-uu4k
title: The inline-actions test presses Escape before any text streams, so under load the empty plate is discarded and the test times out
status: building
mission: null
labels:
- enabler
- tests
priority: medium
blocked_by: []
implementers:
- mcp:launch:63dce6f2ddc443f4b8a9990c45cc3465bc092a829b375e73ac37e42be158f814
ready: null
trivial: 'One wait condition in one test, no app code: it now waits for the streamed text before pressing Escape, as the test below it does. Reproduced the timeout under load (4 of 6 failed) and the fix (6 of 6 pass).'
caused_by: worldcrafter-fhxl
created_at: 2026-12-06T19:23:46.727757638Z
---

## Goal

`bun run check` fails now and then on `master`, which fails an item's merge check for no fault of its own. The test "the inline actions show once the caret rests in the focused text, and hide while it generates" in `app/src/app/generate.app.test.tsx` (from `worldcrafter-fhxl`) presses Escape as soon as the AI plate exists. On a busy machine the plate exists before any text has streamed, the generation stops with nothing to keep, the app discards the empty plate ("Stopped. No text was kept."), and the test waits for a plate that reads `ready` until it times out.

The app is right; the test raced. Make it wait for the streamed text before stopping, as the next test in the file already does.

## Done when

- [x] The test waits for the streamed text before pressing Escape.
- [x] Under CPU load that failed the old test in 4 of 6 runs, the new one passes 6 of 6.
- [x] `cd app && bun run check` passes.

## Scope

In: that one test. Out: the app's behaviour when a generation is stopped before any text arrives, which is as intended.

## Report

The mission lead wrote this while leading `worldcrafter-ux8o` and `worldcrafter-ejbb`, after `worldcrafter-v21q`'s implementer reported a test that timed out in some full runs.

- Reproduced on `master`: one full `bun run check` failed with "timed out waiting for the stop".
- Cause found by logging the plate before and after Escape under load (14 busy loops beside the test): before, one plate with no text and status `generating`; after, no plate and the notice "Stopped. No text was kept." The old test failed 4 of 6 such runs.
- The change replaces the wait for the plate with a wait for the plate's full streamed text, the same wait the "shortcuts" test below it uses. With it the test passed 6 of 6 runs under the same load, and the whole file passed.
- No other test in `app/src/app` waits only for the plate before stopping.

Merged with `--trivial`: the diff is one wait condition in one test, and it changes no app code.
