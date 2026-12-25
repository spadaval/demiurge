---
schema: atelier.item
schema_version: 3
id: worldcrafter-ujxv
title: Find why sync's combine trial loses a listed text at seed 18747 with deletions
status: approved
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A6bfa7f45-3679-46bb-9df4-778454a2f5be%3Adelegate-task%3Af722c4bb-2101-4839-aea8-410079c799d4
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T15:02:03.226Z
---

## Goal

Sync's own trial of the combining rule fails at one seed in 20,000, and nobody has diagnosed it. `cd app && bun scripts/combine-trial.ts 18747 1 80 deletions` stops with "was listed for block:e2 of documents/d2", in 12 steps when reduced. It fails on `master` at `e83b5efa`, before and after worldcrafter-0qti. It is a listed text going off the list between devices, which the prototype bar for sync counts as lost text until shown otherwise.

worldcrafter-0qti's implementer found it while rerunning sync's trials, and that item's Report has what is known: the seed passes if `combineTexts` in `app/src/sync/combine/conflicts.ts` skips the second half of its loop for a dismissed text that its first `if` has just found nobody wants, and the rule's 20,000 seeds pass both ways with that line. It was left out because it changes what `docs/rebuild/sync.md` ("Conflicts") says of a text settled because it stood in place.

Three more seeds fail the same way on `master` at `01a0cf13`, found by the second reader of worldcrafter-0qti on fresh seeds. Each drops a listed text, and none is diagnosed:

- Sync's rule, no deletions: `bun scripts/combine-trial.ts 524823 1 80` ("was listed for version:r1/v2").
- The merge trial, deletions: `bun scripts/merge-trial.ts rule 720255 1 900 deletions` ("listed ‹627› is lost").
- The merge trial, dismissals: `bun scripts/merge-trial.ts rule 740018 1 900 dismissals` ("listed ‹751› is lost").

They may share a cause with 18747 or not; the Report says for each.

## Ready for review

- [x] Each of the four seeds is diagnosed: what the writer did on each device, and whether a text they never settled is lost or the trial's check asks too much.
- [x] A fault in the rule is fixed with a test that fails without the fix, and `docs/rebuild/sync.md` says what the rule now does. A check that was too strict is narrowed, and the Report says what it lets through.
- [x] Sync's trials run as `docs/rebuild/sync.md` ("Combining") says, deletions included, and the merge trial (`bun scripts/merge-trial.ts`) for about 10 minutes, since the merge of two versions uses the same rule. Seeds are in the Report.
- [x] `cd app && bun run check` passes.

## Scope

In: `app/src/sync/combine/` and its trials. It belongs with mission worldcrafter-ezlm's work on sync; it was filed by the lead of worldcrafter-mtnr, which only found it.

## Report

**No seed loses prose. One (524823) was a fault in the rule and is fixed: an alternative's deletion that nobody had settled went off the list.** In the other three the text had been written over, deleted or dismissed by a writer who saw it, and the trial's check asked too much. They don't share a cause.

| Seed | At `59d4cead` | Finding |
|---|---|---|
| 18747, sync, deletions | Fails the same, same 12 steps | Check too strict, and a known limit |
| 524823, sync | Fails the same, same 9 steps | Fault in the rule, fixed |
| 720255, merge, deletions | The merge trial and the merge of versions don't exist there | Check too strict |
| 740018, merge, dismissals | The same | Check too strict |

For the last two I ran the reduced steps on this item's base with `conflicts.ts` from `59d4cead` put in. Both fail there with the same message, so the later changes to that file didn't cause them. That is not a run of `59d4cead` itself.

**524823, fixed.** C chose alternative v2 of a passage, deleted the passage, synced, and undid the deletion. A, who had heard of none of it, deleted v2. Combining on A keeps v2, which is in use, and lists A's deletion. When C then combined, the rule read v2 as already deleted when both last agreed, because its passage was, and took C's undo for an answer to A's deletion. It went off the list on every device. Now `saysOf` in `merge.ts` doesn't call an alternative deleted when it only went with its passage. No prose was lost before: v2 was back in place.

