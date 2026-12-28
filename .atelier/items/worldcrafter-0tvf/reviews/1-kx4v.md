---
schema: atelier.review
schema_version: 3
round: 1
commit: dd0b35d4d5409b07f21b3957fa77093448984741
reviewers:
- thread:delegated-task:command%3Amcp%3Aa7e02961-c22a-4dc9-ac9d-5761438ba603%3Adelegate-task%3A6e00f17f-b707-44e9-9b3b-445464ebd251
model: null
verdict: changes
created_at: 2026-12-28T17:01:13.930Z
---

## Summary

Reviewed `master...dd0b35d4d5409b07f21b3957fa77093448984741` against the lead's notes in `.atelier/items/worldcrafter-0tvf/item.md`, `.atelier/missions/worldcrafter-whvh/notes.md`, `architecture.md` section 10, `docs/rebuild/simulation.md`, and `DESIGN.md`.

What was checked and how:
- **Code inspection:** Read all new and changed files (`app/src/app/simulations.ts`, `simulation-plan.ts`, `simulation-setup.ts`, `simulation-words.ts`, `simulation.tsx`, `simulation.css`, `app/src/agent/simulate.ts`, `app/src/undo/describe.ts`, `app/src/app/document-tools.tsx`, `next-scene.tsx`, `gloss.tsx`, `services.ts`, `work-guards.ts`, `objects.ts`, `document-history.ts`, `app/src/demo/model.ts`, `app/scripts/shots.ts`, `simulate-seed.ts`, `simulation-trial.ts`, and all new/updated tests).
- **Automated checks:** Ran `bun run check` (`tsc --noEmit`, `biome check` across 924 files, `bun test`: 7,124 pass, 1 skip, 0 fail), `bun run build`, `bun run check:simulation` (passed at both 3840px and 875px), and `bun scripts/eval-coauthor.ts --measure-only` (15,951 characters, unchanged).
- **Targeted empirical probes:** Ran standalone probe tests against the real app services and storage (in scratch, leaving the checkout clean) covering: async-aborting `fetch` on Stop; Regenerate Director with changing `retconSuggestions` at the same index; Regenerate Director across all rows of the Report's table (relinked, swapped beats, linked-to beat, actively edited beat, untouched beat, Write & revise `writingSlot` busy drafting a beat, and reused slug ID across takes); upstream retcon execution after the target record was deleted; unsaved prose typed in an open scene editor before and during a run; secret-field isolation across scene bar, reload, and Regenerate Director; and concurrent runs in two scenes.
- **Visual inspection:** Generated and visually inspected all 30 Simulate screenshots via `bun run shots --only simulate-*` across `4k` (including `simulate-closed`, `simulate-running`, `simulate-landed`, `simulate-sent`, `simulate-unplaced`, `simulate-upstream-changed`), `fold`, `fold-keyboard`, `fold-side`, and `fold-side-keyboard`. Zero horizontal or frame overflow, clear visual separation between the two fields, warning icons beside error text, 44px touch targets on Fold, sticky Run/Stop/Regenerate Director controls, and no explanatory interface subtitles. Verified `shots.ts` only tightened overflow checks without loosening any existing page.
- **Docs:** Checked `PRODUCT.md`, `DESIGN.md`, `docs/philosophy.md`, `docs/rebuild/simulation.md`, and `docs/rebuild/story-model.md`. All describe typed beats, the beat editor, world rules, pacing and what-if checks, and Simulate as built, with no leftover planned wording or Accept step.
- **Could not check:** No real model provider was called; all checks used the stub/demo models as instructed.

### Size and Verdict

- **Complexity:** high, because it introduces a multi-pass async UI controller with abort/departure guards, beat-preservation diffing across Regenerate Director takes, and counterfactual retcon application alongside `shots.ts` and browser trial coverage.
- **Value:** high, because mission outcome criterion 10 requires the Simulate UI and updated product/design docs.
- **Risk of merging it:** high right now, because pressing Stop against a real network request that aborts asynchronously permanently wedges the run in an unstoppable busy state, and Regenerate Director can display the previous run's check effects on a new upstream edit button.

The scope is well matched to the outcome (no Shrink or Reject finding), and the core architecture, layout, prompt isolation, single-change Undo, and docs are in strong shape. Two fix-now bugs need repair before merge.

## Finding 1: Important: Stop wedges Simulate in a running, unstoppable state when an aborted fetch settles asynchronously

Recommendation: fix now

In `app/src/app/simulations.ts` (`calling` at lines 228-246 and `run` at lines 440-446), every model call attaches `void reply.then(ended)`. When the writer presses **Stop**, `untilStopped` in `app/src/agent/simulate.ts` (lines 502-515) immediately resolves on the `abort` event, so `during`'s `finally` block deletes the `AbortController` from `aborts` and sets `running: null`.

When the underlying `fetch` settles asynchronously after `abort` (as real browser HTTP requests do, whereas the test stubs reject synchronously inside the `abort` listener before `untilStopped` resolves), `reply.then(ended)` runs after `during`'s `finally` and unconditionally executes:

