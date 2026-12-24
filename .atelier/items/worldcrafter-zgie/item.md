---
schema: atelier.item
schema_version: 3
id: worldcrafter-zgie
title: Keep a deleted record's last contents, so a deletion merges like any other change
status: approved
mission: worldcrafter-ezlm
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A16588f61-e123-403a-8f69-a33488ee907a%3Adelegate-task%3A11314ea6-bed2-4722-97b3-675c3ee511c0
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T03:56:08.814Z
---

## Goal

A deletion on one device and an edit on another combine by the same rule as two edits, so sync no longer has to work out from the log what a deleted record said. Today a deleted record has no row on the server or the device, and worldcrafter-tpzx needed `outlived`, decisions 13 to 15 and three review rounds to reconstruct it. Nearly every fault found in those rounds was a gap in that reconstruction.

## Done when

- [x] A deleted record keeps its last contents with a deleted mark, on the server (`records` in `app/migrations/0001_worlds.sql`, the protocol) and in device sync state. The app never sees such a record: every reader outside sync behaves as it does today, with a test.
- [x] The same holds for a part of a record that has its own identity in the merge (a paragraph, a passage alternative, a beat), or the item says why a mark on the whole record is enough. Finding `3-0mi6.5` of worldcrafter-tpzx is a named test: A types in a paragraph and deletes it, B edits it and syncs first, A syncs and undoes the deletion, and B's text is in place or listed.
- [x] A dismissed conflict text is a record that says it was dismissed, not a missing row, and each listed text is known by the change it came from.
- [x] `outlived`, the `syncOutlived` store's use, and the deletion special cases in `app/src/sync/combine/` are removed, not left beside the new path. The Report says how many lines went. `rebase` no longer needs the arrived entries in order unless the Report says why it still does.
- [x] Redo doesn't put this device's text over another device's edit unlisted (finding `3-0mi6.4`, which involves no deletion): A edits and undoes without syncing, B edits and syncs, A syncs and redoes. B's text is in place or listed, whichever device syncs first, as a named test on memory and IndexedDB. The random run's `follow` check in `trial-checks.ts` fails on it before the fix.
- [x] A passage both devices deleted doesn't come back without what one of them typed in it (finding `3-0mi6.6`), as a named test.
- [x] Deleted records are kept forever in this item. Clearing them is out.
- [x] `DB_VERSION` goes up by one if device storage changes shape, with the upgrade tested from a version 14 fixture. No D1 database exists yet, so the migration file is edited in place.
- [x] `decisions.md` gets one decision that replaces 13, 14 and 15 and the `outlived` parts of 12, and `architecture.md` and `docs/rebuild/sync.md` match the code.
- [x] The random runs on the rule, memory and IndexedDB pass at about 10 minutes in total. Blocking failures are only these: writing lost or overwritten with nothing listed, and synced devices that differ. A dismissed conflict that returns is counted, not failed.
- [x] `cd app && bun run check` passes.

## Scope

In: how sync holds deleted records and dismissed conflict texts, the merge rule's deletion and redo paths, and the server table and protocol for them.

Out: anything a writer can see, open editors and screens (worldcrafter-avfl), clearing old deleted records, and any change to `app/wrangler.jsonc` or the Cloudflare account. Nothing calls sync yet, so nothing here is reachable.

This is a prototype (Sumeet, 2026-12-23). Prefer the simple rule that lists a conflict too often over a clever one. If the simpler structure turns out not to remove the special cases, stop and tell the lead before building around it.

## Report

A deletion now merges like any other change, and the code that worked out from the log what a deleted record had said is gone. The server and each device keep a deleted record with its last contents and a mark. In the last random pass no writing was lost and no devices differed. One of its 21,600 runs failed, and that was a false alarm, explained below. The three findings are fixed on memory and IndexedDB, each with a named test on both.

Nothing in the app calls sync, and nothing is deployed, so no writer can reach any of this yet.

### What holds now

- **One rule.** What a part says and whether it is there are two separate three-way questions. This device's last state decides who wins a clash, for all of its unsent entries.
- **Findings 5 and 6.** What was typed before a deletion is in place or listed, whichever device syncs first.
- **Redo (finding 4).** A redo no longer takes out the other device's text. With only the new `follow` check added to the old code at `2822b83a`, 12 of the first 3,000 seeds at 80 steps fail on it. None do now. The named tests also cover a second form I found on the way: edit, undo, edit again, take the other's text, then redo the first edit.
- **Settled conflicts stay as records.** Each text has the change it came from and how it ended.
- **The app sees no deleted record.** The test "nothing but sync ever sees a deleted record" looks through the export, the version's state, and the document and annotation lists, on both devices and on a new one.

One behaviour is different on purpose. Undoing a deletion that was already sent now leaves what the other device wrote in place, and lists nothing. Decision 13 put the older text on top and listed the other's. Decision 16 replaces 13, 14, 15 and part of 12.

