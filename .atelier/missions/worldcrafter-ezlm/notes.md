# Lead's notes

## 2026-12-23: worldcrafter-dpeh split out of worldcrafter-tpzx

The planner asked for the three-device property test early, because the rebase rule's present wording is newer than both plan reviews. worldcrafter-tpzx can't start until worldcrafter-jy7w and worldcrafter-cphx land. So the rule itself, as pure functions with a simulated server and devices, is now worldcrafter-dpeh, which needs neither and edits no shared file. worldcrafter-tpzx keeps storage, the real undo and the stored conflict format, and is blocked by it.

## 2026-12-23: shared files, agreed with worldcrafter-cele's lead

- worldcrafter-cphx lands first. worldcrafter-jy7w builds in parallel and only adds to the shared storage files: stores for sync's own state, a write for received entries, and the removal of `who: "device"`. It leaves the existing readers and the recording in `putLive` and `putTombstone` alone.
- worldcrafter-jy7w raises `DB_VERSION` from 11 to 12, with the upgrade tested on a fixture world made by the live build. worldcrafter-cphx stays at 11. worldcrafter-0e3x and worldcrafter-mnhn take the next number after master's when they merge.
- worldcrafter-cphx adds eight batch write kinds, so one batch can write every synced collection, and `Workspace.writeOutside`. Sync uses both once they are on master.
- Asked of this mission: a rebased entry must still describe what its change did to each part, as a tested property. It is a Ready for review line of worldcrafter-dpeh.
- Write to that lead before worldcrafter-avfl (`workspace.ts`, `document-session.ts`) and worldcrafter-m2op (the history readers) start.

## 2026-12-23: the check fails under load

`bun run check` failed three times on unchanged or test-only trees while other threads' checks held the load average between 12 and 26 on 12 cores. worldcrafter-tvir gives tests that start a child process 30 seconds. `src/agent/runner.test.ts` "drops the model call in flight" also failed once: it sleeps 5 ms and expects a stream to have delivered a delta by then.

## 2026-12-23: worldcrafter-jy7w, round 1

- Ruled that the three findings marked defer (`1-cxvd.3` to `.5`) be fixed in round 2 with the two marked fix now. Each loses received writing or history without a word, and the code was new. `atelier respond` doesn't take answers to deferred findings, so their answers are in the item's Report.
- The second reviewer found that a revision a device's build refuses stops that world syncing for good. It can't happen before sync is live, so it is a line of worldcrafter-zcsu.
- worldcrafter-cphx merged at `82a7066b` while round 2 was in review. `DB_VERSION` is still 11.

## 2026-12-23: worldcrafter-jy7w merged at `b58d999c`

- Two rounds, approved by Gemini 4 Neon, with Grok 4.6 as second reviewer on both. The first merge was refused by the type check: worldcrafter-cphx imported from `sync/state.ts`, which this item removed. Git saw no conflict. The fix was two import paths (`c6841ff5`), which I read and merged without another round.
- Its deferred findings `1-cxvd.3` to `.5` were fixed in round 2 and are dropped. `2-4ut6.3` and the undo race are lines of worldcrafter-avfl.
- `DB_VERSION` is 12 on master and on the live site.


## 2026-12-23: mission worldcrafter-cele finished while worldcrafter-dpeh was in review

- Its last items are on master at `0bfca293`: worldcrafter-0e3x took `DB_VERSION` 13, and worldcrafter-mnhn removed Git, snapshots and the `sync_conflict` reason without raising it. worldcrafter-tpzx takes 14.
- Versions now live in the log's own records (`app/src/storage/versions.ts`, `indexeddb-versions.ts`). A version keeps the ID it had in Git, except that a world whose Main the log never met has its open version renamed to `main`, with the old ID on `was`. worldcrafter-9xrl builds on that.
- worldcrafter-m1ro changed live undo: `planUndo` and `undoChange` keep a paragraph the writer has made passage versions of since the undone change (`app/src/undo/passages.ts`). worldcrafter-avfl meets it in `app/undo.ts`.
- worldcrafter-g3nh, filed by that lead, is about a version switch bringing back a deleted request or agent session. Read it before worldcrafter-qzzq starts.
- No lead is left to agree shared files with. Before worldcrafter-avfl and worldcrafter-m2op start, check `atelier status` for other threads holding `workspace.ts`, `document-session.ts` or the history readers.

## 2026-12-23: reviewers

Gemini 4 Neon ran out of quota opening worldcrafter-dpeh's round 1 and is out until about 2026-12-26 22:00. Codex is out of usage too: a GPT-6.1 Sol review never started, and five hours passed before the notice came. Sumeet said to use an Opus 5.6 reviewer for now. That is the implementers' lab, so until Gemini or Codex is back, Grok 4.6 is the only other lab and stays second reviewer on every item.

## 2026-12-23: worldcrafter-dpeh merged at `c1369755`

- One round. Opus 5.6 held the record and approved on two conditions, both holes in the random test. Grok 4.6 was second reviewer and found one of them first.
- Closing the holes exposed two faults in the rule, which the implementer fixed after approval. Grok reviewed those changes alone and found nothing blocking. Decision 12 lists all four changes to the plan's rule.
- Finding `1-lkfs.3` and Grok's remaining gap in the random run are Done when lines of worldcrafter-tpzx.
- Runs on the merged code: 46,400 seeds and 11.8 million steps with nothing lost or misplaced, and the merge check passed. Everything is in memory on simulated devices. Storage, the app and real Cloudflare are unproven.