**18747, known limit.** C wrote ‹138›, synced, and wrote ‹140› over it. A and B each had their own text there and listed ‹138›. A dismissed it, then undid its own edit, so ‹138› stood in place on A. A syncs and lists ‹138› again, as it was dismissed but stood there. B had already taken it off its list, since C had written over it, and B's end wins. B's writer never settled it, but it is a draft that its own author replaced, ‹140› is listed, and all devices agree. If B syncs first, nothing is listed again and nothing drops. I did not add the line worldcrafter-0qti's Report describes: it would take more texts off the list to tidy a case that loses nothing. `docs/rebuild/sync.md` ("Conflicts") has the limit.

**720255, check.** Main wrote over ‹686›, which the version listed and also had in place, so merging marked it dismissed in Main. Use as Main then put the version's ‹686› back in Main. The version's writer deleted the document with ‹686› standing in it. Merging Main into the version drops the listing, a second mention of what that writer had just deleted.

**740018, check.** The version's writer took ‹751›, a merge listed it again, and they dismissed that by taking ‹762›. They undid this, merged Main, which opened the first listing again, redid the dismissal, and undid the merge. Both listings are then settled, as the writer left them. The trial had missed the dismissal, because at that moment the same words were still listed once more.

**What the checks now let through**

- Sync (`checkListed`): a text listed on the server that this device has marked as taken or dismissed, by the same change, where an entry the server has wrote over that text where it stood. A text this device merely lacks still fails. It could hide a wrong end on a text that someone once wrote over.
- Merge (`wentWithRecord`): a listed text whose record this side's own writer deleted while the same text stood in it, where the merge keeps the record deleted and the other side had taken or dismissed every one of those listings. A text dismissed while its place was gone, and back on the list since, isn't excused.
- Merge (`noteSettledSince`): undoing a merge now counts a text as taken out if the writer dismissed one of its listings after that merge and all are off the list now. If they took it, or it still stands in place, only the listing counts as taken out.

**Tests.** `sync.test.ts` has the case of 524823 by name, and `trial.test.ts` its seed. Both fail without the fix. The other three seeds are in `trial.test.ts` and `merge.test.ts`.

**Sync's trials** on the final code, 80 steps. None failed.

| Where | Seeds | Dismissed text returned |
|---|---|---|
| rule | 1 to 20,000 | 13 |
| rule, deletions | 1 to 20,000 | 4 |
| rule | 520,000 to 525,999 | 1 |
| rule, deletions | 720,000 to 725,999 | 1 |
| memory | 1 to 1,000 | 5 |
| memory, deletions | 1 to 1,000 | 22 |
| IndexedDB | 1 to 200 | 1 |
| IndexedDB, deletions | 1 to 100 | 3 |

**The merge trial**, about 12 minutes at two processes. Nothing lost.

| Where | Seeds | Steps | Mix |
|---|---|---|---|
| rule | 910000 to 910899, 720000 to 720299, 210000 to 210299 | 900 | deletions |
| rule | 920000 to 920599, 740000 to 740299 | 900 | dismissals |
| rule | 930000 to 930399 | 900 | restores |
| rule | 940000 to 940399 | 900 | all |
| IndexedDB | 720255 | 900 | deletions |
| IndexedDB | 740018 | 900 | dismissals |
| IndexedDB | 950000 to 950014 | 240 | deletions |

**After review `1-trd2`.** Both conditions held and are fixed in `cf7ad545`, with the deferred third finding, the same slip in `checkListed`. All four seeds still pass, 720255 and 740018 on IndexedDB too. On the tighter checks nothing was lost in the merge trial's rule (900 steps: deletions 720000 to 720299, 910000 to 910299 and 960000 to 960599, dismissals 740000 to 740299 and 970000 to 970599, restores 980000 to 980199, all 990000 to 990199), nor in sync's rule, seeds 1 to 20,000 with and without deletions. The tables above are from before that commit.

**Checks.** `cd app && bun run check` passes, with 6,126 tests. The headless-Chrome checks were not run, as no page changed.

### Responses

- 1-trd2.1: fixed in cf7ad5454cdedaadda785082cd19e2a794328ece
- 1-trd2.2: fixed in cf7ad5454cdedaadda785082cd19e2a794328ece
