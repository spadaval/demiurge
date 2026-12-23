---
schema: atelier.review
schema_version: 3
round: 1
commit: a6b5bbfd6178c94b11f7218932594b787de4c7f0
reviewers:
- thread:delegated-task:command%3Amcp%3A287b1312-0b3d-4314-a541-1461f56c3243%3Adelegate-task%3Aa7d9f8da-b1a0-40b3-b8ce-f0e324364d67
- thread:delegated-task:command%3Amcp%3A2a8d463c-a5b9-465a-87ac-afb7e71d984c%3Adelegate-task%3Af85b01d0-91fe-4ebd-8ec7-c902b55c184e
model: null
verdict: conditional
created_at: 2026-12-23T08:02:12.011Z
---

## Summary

The rule is sound as far as I could test it: I found no sequence in which it loses writing. Both changes the Report makes to `architecture.md` are right and should be adopted. The property test has two blind spots, though, and it is what worldcrafter-tpzx will rely on. Both have small fixes that I tried on this code, and neither fix exposed a bug in the rule.

- **Complexity: high.** New state (`outlived`), and a contract that storage and undo must keep.
- **Value: high.** The mission's outcome depends on this rule.
- **Risk of merging it: high in kind, low today.** A mistake loses writing silently, but nothing calls this code yet.

**The code.** I read all of `app/src/sync/combine/` except the bodies of the tests in `merge.test.ts`, and worked sequences against it: retries, lost and late answers, taking and dismissing, and deletions undone.

**The two changes to the rule**

1. *Merging the texts as sets (`combineTexts`).* Needed. I put the prose's rule back ("adds the server's text and takes out the agreed text"). Seed 334 at 80 steps then fails with exactly the five steps in the Report, and "‹137› was saved, and is nowhere". The short run and four named tests fail too. By hand: the agreed text is A's, C's server record still lists it, and the prose takes it out though nobody replaced it with it in view.
2. *Keeping `outlived`.* Needed, but for a different reason than the Report gives. Without it, a paragraph the device never touched goes on top of the other device's edit. That edit is listed, so it is misplaced and not lost (finding 2).

**The property test.** I broke the rule in 17 ways and ran the named tests, the short run and 3,000 to 8,000 longer seeds for each.

- The random run catches dropped conflicts, unlisted overwrites, deletions that beat edits, untouched text that beats edits, and the prose's list rule.
- It misses lost fields (finding 1) and displaced text (finding 2).
- It also misses three breaks that named tests do catch: dropped moves, `inCommon` off and `onto` off. The check in finding 2 catches `inCommon`. The Done line doesn't ask the run to check moves, and I leave the other two to their named tests.

**Second reviewer's claim.** It holds, with one correction. With `remembering` disabled, or `outlived` never kept, two named tests fail and not one: "two devices each keep a deleted document for an edit of their own" and "a document put back here and kept elsewhere is still combined by paragraph". The random runs pass: 150 seeds in the test and 6,000 more of 80 steps. The reason given is right: `finish` searches the final world with its conflicts.

**Runs.** `bun run check` passes on `a6b5bbfd` (4,772 tests). Unbroken, 6,000 fresh seeds of 80 steps lost nothing. With the check from finding 2 added, neither did 15,000 seeds of 80 steps, 700 of 400 and 150 of 2,000. With the checks from both findings, neither did 5,000 of 80, 500 of 400 and 100 of 2,000.

**Not checked.** I did not repeat the Report's 46,400 seeds or its twenty breaks, and did not verify what it says `app/src/talk` needs.

## Finding 1: Critical: The property test can't see a lost field, only a lost ‹text›

Recommendation: fix now

The Done line that isn't met: "every text **or field** a device saved is in the final world, or was replaced or deleted by a change made with it in view, or is in a conflict with its text". `finish` in `trial.ts` only follows strings that match `‹…›`. These writes carry none: a count's total and `of`, a position's start and end, a scene's book and chapter, a topic's status, and which alternative of a passage is in use.

Two breaks show it:

