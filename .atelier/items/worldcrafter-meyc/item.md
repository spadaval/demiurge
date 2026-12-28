---
schema: atelier.item
schema_version: 3
id: worldcrafter-meyc
title: Add deterministic pacing oscilloscope and explicit-patch counterfactual evaluator
status: changes_requested
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by:
- worldcrafter-zdud
- worldcrafter-dgiq
implementers:
- thread:delegated-task:command%3Amcp%3A715dcf4e-6fad-45a4-8067-5f1be8b4504e%3Adelegate-task%3A433533c7-33a6-4e71-a6c1-5e433be4b7e3
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T06:56:59.637Z
---

## Goal

Provide the deterministic structural pacing signals (needed by the Narrative Director's board and Continuity) and an explicit-patch counterfactual evaluator ("if I apply this hypothetical edit, what invariants, custom rules, canon anchors, and disclosures change?") without mutating stored data or closing `worldcrafter-9vtb`.

See [decisions.md](../../missions/worldcrafter-whvh/decisions.md) Fork 4, [architecture.md](../../missions/worldcrafter-whvh/architecture.md) §7, and [design.md](../../missions/worldcrafter-whvh/design.md) §2.

Owes mission criterion 8:
- Build pure synchronous `app/src/story/pacing.ts` (zero LLM calls):
  - Computes per-scene structural delta counts (state changes, `Count` moves, `DriveTurn`s, `Knowledge` boundaries, `Relationship`/`Membership` changes, `reveals`/`implies`, `ReaderQuestion` opens/answers) over `worldStateAt`, `sceneWorldContext`, and `effectiveSceneLinks`.
  - Reports `zeroDeltaStretches`, `overduePlants`, `staleQuestions`, and `threadGaps` as neutral diagnostic signals (never scalar fitness scores).
- Build `app/src/story/counterfactual.ts` with clean sync/async separation:
  - Pure synchronous `evaluateStoryDiff(before, after)` reporting `addedContradictions`, `resolvedContradictions`, `affectedCanonAnchors`, `shiftedDisclosures`, and `pacingDelta`.
  - Async `evaluateCounterfactual(story, patch, { sandbox? })` applying an explicit hypothetical `WriteArgs` / `StoryCommand[]` patch to an in-memory clone (never touching `StorageAdapter`), running `evaluateStoryDiff`, and optionally running enabled `StoryRule`s via `runWorldRules` while explicitly separating `ruleErrors` and `skippedRules` from `resolvedRuleFindings` (a timed-out or errored rule is never reported as resolved!).
  - Clearly distinguishes choosing an `OpenQuestion` candidate answer (which records the decision/history) from applying an explicit hypothetical patch (which changes world state). Leaves `worldcrafter-9vtb` (proposing downstream repairs) open for Sumeet.
- Expose pacing + explicit-patch counterfactual helpers to Co-author `check` / `run` within the `<= 16,500` char mission ceiling. (Lead, 2026-12-28: the **Pacing** fold in Continuity and its `shots.ts` fixture moved to `worldcrafter-oblq`, which owns every change to that page; see `notes.md`. Return the signals in a shape a page can list with scene links.)

## Ready for review

- [x] `app/src/story/pacing.ts` deterministically computes per-scene deltas, `zeroDeltaStretches`, `overduePlants`, `staleQuestions`, and `threadGaps` over typed beats and scenes, verified by unit tests.
- [x] `app/src/story/counterfactual.ts` separates pure synchronous `evaluateStoryDiff` from async `evaluateCounterfactual`, applies explicit hypothetical patches strictly in memory without touching storage, reports exact diffs for built-in contradictions, custom TS rule findings, `affectedCanonAnchors`, `shiftedDisclosures`, and `pacingDelta`, and explicitly reports `ruleErrors` / `skippedRules` separately from `resolvedRuleFindings` (tested with a timing-out/throwing rule).
- [x] Co-author tools expose pacing and counterfactual queries with `eval-coauthor.ts --measure-only <= 16,500` chars; `worldcrafter-9vtb` remains untouched.
- [x] `cd app && bun run check` and `cd app && bun run build` pass.

## Scope

In: `pacing.ts`, `counterfactual.ts`, Co-author query/script integration, and unit tests.
Out: Standalone `OpenQuestion` candidate-preview UI or downstream-repair automation (`worldcrafter-9vtb`), the Continuity Pacing fold (`worldcrafter-oblq`), LLM actor simulation (`worldcrafter-cwqk`), and Simulation UI (`worldcrafter-0tvf`).

## Report

The co-author can now ask what an edit would break or fix before making it, and how the story is paced. Neither saves anything. No page shows either yet; the Continuity fold is `worldcrafter-oblq`.

### Known limits

- A reader question meant to stay unanswered can still be listed as stale. An open question can be marked left open on purpose, a reader question can't, and that would need a stored field.
- "Resolved" can mean the records the problem was about are gone. The line the co-author reads says so: "It would fix, or take away with what it was about".
- An event shown in two scenes counts as a change in both, and revealing the same thing twice counts twice.
- `shiftedDisclosures` lists the record a scene names, not what follows from it. Revealing a piece of knowledge doesn't also list its subject.
- Two findings of one rule that name no records are told apart by their words only. A rule that answers differently each run shows differences the edit didn't cause.
- The sandbox in these tests is an in-process one, with timeouts and failed starts faked. `check:script` tries the real sandbox in Chrome for scripts and rules, but not through `suppose`.
- On 200 scenes with ten typed beats each, `evaluateStoryDiff` takes about 60 ms, more than the few tens asked for. A page that calls it on every key would feel it.

### What it returns

- `analyzePacing(story)`: `scenes`, each with its `changes` (kind, beat if any, records) and `counts`; and `zeroDeltaStretches`, `overduePlants`, `staleQuestions`, `threadGaps`. Every signal has the same shape for a page to list: `{kind, about, scenes, quiet, message}`, with `scenes` as refs to link.
- `evaluateStoryDiff(before, after)`: `addedContradictions`, `resolvedContradictions`, `affectedCanonAnchors`, `shiftedDisclosures`, `pacingDelta`, `decisions`.
- `evaluateCounterfactual(story, patch, {sandbox?})`: all of that, with `addedRuleFindings`, `resolvedRuleFindings`, `changedRuleFindings`, `ruleErrors` (each with its side), `skippedRules` (each with why) and the `commands` the patch came to. A patch that can't be applied is an `err` with every mistake.

### How each signal behaves on a sparse story

- **Quiet stretch**: three or more scenes in a row that link something and turn nothing, only where more than half the linked scenes turn something. A scene with no links is a sketch and never counts.
- **Unpaid set-up**: five or more scenes without being named, and over twice the story's median wait. Nothing until the story has paid something off.
- **Unanswered question**: the same, against the questions the story has answered. Nothing until it has answered one.
- **Thread gap**: a drive or story-wide Etude in three or more scenes, with a gap of five or more that is over twice its usual one.

An empty world, the lighthouse and a 40-scene fixture get no signal. The demo story gets one, and it is true: the door key is set up in one scene and never named again.

### The six points

1. **Nothing is written.** `counterfactual.test.ts`: "the story given is deeply unchanged, and may be frozen", "a world in storage sees no call at all". `co-author-tools.test.ts`: "an edit is weighed as write takes it, and saves nothing". `runner.test.ts`: "weighs an edit and the pacing for the model, and changes nothing" (stub model).
2. **Signals, not scores.** `pacing.test.ts`: "a sparse but sound story gets no signals".
3. **A rule that didn't run is never called fixed.** "one that fails before/after the edit … is an error, never resolved or added" (timeout, throw, malformed answer), "a rule that throws only on the edited world isn't fixed by it", "one that never started is skipped by name", "without a sandbox they are skipped, and the rest still answers", "turning a rule off or rewriting it resolves nothing".
4. **Timing**, from `bun scripts/measure-diff.ts` (median, slowest):

| Story | `analyzePacing` | diff, scene moved | diff, event moved |
| --- | --- | --- | --- |
| Demo (8 scenes, 9 events) | 0.2, 1.1 ms | 0.5, 1.1 ms | 0.4, 1.5 ms |
| 200 scenes, 2,000 beats, 300 events | 18.2, 30.2 ms | 58.1, 73.9 ms | 64.0, 68.7 ms |

   Of the 60 ms, about 35 are `storyContradictions` on the two sides. It was 215 ms until story order was computed once per story instead of once per count (`counts.ts`).
5. **Budget.** 14,593 to 14,907 characters of a ceiling of 16,500, so 314 of the 700 allowed: `suppose` 146, `pacing` 125, one sentence in `check`'s description 43. I raised the two test limits from 14,700 to 15,000 on purpose (`prompt.test.ts`, `eval-coauthor.test.ts`).
6. **`worldcrafter-9vtb` is untouched.** No repair is proposed. "answering a question is a decision, and fixes nothing": choosing a candidate is listed under `decisions`, never as resolved.

### Worked example

The lighthouse fixture, with the wreck marked `canon` and the starter rule "Canon needs" on. Every line is the output.

Making the tide a cause of the storm:

```
It would break:
- "The storm" happens before "The spring tide", which is recorded as its cause.
```

Taking that cause away again:

```
It would fix, or take away with what it was about:
- "The storm" happens before "The spring tide", which is recorded as its cause.
```

Setting up the lamp a scene later, and removing the storm as the wreck's cause:

```
Fixed events (canon) it touches:
- event:wreck ("The wreck"): its causes or effects change: event:storm ("The storm")

What the reader is told would move:
- object:lamp ("The lamp") (plants): from scene:arrival ("Arrival") to scene:storm-night ("The night the light failed")
```

It then lists the two scenes whose counts change. The first edit without a sandbox gives the same contradiction, then:

```
Nothing is known of what these rules would find:
- rule:needs ("Canon needs"): not executed outside browser sandbox
```

### What the plan missed

- `write` can't remove a record, so `suppose` also takes `remove`, a list of refs.
- An Etude can't be a `Ref`, so a signal's `about` can also be a `WorldTarget`.
- `event-changes.ts` already listed what an event turns. Pacing uses it, through a new `allEventChanges`.
- The co-author was given a rules service, not a sandbox. The service now exposes its `sandbox`.
- `unusedSetUps` didn't say where a set-up was, and count problems had no kind. Both do now.
- No fixture had 200 scenes with ten typed beats, so I added `longTypedStory`.
- `changedRuleFindings` and `decisions` are additions. The first keeps a rename from reading as one finding fixed and another broken.

### Checks

- `bun run check` passes: 6872 pass, 1 skip, 0 fail. `bun run build` passes: "✓ built in 1.92s".
- `bun run check:co-author` and `bun run check:script` both end with `PASS`.
- The first `bun run check` failed two tests in `eval-continuity.test.ts`, with `EDQUOT`: they install packages in `/tmp`, whose per-user quota other sessions' files had filled. The passing run had `TMPDIR` on the real disk and the same code. `/tmp` is still nearly full on `buildbot`, so the next full check there may need the same.
