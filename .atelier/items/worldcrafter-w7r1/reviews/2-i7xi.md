---
schema: atelier.review
schema_version: 3
round: 2
commit: bd2e0405c0193454721904b985756aaa8702a720
reviewers:
- thread:delegated-task:command%3Amcp%3Afebc29c8-42ca-4526-8af5-fd2805c00a15%3Adelegate-task%3A8ff3755e-364d-4172-8101-aac0820ccfe5
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-16T01:56:37.069Z
---

## Summary

Reviewed the changes since round 1 in `8cca17a52e6dc1d7091100c49c281de0b1ac82ef`, the current passage controller and editor hooks, save-time sidecar collection, the independent alternative editor, and the new regression coverage. The five original reproductions are addressed. Paragraph structure changes still break branch scopes, and a selection crossing beat boundaries silently changes the outline, so this needs another implementation pass.

Independently ran `bun run check` in `app`: typecheck and Biome passed, followed by 2,076 passing tests across 110 files. `git diff --check master...bd2e0405c0193454721904b985756aaa8702a720` passed. Four additional temporary Bun probes using the real document session, passage controller and memory storage failed: split then undo a block alternative, merge a two-paragraph alternative, split before an inline alternative, and branch across two beats then restore Original. Removed the probe file after recording the results. These cases are absent from the passing suite.

This round concentrates on passage integrity and the reported fixes. I did not repeat the production build, browser/offline flows, live-provider checks or deployment, and make no new verification claim about them.

## Finding 1: Critical: branching a beat deletes prose between its anchored blocks
Recommendation: fix now
Was: 1-gkvq.1
Response: fixed in 8cca17a52e6dc1d7091100c49c281de0b1ac82ef
Now: fixed

Creation and switching now require the captured IDs to form the exact consecutive run being replaced. The regression covers a discontinuous beat and a later gap, including refusal before prose changes.

## Finding 2: Important: switching away from an edited Original discards the writer's edits
Recommendation: fix now
Was: 1-gkvq.2
Response: fixed in 8cca17a52e6dc1d7091100c49c281de0b1ac82ef
Now: fixed

Live edits to Original create an editable revision and preserve the frozen first reading. The block and inline regressions cover switching and reopening the saved revision.

## Finding 3: Important: creating an alternative copies an outdated reading
Recommendation: fix now
Was: 1-gkvq.3
Response: fixed in 8cca17a52e6dc1d7091100c49c281de0b1ac82ef
Now: fixed

The controller refreshes active readings from live prose, and copying uses the live block or inline run. The separate editor preserves its draft and prevents a stale save when that reading changes underneath it.

## Finding 4: Important: undoing an active alternative edit breaks subsequent restore
Recommendation: fix now
Was: 1-gkvq.4
Response: fixed in 8cca17a52e6dc1d7091100c49c281de0b1ac82ef
Now: fixed

Active-version updates now use the same tagged switch operation as version selection. The block and inline regressions verify the reading, label and scope after undo and redo, followed by successful restore and switching.

## Finding 5: Important: an edited inline branch can restore into unrelated text
Recommendation: fix now
Was: 1-gkvq.5
Response: fixed in 8cca17a52e6dc1d7091100c49c281de0b1ac82ef
Now: fixed

Inline offsets follow text insertions and removals, and resolution requires text and surrounding context at those exact offsets. It no longer searches for another matching word. The regressions cover replacement at either paragraph boundary, repeated text, immediate saving and reopening.

## Finding 6: Important: Enter, Backspace and undo can make saved alternatives unrestorable

Recommendation: fix now

Normal paragraph editing leaves branch scopes pointing at the wrong structure. `onBlockSplit` only appends IDs to block scopes (`app/src/app/passages-controller.ts:769`); there is no corresponding update when a paragraph merges or that split is undone. The new exact-run check consequently rejects a passage whose text is still present. Inline branches are skipped by that callback, and their new tracking hook handles only `insert_text` and `remove_text` (`app/src/editor/passage-plugin.ts:159`), so they do not follow their selection into a split paragraph either.

Reproduced three cases independently:

- Branch `First beat today.` to `Other beat today.`, press Enter after `Other`, then undo once. The manuscript correctly returns to `Other beat today.`, but `restoreOriginal` fails with `anchor_not_found` because the scope still includes the removed second block ID.
- Create a block alternative containing `Other` and `reading` as two paragraphs, then press Backspace at the start of the second. The live text is `Otherreading`, but restoring Original fails because the scope retains the merged-away ID.
- In `First beat today.`, branch `beat` to `scene`, then press Enter immediately before `scene`. The selected passage moves intact to the second paragraph, but restoring Original fails because its inline scope still describes the first paragraph.

Track scopes through paragraph splits and merges and their inverse history operations, including moving an intact inline range into the new paragraph. Keep the exact-run safety check. Add regressions for these editing paths, saving/reopening and undo/redo so ordinary structure edits do not strand the saved readings or leave the active version stale.

## Finding 7: Important: branching across beats silently assigns the whole passage to the first beat

Recommendation: fix now

`applyBlockSwitch` takes the first non-null beat anchor in the selected run (`app/src/app/passages-controller.ts:1272`) and assigns it to every inserted block (`:1325`). A writer can select consecutive paragraphs belonging to different beats, and `branchBlocks` accepts them. Even the default copied alternative therefore removes the later paragraph from its beat. Restoring Original overwrites its original block's anchor with the first beat as well, so this is a persistent outline change rather than a temporary view of another version.

Reproduced with paragraphs `p = First` and `second = Second`, anchored to beats One and Two respectively. Call `branchBlocks(["p", "second"])` with default options, then `restoreOriginal(branchId)`. Both succeed and restore both texts, but `anchors.second` equals One's ID; Two has lost its only paragraph.

Preserve the passage's per-block beat assignments across switching and Original restoration, or refuse a passage crossing incompatible beat assignments before any mutation. Include the anchored/unanchored mixture as well as two distinct beats, and verify the outline after restore, undo and reopening.