### What was removed

The rule, the client and the conflict commands lost 1,226 lines and gained 956, so they are 270 lines shorter. `rebase.ts` went from 436 lines to 133. `outlived`, `stillHeld`, `inTheEnd`, `stepOn`, `guessed`, `settled` and `takesBack` are gone. `conflicts.ts` and `world.ts` grew, because the texts' states and the kept contents live there.

So the gain is a simpler rule more than a much shorter one. The tests and the checks of the random runs grew by 428 lines.

Four places still treat deletions by themselves, all in `merge.ts`. A deleted passage is read with its last alternatives (`withBranch`). A record both devices deleted is still merged, so that what each typed is found if a third device keeps it. And something this device wrote in and then deleted stays in its unsent entries until the one that deletes it (`survives`). Without that, a third device got a text back that its writer had undone, and the right one was lost (seed 200104, now a named test). The fourth came with review round 1: what this device wrote in a paragraph, beat or alternative that both deleted is listed (the end of `mergeParts`). Before, an undo or a third device brought the item back with one text, and the other was lost (finding `1-ihoq.1`).

`rebase` takes the server's state, not the arrived entries. `remember` makes that state by replaying them in order, for two reasons: it notes which change wrote each text, and it keeps what they deleted.

**Deleted paragraphs, beats and alternatives** are kept in each device's agreed records and not sent as rows of their own. A device that opens the world later has written nothing in them, so it has nothing to merge with them. The log can rebuild them.

`DB_VERSION` is 15. The upgrade drops the `syncOutlived` store and changes nothing else, tested from `world-v14.json`, which I made with the build at 14.

### Known limits

- **A dismissed conflict returns more often than before.** In the same 1,500 seeds at 200 steps the old rule had none and this one has 11. In the last pass it was 29 of the 21,600 runs, most of them at 200 steps. It loses nothing.
- **A text can be listed though its writer had already undone it.** It can be dismissed.
- **If both devices deleted a passage and one had typed in it, the other can undo its own deletion** and get the passage as it had it. The typed text is then only in the log. Undo works this way without sync too.
- **A new device also downloads deleted records.** I didn't measure what that adds. The figures in `docs/rebuild/sync.md` are from before.

### What was run

- `cd app && bun run check` with `origin/master` merged in: 5,572 pass, 0 fail.
- One random pass on the submitted code, about 6 minutes, seeds from 300000 up, half of each with deletions:

| On | Runs at 80 steps | Runs at 200 steps | Failed |
|---|---|---|---|
| The rule | 10,000 | 5,000 | 1, a false alarm |
| Memory | 3,000 | 1,000 | 0 |
| IndexedDB | 2,000 | 600 | 0 |

**The false alarm is seed 300189 at 200 steps.** A writer had a listed text in view and dismissed it, and another device had listed the same text of the same change by itself. Seed 102054 at 200 steps, from an earlier pass, may still give another: a device types over its own text and restores it, without knowing that the first version had arrived, and another dismisses exactly that text. I left both in the checks, because nothing is lost.

**After the fix for `1-ihoq.1`:** `cd app && bun run check` gives 5,590 pass, 0 fail. `origin/master` had not moved. A sweep of about 4 minutes, all with deletions, seeds from 400000 at 80 steps and 410000 at 200:

| On | Runs at 80 steps | Runs at 200 steps | Failed |
|---|---|---|---|
| The rule | 6,000 | 3,000 | 1, seed 412556 |
| Memory | 2,000 | 600 | 0 |
| IndexedDB | 1,200 | 350 | 0 |

**Seed 412556 fails the same way without that fix, and I left it.** A and C each list B's text from the same change. A dismisses it. B, not having heard, undoes A's edit and so puts its text back, and C's edit then takes its place. The lists merge, and the text is marked dismissed on all three devices. It is still in the conflict record and the log, and a writer had it in view when dismissing it. But B's wish to have it back is not shown to anyone. It is close to seed 102054.

**A rare loss may be left.** The pass before this one, just as long, found seed 200104, which was a real one. It is fixed, and this pass found none.

**I loosened several checks, and a reviewer should look at that first** (`git diff origin/master -- app/src/sync/combine/trial-checks.ts`). They counted a text as lost where a writer had seen it and replaced or dismissed it, or where something deleted still says it. After that I broke the rule on purpose in four ways, and the short runs caught each. Two more breaks, one that ignores deleted parts and one that changes what an unsent entry says, are caught by named tests and not by the short runs.

### Not proven

This was tried on the Worker's own code over SQLite. It wasn't tried on D1, in a real browser, or with open editors.

### Responses

- 1-ihoq.1: fixed in 6dcd47de9ea195f0ace2fc61d604f1dbd0ff99c0
