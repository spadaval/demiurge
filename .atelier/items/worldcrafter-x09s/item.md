---
schema: atelier.item
schema_version: 3
id: worldcrafter-x09s
title: Bring one change from a version into another, with who made it and why
status: in_review
mission: worldcrafter-mtnr
labels: []
priority: high
blocked_by:
- worldcrafter-qmmy
implementers:
- thread:delegated-task:command%3Amcp%3A381ff07e-f53b-4441-9948-b2c383a9be56%3Adelegate-task%3Ae9e29874-0cee-4704-8e26-65251c0861ea
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T01:50:24.291Z
---

## Goal

A writer can take one change out of a version and bring it into another: one agent turn of five, with its author, its request and its own Undo. Decision 6 has the reasons. The same rule is what an agent working beside the writer would use to land its work, which this item doesn't build.

## Ready for review

- [x] One change made in a version can be brought into the open version: one agent turn of several, whole, however many entries it has. The function that does it can be called without the dialog, since an agent landing its work would call it.
- [x] In the target it is one new change with an ID of its own, the same author and request, and a link to the version and change it came from. History lists it with its author and request, and says where it came from.
- [x] One Undo takes back that change alone and keeps what was written since. Undoing it leaves the source's change, its undo reports and its dismissed marks as they were, and the other way round.
- [x] It is a merge of three states (decision 6): the source before the change, the source after it, and the target now, through the construction `mergeVersion` uses in `app/src/undo/merge.ts`. The change brought in wins a clash, and the target's text is listed with the conflicts sync and merges list.
- [x] Tests cover: the change touches parts the target left alone; a part the target edited; a part the target deleted; paragraphs added where the target added others; scenes added to the scene order; a turn of several entries. In each, every text is in place or listed.
- [x] Bringing the same change twice loses nothing and lists nothing twice.
- [x] After a change was brought across, merging the two versions in each direction lists no text of that change again and loses none. A test covers it.
- [x] The Report says, with the trial as evidence, whether bringing a change across leaves the pair's bases sure. Decision 4 puts a new kind of change in doubt until it is shown safe; undoing one follows the same answer.
- [x] A change that can't be brought is refused with its reason, and nothing changes: a start, a switch of version, a merge, a restore or another whole-world change; a change whose state before it this device can't work out; and one whose result the app couldn't load (`combinedProblem`), as when it needs another change that wasn't brought.
- [x] Prose an agent wrote in the change is marked as the agent's in the target too.
- [x] Conversations follow `gainedTalk` as in a merge. Model settings, requests and agent sessions are untouched.
- [x] The merge trial gains the step: it brings single changes across between merges, undoes some, and every text is in place or listed. A sweep of about 10 minutes is in the Report, with seeds, and a short run stays in `bun run check`.
- [x] The action is where a version's changes can be seen while another version is open, by `DESIGN.md`. If no such list exists yet, the Versions dialog gets the smallest one that serves.
- [x] `docs/rebuild/history.md`, `docs/glossary.md` and `PRODUCT.md` say what bringing one change across does.
- [x] `cd app && bun run check`, `bun run build` and `bun run check:versions` pass.

## Scope

In: bringing one change across as a merge of three states (decision 6): the source before the change, after it, and the target now. In the target it is a new change with its own ID, the same author and request, and a link to where it came from.

Out: agents that run beside the writer or on a server, and bringing a change across that depends on another one not brought.

Read the mission's `notes.md` first: worldcrafter-qmmy took four review rounds, each of which found a text lost through a path the code had not listed. What it settled is in decision 4 and in `architecture.md` ("Where a base is kept"): one function decides (`doubtBases`, `listAgain`), every path calls it, and the trial's check must not excuse a text that was in place.

worldcrafter-kdz0 of mission worldcrafter-9t1b rebuilds the history screens and may be in progress. Keep the change to `app/src/app/versions-dialog.tsx` and the history pages small, and merge `master` in before submitting.

## Report

A writer can open Versions, choose a version that isn't open, open one of its changes and press **Bring into “Main”**. The change arrives whole, says who made it and which version it is from, and has its own Undo. Code can do the same by calling `bringChange(storage, { version, change })` in `app/src/undo/bring.ts`. Any version can be the source, not only the one the open version was started from.

**Two departures from the item**

- **Undoing does not follow the same answer as bringing.** Bringing a change leaves the pair's bases sure. Undoing or redoing one puts in doubt every base set since it was brought, as undoing a merge does. Without that, text is lost: bring a paragraph of V into Main, merge Main into V, undo the change in Main and merge again, and V loses the paragraph it wrote. The app's one rule for this is `reaches` in `app/src/storage/versions.ts`.
  - Evidence: with undoing treated as safe, `bun scripts/merge-trial.ts rule 1 150 900` loses a text at seed 11, and four tests of `bring.test.ts` fail. With the rule in place neither happens.