- In `mergeBranch` (`merge.ts`), pass `() => {}` as the clash of the first `mergeUnit`. When two devices choose different alternatives, one choice then disappears without being listed. **No test fails**, named or random, and 3,000 more seeds pass.
- In `mergeUnit`, skip `clash` for units with a total, start, book or status. One named test fails (the count). The short run and 4,000 seeds pass. No named test covers an unlisted clash of a position, a scene's place or a topic's status.

The code itself lists these correctly. The proof is what is missing.

**Fix.** Check the clash directly at each pull, whatever the value is. Add this to `trial.ts` after `checkRebase` in `pull`:

- Take each record that the agreed state (`from`), the server and this device (`before`) all hold, leaving out conflicts and agent records.
- Take each part of it that all three hold and that is not composed (`isComposed`), not `sceneOrder` and not the frame of an AI segment.
- If the three values all differ, the part must now say the server's value, or a conflict on that record whose unit covers the part must hold the server's value.

Leave out parts the agreed state lacks: a passage put back after a deletion is a false alarm there. This version passes on the submitted code. It catches both breaks at 80 steps, at seeds 11 (fields) and 15 (choice).

Add a named test for two devices choosing different alternatives.

**Done when** both breaks above fail the run inside `bun run check`.

## Finding 2: Important: The random run passes without the `outlived` memory, so it doesn't prove the second change to the rule

Recommendation: fix now

The case: C deletes a document. A and B each keep it for an edit to a different paragraph. Without the memory, A's old, untouched paragraph replaces what B wrote, and B's text is only listed. The brief says that if two devices changed different paragraphs, both changes are there. The run doesn't check that:

- `finish` counts a text in a conflict as not lost.
- Its check for an older text over a newer one needs both to have been written by the same device. Text from the starting world has no author.

So whoever changes this code can break the memory and see every long run pass. worldcrafter-tpzx's run on real storage would also pass if it failed to store `outlived`.

It also makes the Report misleading. It says the prose "loses writing in two cases, both found by the random test", and gives seed 101173 for the second. On this code, with `remembering` disabled, seed 101173 passes.

**Fix.** Add this check to `pull`, after `checkDeletions`. When the entry that lists conflicts adds a text to a part's conflict, the text left in place must be one this device put there (`authors.get(text)?.has(device.id)`). Skip whole records, `branch:` units and units joined with `+`. I tried it:

- The submitted code passes 15,000 seeds of 80 steps, 700 of 400 and 150 of 2,000.
- With `remembering` disabled, seed 101173 fails in six steps: "A never wrote ‹e2›, which stands over ‹147› in d2 block:e2". From seed 1, the first failure is seed 679.
- With `inCommon` disabled, seed 679 fails too.

150 seeds are therefore too few for `bun run check`. Seeds 1 to 1,000 took 9 seconds here with this check, inside the 20 second limit.

Correct the Report as well: the second case puts untouched text over another device's edit and lists the edit. It doesn't lose it.

**Done when** disabling `remembering` fails the run inside `bun run check`, and the Report says what the second case does.

## Finding 3: Useful: Undoing a deletion that was already sent puts old paragraphs over the other device's edits

Recommendation: defer
Dropped by mcp:a74d37f6-8309-493e-a9ef-de12e71d1607: It is a Done when line of worldcrafter-tpzx, which decides the rule

A deletes a document and syncs. B, offline, had edited `b1`; it syncs and keeps the document. A undoes its deletion and syncs. On A, `b1` now says its old text, and "B wrote" is listed as a conflict, though A never typed in that paragraph. If A had not yet sent the deletion, the same undo leaves B's text in place with nothing listed.

Nothing is lost, and it follows the table as written, because the agreed state has no document and A's undo writes all of it. But deleting, regretting and undoing is ordinary, and each paragraph B edited becomes a conflict with the older text on top. `outlived` doesn't help, because A no longer held the document when the deletion was agreed.

A possible rule is to remember what this device itself deleted, too. Whoever builds the undo in worldcrafter-tpzx should decide, or the Report's "Behaviour to know about" should at least name it.
