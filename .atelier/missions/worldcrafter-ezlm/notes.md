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

## 2026-12-23: the bar is a prototype's, and worldcrafter-tpzx merged at `ed142977` on my ruling

- Sumeet, on hearing the rule was run against 270,000 random sequences a pass: "I really don't care _that_ much about hammering out every edge case. This is a prototype, we have no clue if anything here is even worth building in the first place." From here only two things block a sync merge: writing lost or overwritten with nothing listed, and synced devices that differ. A dismissed conflict that returns is a known limit (decision 15). Random runs take about 10 minutes a pass.
- Three rounds, Opus 5.6 holding the record each time, Grok 4.6 second in rounds 1 and 2. Round 3 asked for changes on one finding, `3-0mi6.4`: Redo puts this device's text over another device's edit with nothing listed, and no deletion is involved. I merged with an override instead of a fourth round. Nothing in the app calls sync, and the next item rewrites the part of the rule the fix would sit in.
- That item is worldcrafter-zgie: a deleted record keeps its last contents with a mark. Sumeet asked why sync had no soft delete, and he was right. The plan took the log as enough, and I patched the reconstruction for three rounds before asking whether the structure was the fault. worldcrafter-zgie takes `3-0mi6.4`, `.5` and `.6` and goes before worldcrafter-avfl.
- Unproven on the merged code: finding `3-0mi6.4` is open, the final code had only short runs (about 39,000 seeds by the implementer, 6,450 by the reviewer), and real D1, a real browser and open editors are untested.

## 2026-12-24: worldcrafter-zgie merged at `f6974e71`, and worldcrafter-avfl shrunk

- One round. Opus 5.6 approved on one condition, a loss the rewrite introduced: text in a paragraph both devices deleted was gone when one undid its deletion. The reviewer wrote the eight-line fix and tried it; the implementer applied the same code with 16 tests, and I compared the two before merging. Grok 4.6 was second reviewer and found nothing.
- Decision 16 replaces 13, 14 and 15. `rebase.ts` went from 436 lines to 133. A dismissed conflict comes back in about 1 run in 750, more than before. Seed 412556 fails the rule run: a text one device put back by undo ends marked dismissed everywhere. The devices agree and the text is in the conflict record, so I left it as part of that limit.
- worldcrafter-avfl now holds only what a first trial needs, and the rest is in worldcrafter-aw8b, to be done only if the trial says sync is worth keeping. Findings `1-ihoq.2` and `.3` are lines of those two items.
- Unproven: real D1, a real browser, open editors, and what downloading deleted records adds for a new device.

## 2026-12-24: worldcrafter-avfl merged at `784dbbd3`

- One round. Opus 5.6 approved on one condition, and Grok 4.6 as second reviewer found nothing. The condition: the live site answers `/api/account` with Cloudflare Access's 302, which the app read as "signed out" and so as "this site has sync". Sync is now offered only when the account request says who is signed in, which the Worker does only with a database bound (`app/src/worker/index.ts` refuses with 503 first). I checked that before merging.
- The app now calls sync, but no site offers it until worldcrafter-zcsu binds a database. Settings, Account on the live site still offers a sign-in that ends in the Worker's 503, as it did before.
- Next is worldcrafter-zcsu, which needs Sumeet. worldcrafter-qzzq, worldcrafter-m2op, worldcrafter-9xrl and worldcrafter-aw8b wait for his trial: he has said he doesn't know whether sync is worth keeping.
- Unproven: real D1, `workerd`, sign-in through Access, an open World article, a phone, Safari, and the first upload of a large world.

## 2026-12-24: sync is on at the live site; worldcrafter-zcsu merged at `38c7fc50`

- Sumeet agreed on 2026-12-24 to the Cloudflare changes and said to make them with `wrangler` from this machine. worldcrafter-zcsu became the repository side only, one round, approved by Opus 5.6 with Grok 4.6 second. The live trial is worldcrafter-3ajr.
- A D1 database named `demiurge` (`bc06eaf6-88af-4304-a835-49701db0fa08`) already existed, empty, made on 2026-12-23 by nobody the records name. I used it and told Sumeet.
- What I changed in the account: applied `0001_worlds.sql` and `0002_people.sql` with `bunx wrangler d1 migrations apply demiurge --env ink --remote`, then pushed. The push deployed both Workers with a full `wrangler deploy` (the build's settings can't be read with this machine's token, but its deployments show it). After it, `demiurge` binds `DB` and no Durable Object, `worldcrafter` binds neither, and signed out the site answers 200 for the app and Access's 302 for `/api/account` and `/api/sync/worlds`.
- Going back past this deploy means a revert and a push: Cloudflare can't roll back across the class deletion. `SYNC_OFF` as a Worker secret turns sync off without a push.
- Unproven: everything signed in. Nobody has synced a world on the real site yet. The largest first-upload request took 11 ms of CPU locally against the free plan's 10 ms, and the app would show that refusal as "Sync is turned off on the server for now".
- worldcrafter-qzzq, worldcrafter-m2op, worldcrafter-9xrl and worldcrafter-aw8b wait for Sumeet's trial.

## 2026-12-24, after Sumeet's first sync on the live site

Sumeet synced a world between two devices and asked for changes. All are merged and live.

- **worldcrafter-lxsf** (`1d6e501e`): Settings has Models and Worlds. Worlds lists every world, sync turns on or off from any row, and a world only on the server opens from the chooser's one list. The storage notice hides once the server has a whole copy.
- **worldcrafter-p3ud** (`4a2a3bb1`): a discussion carries on from a device that didn't start it. Review found a writer's message lost during a send; fixed, and discussion writes now share one queue with sync.
- **worldcrafter-qzzq** (`781321ae`): request and session bodies go to the R2 bucket `demiurge-requests`, bound as `REQUESTS` to `demiurge` only. Sumeet chose the bucket after the measurement showed about 1,100 MB a heavy year against D1's 500 MB. Migration `0003_bodies.sql` was applied to the real database before the push. A body is capped at 10 MB.
- **worldcrafter-1nmq** (`1ec90788`): model settings and API keys sync as one record. Sumeet decided keys sync, as plain text in the database.

Account changes made, each with his word: the bucket created, the migration applied, the pushes that deployed.

Rulings and gaps:
- Grok failed with an internal error on all three second reviews, so these went on one Opus review each. I read the access check in `worker/bodies.ts`, the post-approval fixes of lxsf and qzzq, and the conflict resolution of 1nmq against their reviews myself.
- Nothing has been tried signed in on the live site by anyone but Sumeet. CPU time against the 10 ms limit is still unmeasured.
- Left open: worldcrafter-p3ud/1-qbj2.3, worldcrafter-zcsu/1-60c1.1, worldcrafter-3ajr's signed-in lines.