```ts
const answered = (found(id)?.answered ?? 0) + 1;
update(id, {
  answered,
  running: answered < actorIds.length ? "players" : "director",
});
```

Reproduced with a probe test where one player's `fetch` rejects 25ms after `abort`: after Stop completes (`running: null`, `isBusy() === false`), 60ms later the run flips back to `running: "director"`, `simulations.isBusy()` becomes `true` permanently, the button turns back into **Stop** with no `AbortController` left in `aborts` (so clicking Stop does nothing), the status says "The Director is answering", Close disappears, another run cannot start on that scene, and leaving the world, switching worldlines, or closing the tab remain blocked until the page is reloaded.

Check `signal.aborted` (and that the run is still in `"players"` state) before updating `answered` and `running` in `ended`. Add a regression test where the aborted `fetch` rejects on a timer after `abort`.

## Finding 2: Important: Regenerate Director shows the previous run's check effects on a new upstream suggestion at the same index

Recommendation: fix now

In `app/src/app/simulation.tsx`, `Outcome` renders upstream suggestions with array index keys (`<li key={i}>`, lines 526-530), and `Suggestion` computes `editEffects(story, check.diff)` once on mount inside `useState(() => ...)` (lines 623-625).

When Run 1 returns an unpressed upstream suggestion at index 0 and the writer clicks **Regenerate Director**, React reuses the `<Suggestion>` component at index 0 for Run 2's new suggestion, keeping Run 1's `effects` state under Run 2's heading and **Make this change** button.

Reproduced in a probe test: Run 1 returned a `not_checked` suggestion at index 0 (`effects === null`), and Regenerate Director returned a checked suggestion at index 0 that replaced a scene's disclosed fact (`"Old secret."` no longer revealed, `"New truth."` newly revealed in `"One"`). After Regenerate Director, the new suggestion displayed `"Adds no problem, resolves none and moves nothing."` beside **Make this change** instead of its actual disclosure shifts. Likewise, if Run 1's index-0 suggestion was checked with diff A and Run 2's is checked with diff B, Run 2's button shows diff A's consequences.

This breaks the requirement that each retcon button accurately shows what its check says the edit will break, resolve, or move. Compute or cache effects per `RetconSuggestion` object (or give each suggestion a key tied to its identity) so new suggestions always render their own check results, and add a regression test covering Regenerate Director replacing an upstream suggestion.

## Finding 3: Useful: Regenerate Director replaces beats while Write & revise is actively drafting one

Recommendation: defer
Dropped by mcp:launch:082053e945cb760035cddc90ec128ed8eeb2aee0a3c8191b2808ba558886520f: Fixed in b7bb49dd, round 2 of worldcrafter-0tvf; respond refused it because it was not a fix-now finding

In `app/src/app/simulations.ts` (`inUse`, lines 272-277), protection during active text generation checks `generation.active(documentId).get() !== null || draftingSlot(documentWork, documentId).busy()` and returns `new Set(controller.state.get().beats.map(({ id }) => id))`. It does not check `writingSlot(documentWork, documentId).busy()` (the Write & revise panel's "Draft beat" job runs through `generation.tryText`, which leaves `generation.active(documentId)` null), nor does it protect beats that landed while `refreshBeats` was deferred during generation (`staleBeats` in `workspace.ts`).

Reproduced in a probe test: while `writingSlot` is busy drafting Beat A, pressing **Regenerate Director** deletes Beat A and replaces it with the new beat. Write & revise still keeps its generated draft copyable and prompts for another target without losing prose, so no writing is lost. Checking `writingSlot(documentWork, documentId).busy()` (and protecting all beats in `now` when any generation is busy on the document) would close this gap cleanly.

## Finding 4: Useful: sinceLanded can delete a writer-moved beat if a second take reused the same beat ID and text

Recommendation: defer
Dropped by mcp:launch:082053e945cb760035cddc90ec128ed8eeb2aee0a3c8191b2808ba558886520f: Fixed in b7bb49dd, round 2 of worldcrafter-0tvf; respond refused it because it was not a fix-now finding

In `app/src/app/simulation-plan.ts` (`sinceLanded`, lines 245-257), a beat is considered untouched if any earlier take in `takes` matches its text and order (`takes.some((take, i) => take.beats.get(beat.id) === said(beat) && !moved[i]?.has(beat.id))`).

Reproduced in a probe test: if Take 0 lands `[beat-a, beat-b]`, the writer edits `beat-a`, Regenerate Director (Take 1) replaces `beat-b` with `[new-beat, beat-b]` (reusing slug ID `beat-b` with the same fields), and the writer moves `beat-b` before `new-beat`, a second Regenerate Director checks `take0.order` (`[beat-a, beat-b]`), finds `beat-b` unmoved relative to `take0`, and deletes `beat-b` even though the writer just reordered it.

This requires two Regenerate Director passes where the second produces a verbatim identical beat with the same ID and the writer moves it only relative to another beat from the same pass, so it is deferred for the prototype.
