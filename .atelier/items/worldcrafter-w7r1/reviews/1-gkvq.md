---
schema: atelier.review
schema_version: 3
round: 1
commit: 79829e2084c791918b24071498c55655dfb08b0f
reviewers:
- thread:delegated-task:command%3Amcp%3Afebc29c8-42ca-4526-8af5-fd2805c00a15%3Adelegate-task%3A64271d5c-a249-4c19-ba05-6f20d1b2e029
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-16T01:45:53.568Z
---

## Summary

Complexity: high. This adds passage sidecars and history integration, citations, model roles, Pi bookkeeping, a service worker and an OAuth inference server across 61 files.

Value: high. Offline writing, alternate readings and grounded model requests directly serve the item's goal.

Risk of merging it: high. Normal passage editing and switching can silently remove prose or replace the wrong text.

Reviewed `master...79829e2084c791918b24071498c55655dfb08b0f`, focusing on passage persistence, switching and undo; citation storage and passage navigation; World context assembly and input limits; profile selection; Pi's query/proposal boundary; and the shell cache and local subscription server. The breadth serves the stated outcome, but the passage integrity failures below must be fixed before merge.

Independently ran `bun run check` in `app`: typecheck and Biome passed, followed by 2,059 passing tests across 110 files. `git diff --check` also passed. Then ran six temporary Bun probes using the real in-memory storage, document sessions and passage controller. All six failed their preservation/restore assertions, covering the five findings below. Removed the temporary probe file after recording the results. These are gaps in the passing suite, not failures already reported by a project check.

The implementation's provider/deployment limits are clearly stated. I did not use a live provider, redeploy, independently rebuild the production bundle, or repeat the browser flow; the offline/cache assessment here is a code review, with the existing suite covering storage round trips and the scripted transports.

## Finding 1: Critical: branching a beat deletes prose between its anchored blocks

Recommendation: fix now

The Done when line "A scene or Wiki writer can keep and restore alternate passages, work with an expandable beat outline, and keep citations" fails when a beat's anchored paragraphs have an unanchored paragraph between them. `branchBeat` passes only anchored IDs to `branchBlocks`, whose Original contains only those matching blocks. `applyBlockSwitch` instead replaces every block from the first matching index through the last (`app/src/app/passages-controller.ts:1013`, `:1048`). The intervening prose is removed and is absent from Original as well.

Reproduced with three paragraphs `a`, `b`, `c`: create a beat anchored to `a` and `c`, call `branchBeat(beat.id)` with the default copied alternative, then `restoreOriginal(branchId)`. Both operations succeed, but the resulting prose contains only `a` and `c`; `b` is gone. This also applies to a branch whose blocks become separated by later edits.

Make the captured scope and replacement scope agree. Preserve intervening prose, or refuse a noncontiguous operation before changing the document. Protect both branch creation and later switching with a regression test.

## Finding 2: Important: switching away from an edited Original discards the writer's edits

Recommendation: fix now

The main manuscript remains editable while Original is active, but both block and inline switches explicitly skip snapshotting an original version (`app/src/app/passages-controller.ts:1037`, `:1200`). Changes made to that active reading therefore disappear from the manuscript and every saved version when the writer switches.

Reproduced by calling `branchBlocks(["a"], { text: "Alternative.", activate: false })`, appending ` Added revision.` to paragraph `a` in the main editor, switching to the alternative and restoring Original. Every command succeeds, but the revision is absent. The default "Keep as alternative" writing workflow creates exactly this situation because it leaves Original active.

Preserve diverged live prose before switching, for example as another editable version, while retaining the intentionally immutable Original. A version switch must not silently throw away text the writer typed in the manuscript.

## Finding 3: Important: creating an alternative copies an outdated reading

Recommendation: fix now

`addAlternative` initializes a new version from `baseVersion.blocks` or `baseVersion.inlines`, without first reading the active manuscript (`app/src/app/passages-controller.ts:1365`, `:1404`). Those sidecar values are refreshed only when switching away, so "+ Alternative" and branching the same passage again omit edits made directly in the manuscript. The separate alternative editor also initializes from those stored values.

Reproduced by activating a block alternative containing `Alternative.`, appending ` Added revision.` in the main editor, then calling `addAlternative(branchId)` with no replacement text. The new version contains only `Alternative.`. Activating it immediately produces the same stale result. The API that the "+ Alternative" button uses therefore forks an older reading than the one the writer sees.

Read the current scoped prose when copying or opening the active version for editing. Add coverage for direct manuscript edits followed by creating or editing a version, for both block and inline branches.

## Finding 4: Important: undoing an active alternative edit breaks subsequent restore

Recommendation: fix now

Saving an edit to the active block alternative replaces its nodes with fresh IDs and stores those IDs in `branch.scope`, but does not record a corresponding sidecar history transition (`app/src/app/passages-controller.ts:1831`, `:1855`). Undo restores the old prose and old IDs while the branch keeps pointing at the removed replacement IDs. The switch path correctly tags its history batch; this update path does not.

Reproduced with `branchBlocks(["a"], { text: "Alternative." })`, `updateAlternative(branchId, versionId, { text: "Edited alternative." })`, `session.editor.tf.undo()`, then `restoreOriginal(branchId)`. Restore returns `anchor_not_found: The branched blocks are no longer in the document.` The passage still exists, but its saved alternatives can no longer be selected.

Undo and redo must restore the version data and scope together with the prose, including edits that keep the same active version ID. Add a regression that saves an active alternative edit, undoes it, and successfully switches/restores before and after redo.

## Finding 5: Important: an edited inline branch can restore into unrelated text

Recommendation: fix now

`resolveInlineSpan` falls back to finding the stored active text anywhere in the paragraph and accepts a single remaining occurrence without checking that it is still the branched span (`app/src/app/passages-model.ts:500`, `:522`). If the writer edits the active span, an unrelated occurrence becomes the replacement target. If no occurrence remains, the context fallback requires both a prefix and suffix, so an edited span at a paragraph boundary instead becomes unrestorable (`:510`).

Reproduced with `First beat New.`: branch the first word to `New`, producing `New beat New.`; edit the first word to `Changed`; then restore Original. Restore succeeds but produces `Changed beat First.` It changes the unrelated final word and leaves the actual branch untouched. A second probe without another `New` returns `anchor_not_found` after the same edit at the paragraph start.

Track the inline span through editor operations and preserve edits inside it. Do not treat another matching word as proof of identity. Cover repeated words and edited spans at the start and end of paragraphs, including persistence/reopen.
