---
schema: atelier.review
schema_version: 3
round: 3
commit: e2a44df41f0f9fb7e3e5fd75918e64d8e7c29ab6
reviewers:
- thread:delegated-task:command%3Amcp%3Afebc29c8-42ca-4526-8af5-fd2805c00a15%3Adelegate-task%3Aa19335ee-31ca-4674-9fc6-57b25ca1586a
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-16T02:04:16.175Z
---

## Summary

Reviewed `7a411337743dd6a9bd95e0d9eacdea4e882cf2f3`, the paragraph-operation hooks, branch-scope transforms, saved-reading anchor selection, and the 17 new regressions against `e2a44df41f0f9fb7e3e5fd75918e64d8e7c29ab6`. The reported Enter, Backspace and undo cases are addressed. Beat assignments still depend on the current paragraph count rather than the saved reading, and ordinary rich-text paste can strand inline alternatives.

Independently ran `bun run check` in `app`: typecheck and Biome passed, followed by 2,093 passing tests across 110 files. `git diff --check master...e2a44df41f0f9fb7e3e5fd75918e64d8e7c29ab6` passed. Ran six additional temporary Bun probes against real document sessions, the passage controller and memory storage. Two nested/overlapping restore sequences passed; four probes failed, covering the two findings below. Removed the temporary test file after recording the results. These cases are absent from the passing suite.

This round concentrates on passage integrity and the latest fixes. I did not repeat the production build, browser/offline flows, live-provider checks or deployment, and make no new verification claim about them.

## Finding 1: Important: Enter, Backspace and undo can make saved alternatives unrestorable

Recommendation: fix now
Was: 2-i7xi.6
Response: fixed in 7a411337743dd6a9bd95e0d9eacdea4e882cf2f3
Now: fixed

Block scopes now follow top-level splits, merges and ID changes, including their history inverses. Intact inline selections move to the correct paragraph and offset. The new regressions cover the reported operations, undo/redo and reopening. The outside-join check also refuses replacement instead of consuming a neighbour's text.

## Finding 2: Important: branching across beats silently assigns the whole passage to the first beat

Recommendation: fix now
Was: 2-i7xi.7
Response: fixed in 7a411337743dd6a9bd95e0d9eacdea4e882cf2f3
Now: kept

The original copy-and-restore case passes, but `applyBlockSwitch` uses a target reading's saved paragraph anchors only when its paragraph count differs from the live count (`app/src/app/passages-controller.ts:1395`). Equal counts do not establish that the beat assignments still correspond. In addition, a new inactive reading validates its mapping at creation but does not retain that mapping for its fresh paragraph IDs (`:1712`, `:1851`).

Reproduced two remaining failures with `a = First paragraph.` assigned to One and `b = Second paragraph.` assigned to Two:

- Create the default active copy of both paragraphs. Press Enter after `First` in the first paragraph, then Backspace at the start of the original second paragraph to join it to the new middle paragraph. The alternative again has two paragraphs, both assigned to One. Save and reopen, then restore Original. It restores both original texts and IDs, but `anchors.b` is now One; Two has lost its paragraph. This is the same silent outline corruption as the carried finding.
- Create the copied alternative with `activate: false`, then split the first paragraph of the current reading. Switching to the kept two-paragraph alternative now returns `invalid_order` about mixed beat assignments. Its mapping was known when it was kept, but only the current three-paragraph mapping remains available.

Retain each saved reading's known per-paragraph assignments when it is created, including readings that have never been activated, and use that mapping when restoring it regardless of the current paragraph count. Keep the ambiguity check for a genuinely new replacement whose mapping is unknown. Add regressions for both sequences, including reopening and undo/redo.

## Finding 3: Important: rich-text paste makes an inline alternative unrestorable

Recommendation: fix now

Pasting formatted text uses node insertions in addition to text operations. The tracking hook only reports `insert_text` and `remove_text` (`app/src/editor/passage-plugin.ts:171`); the new boundary hooks cover top-level paragraph splits and merges, not inline node insertion/removal. The inline branch's offsets, context and active reading therefore stop describing the actual passage after a normal paste.

Reproduced using the editor's real `insertData` path and a `DataTransfer` containing `text/html = <strong>pasted</strong>` and `text/plain = pasted`. Start with `First paragraph.`, branch offsets 6..15 (`paragraph`) to `reading`, then either paste at offset zero, before the passage, or select offsets 6..13 (`reading`) and paste over them. Save and reopen. `restoreOriginal` returns `anchor_not_found: Could not identify the original selection in its paragraph. No text was replaced.` in both cases. The alternative remains visible but its saved Original cannot be restored. Even pasting outside the branched word breaks it.

Track inline ranges and their active contents through the actual fragment/node paste operations, including inverse history operations, while retaining exact identity checks. Add coverage for formatted paste before and over a reading, then restoration, return to the pasted reading, and persistence/reopen.