- **It doesn't ask first.** `DESIGN.md` asks only before a change to the whole world, and this one has an Undo beside it.

**After round 1: a brought change, brought onward**

A second reader found a text lost with nothing listed, and it reproduced. A copy of a change that had won a clash has the text it wrote over as its "before". Brought onward, or back, it took that same text from the next version too, unlisted.

- **Fix.** `bringChange` follows the copy's link (`originalOf`) and brings the change from the version it was made in. `why` and the title then name that version. Bringing it back there is refused: it is already there, or it was undone there and has Redo beside it. It is also refused when this device's log doesn't have the original.
- **A near relative, found while writing down the sync limit and fixed too.** The check that this device's log knows what was there compared only when a record was last saved. After one more local save that agrees again, though a paragraph another device changed is still the older one in the log. A change to that paragraph would then have had the wrong "before". `aroundChange` now also compares what each part said. This only refuses more.
- **The trial now judges by its own record.** It keeps what each change did where it was made, and holds every copy to that. Before, it asked the app's code. With the old `bring.ts`, and the model without the link, it fails at rule seed 2 of `bun run check`'s own run. Limited to edits, brings and merges it reduces to the reader's steps on IndexedDB (seed 54: edit, edit, merge, bring, bring) and to the case without a merge on the rule (seed 28).
- **Tests.** The reader's three sequences are in `bring.test.ts`.
- **Finding 1 of the review is done:** Bring into isn't shown on undos of whole-world and brought changes. Findings 2 and 3 stay deferred.

**Sweep** (`bun scripts/merge-trial.ts` after the fix, about 11 minutes with two runs at a time, nothing lost)

| Where | Seeds | Steps | Mix |
|---|---|---|---|
| rule | 100000 to 100599 | 900 | all |
| rule | 110000 to 110449 | 900 | deletions |
| rule | 120000 to 120349 | 900 | restores |
| rule | 130000 to 130249 | 900 | dismissals |
| IndexedDB | 140000 to 140119 | 240 | all |
| IndexedDB | 141000 to 141049 | 240 | deletions |
| IndexedDB | 142000 to 142049 | 240 | restores |
| IndexedDB | 143000 to 143039 | 240 | dismissals |

A run of the rule brings 13 to 19 single changes across. About one in ten is refused, nearly always because the change was made in the open version.

**What the trial found on the way**

- In the app: a turn that ended by saving something unchanged could not be found, and its undo doubted more bases than it had to. A brought change also copied its source's listings into the open version, where a later merge took them off again. It no longer does.
- In the trial's own checks, which reviewers should look at:
  - A listing about a scene that the change deletes counts as kept while it waits for the scene.
  - Bringing the same change twice may write one thing: a list in another order, with the same items.
  - A redo of a merge remembers what the writer had dismissed after the merge.
  - The first and last touch listed texts and orders only. None excuses a text that was in place.

**Known limits,** also in `docs/rebuild/history.md`

- A brought paragraph that is then edited in one version is listed at the next merge. Deleted in one, it comes back.
- Bringing a deletion makes it the open version's own, so undoing it in the source doesn't undo it here.
- In a world that syncs, the first change made here to a document or record after another device's change to it arrived can't be brought, nor a later one to a paragraph that arrived so until it has been changed here once. I expect about one change for each scene and each switch of device, and nearly every change while two devices write in one scene at once. This is reasoned from the code, not measured.
- When a turn writes something, the writer edits it and the same turn then deletes it, the turn's draft is brought and not the deletion. Nothing of the open version is lost.
- A change made in the source before the version was started is brought, not refused. That is fine: it writes nothing if the version still says the same, and otherwise lists what it writes over. A test covers it.
- Brought typing is titled "Edited, from “Main”", not "Typing".
- A row of typing made of several changes has one button for each.

**Checks.** After the fix, on this branch with `master` at `dec8b058` merged in: types and lint pass, `bun test` in two shards ran 6,114 tests, and `bun run build` and `TMPDIR=/var/tmp bun run check:versions` pass. One of the tests failed in that run, "drops the model call in flight" in `app/src/agent/runner.test.ts`. It slept 5 ms and took a streamed text to have arrived by then. It now waits for the text, and its file passes; the full run was not repeated after that. `check:versions` needs `TMPDIR` here because `/tmp` is nearly full, and `app/scripts/chrome.ts` warns about that.
