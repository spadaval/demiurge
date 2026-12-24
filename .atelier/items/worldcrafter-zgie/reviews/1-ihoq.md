---
schema: atelier.review
schema_version: 3
round: 1
commit: 5f1226a1e1711771ffe006569aaf34c3d1291040
reviewers:
- thread:delegated-task:command%3Amcp%3A8cdc4427-5b6b-4b61-9f24-fcd20f0f6d44%3Adelegate-task%3A139541ab-de35-40a7-8794-e2449d344335
model: claude-opus-5-6
verdict: conditional
created_at: 2026-12-24T05:27:59.466Z
---

## Summary

One loss blocks the merge, and it is a regression: when two devices each type in the same paragraph and then delete it, one device's text disappears, even from its own log. The fix is about four lines and I tried it. Everything else on the lead's list of blocking faults holds.

- **Complexity: high.** It rewrites the merge rule and changes what the server and the device store.
- **Value: high.** worldcrafter-avfl turns sync on with this rule.
- **Risk: medium.** A fault here loses text silently, but nothing in the app calls sync yet.

**The loosened checks.** I read each change in `trial-checks.ts` against decision 16 and found none that hides a loss by itself. I removed the two new exemptions in `checkMeaning` and ran 600 seeds with deletions: nothing failed. The runs do miss finding 1, for the reason in finding 2.

**Deletions in `merge.ts`.** `withBranch` and `survives` do what the Report says. Merging a record that both devices deleted is right too, but it is done only for whole records, which is finding 1.

**Undoing a sent deletion.** The deleter's text can be found. If the other device hadn't seen it, it is listed. If the other device had seen it and typed over it, it is in the log only, as with any edit.

**The named tests.** Those for `3-0mi6.4`, `.5` and `.6` exist on memory and IndexedDB. I broke the rule for each in turn: letting the intermediate state decide fails the tests for `.4`, not listing the deleted text fails those for `.5`, and turning `withBranch` off fails those for `.6`.

**Readers outside sync.** Deleted records are only in the `syncRecords` store, which only `app/src/sync/` reads. The dump, the version state, history and the lists don't have them, and a new device puts only the live ones in its world. I checked history, undo, Trash and the world chooser by reading, not in a browser.

**The upgrade.** The version 15 test starts from a real version 14 world and compares every store. `app/wrangler.jsonc` is unchanged.

**By hand.** I tried about 20 sequences on memory and IndexedDB: lost pushes and answers, both devices restoring, dismissing against taking, and deletions of different sizes meeting. Only finding 1 lost a text, and the devices always agreed.

**Runs.** `bun run check`: 5,572 pass, 0 fail. `trial-sweep.ts`: 5,400 seeds on the rule, memory and IndexedDB, 0 failed, and 3 had a dismissed conflict return.

Not checked: real D1, a real browser and open editors.

## Finding 1: Critical: Text typed in a paragraph that both devices then delete is lost, even from the log

Recommendation: fix now

This breaks the second Done when line (the same holds for a part of a record) and decision 16, which says that if both had written in what both deleted, both texts can be found.

To reproduce, on memory or IndexedDB with the helpers of `stored.test.ts`:

1. A types "A" in `b1`, deletes the paragraph and syncs.
2. B, not having heard, types "B" in `b1`, deletes the paragraph and syncs.
3. B undoes its deletion.

"A" is in place and nothing is listed. "B" is nowhere, and B's own log no longer has it either, because the entry that typed it was rewritten. On `2822b83a` the same steps put "B" back, and it stayed in the log.

The same happens to a beat, an alternative, and an alternative whose passage both deleted. If a third device kept the paragraph, only "A" is listed. When both delete the whole document, "B" is listed as it should be.

The cause is in `merge.ts`. `mergeRecord` still merges a record that both deleted, so the clash is found. `mergeBlocks`, `mergeItems` and `mergeBranches` skip an item that is gone on both sides, so `mergeText` never lists this device's text.

**Condition for merging.** List this device's text for an item both deleted, as is done for a record. This worked, at the end of `mergeParts` before its `return`:

```ts
for (const part of views.local.said.keys())
  if (isItem(part) && ![into, theirs, views.end.parts].some((is) => is.has(part)))
    mergeText({ ...views, into: new Map() }, [part]);
```

With it, "B" is listed in all five cases on both storages, the 311 tests in `src/sync/combine` pass, and 4,900 of the seeds above still have 0 failures. Add named tests on memory and IndexedDB for a paragraph, a beat, an alternative and a passage, and for the third device. Then run `bun run check` and one short sweep. Another way to do it is fine if those tests pass.

## Finding 2: Useful: The random runs can't see a text lost from a deleted paragraph, beat or alternative

Recommendation: defer
Dropped by mcp:a74d37f6-8309-493e-a9ef-de12e71d1607: A Done when line of worldcrafter-aw8b

`follow` in `trial-checks.ts` notes a text deleted with its paragraph as written over (`how: "over"`), and `checkPuts` takes that as its end. An undo that brings back another text in its place isn't noticed either, so finding 1 passes every run. A check that undoing a deletion leaves the deleted text in place or listed would catch it. This was so before this item.

## Finding 3: Useful: Undoing "take this text" leaves the taken text neither in place nor listed

Recommendation: defer
Dropped by mcp:a74d37f6-8309-493e-a9ef-de12e71d1607: A Done when line of worldcrafter-avfl

B takes A's listed text and then undoes that. B's text is back, and A's is marked `taken`, so it is no longer offered and is only in the log. `2822b83a` did the same, because undo leaves conflict records alone. It matters once worldcrafter-avfl gives writers the button.
