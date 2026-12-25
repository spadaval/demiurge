---
schema: atelier.review
schema_version: 3
round: 1
commit: 41363c2e19fa0b4fa34ef39ac3404ae6d2ebd352
reviewers:
- thread:delegated-task:command%3Amcp%3A56631e43-5197-43f3-a4ff-116917bcbb02%3Adelegate-task%3A218302a4-a82b-4238-95a7-0665201f7e84
model: claude-fable-5-2
verdict: changes
created_at: 2026-12-25T01:51:57.763Z
---

## Summary

The plan is sound and should go ahead once three gaps are closed. Each would leave an implementer to build something that gives a wrong result in ordinary use, or to meet a criterion that can't be met as written.

- **Complexity: high.** It adds stored state (a merge base that moves), a rule every later reader of versions must keep (Main is a name, not the ID `main`), a new protocol field with a migration, and it works in the hot files of sync and undo while worldcrafter-giw1 is in them.
- **Value: high.** Sumeet asked for it, and worldcrafter-9xrl would otherwise sync a model whose **Use this version as Main** takes back another device's writing.
- **Risk of merging it: high.** A wrong base gives a silent wrong result: an older text in place of a newer one, or a deleted paragraph back with nothing listed. The fingerprint can stop sync for a world that is fine.

The value is worth the cost. I looked for a smaller plan and found none that keeps the outcome: the skeleton already holds the one unknown, and the order of the rest follows from what each needs. I file no `Shrink:` or `Reject:`.

What I checked: the mission, `decisions.md`, `architecture.md`, the four new items and worldcrafter-9xrl as they were at `41363c2e`, with `docs/shaping/version-model.md` and `docs/glossary.md`. I checked the plan's statements about the code against this tree: `rebase` and `remember` in `app/src/sync/combine/`, that `asDifferences` is private to `stored.ts`, `makeMain`, `countFromHere`, `mainChangesSince` and `gainedTalk` in `app/src/undo/world.ts`, `onMain` in `app/src/sync/client.ts`, and "Combining", "Conflicts" and "What a device keeps" in `docs/rebuild/sync.md`. They hold. I worked the base through by hand for a second merge in each direction, and it comes out right as decision 4 says. I timed a full rehash of a 4.6 MB world of made-up records in bun for finding 2.

What I could not check: the merge script, which is outside the repository, so the table under "Merging" rests on the planner's word until worldcrafter-qmmy's tests exist. I ran no checks, since the plan changes no code.

No other reviewer's file was on this branch when I wrote this, so I read none before my verdict.

## Finding 1: Important: the base is only right after the newest merge is undone whole, and three ordinary actions leave it wrong

Recommendation: fix now

Decision 4 says the base moves at each merge and "undoing a merge goes back to the base before it". worldcrafter-qmmy tests one case: merge, undo, merge again. Three other things a writer will do leave a base that no longer says what the two versions last had in common. A merge from a wrong base is the fault decision 4 itself describes: the version's older text replaces a newer edit, and a paragraph deleted on the other side comes back unlisted. That breaks criterion 2.

- **Use this version as Main, while it still overwrites.** worldcrafter-qmmy leaves `makeMain` as it is until worldcrafter-6sjz, which waits for worldcrafter-9xrl and worldcrafter-giw1. In that time a writer can use a version as Main, go on writing in Main, and merge the version again. `makeMain` moves `base` with `countFromHere` (`app/src/app/history-session.ts:99`) and knows nothing of the stored base, so the merge compares from the fork. Every part the version changed before the overwrite and Main edited after it comes out with the version's older text in place, and a paragraph the version added and Main then deleted comes back unlisted.
- **Undoing an older merge.** After merges 1 and 2, History still offers Undo on merge 1. "The base before it" is then the fork, which is older than what merge 2 brought in.
- **Restoring a moment from before a merge.** `restoreWorld` takes Main back to yesterday. The merge's text is gone, the base still says it was brought in, and merging again brings only what the version changed since. This is the fault of Git's reverted merge that `docs/shaping/version-model.md` cites, and nothing is listed.

An Undo that takes back only some of a merge's parts, because the rest were edited since, is a fourth case. There the earlier base is the right one, and the edited parts are listed on the next merge. The plan should say so, so nobody "fixes" it.

Fix: say in decision 4 what the base is after each of these, and add each as a line and a test in worldcrafter-qmmy. One rule that covers them: the base belongs to the state of the version at a moment, so whatever takes the version back to a moment before a merge takes the base back too, and an Undo of a merge that isn't the newest between those two versions leaves the base alone. For the first case, `makeMain` stores the version's state as the base where it calls `countFromHere` today. worldcrafter-9xrl needs the same rule for an undo or a restore made on another device.

## Finding 2: Important: criterion 8's test and its 5 ms limit can't both be met, and the test isn't the fault decision 8 names

Recommendation: fix now

Criterion 8 asks for two things. A test "changes one record of a device's agreed copy behind sync's back" and the next sync must notice. And a sync of a world that agrees may cost no more than 5 ms extra at the median, on the world of `measure:history`.

Noticing a record that was changed behind sync's back takes a hash of every agreed record at that sync. I timed that: `canonicalJson` and one FNV pass over 1,900 made-up records, 4.6 MB in all, took 34 ms at the median in bun, before any read from IndexedDB. The cheap design in `docs/shaping/version-model.md`, a running sum that takes out a record's old hash and adds its new one, meets 5 ms but can't see that test's change, because the sum is never worked out from the stored records again.

The fault decision 8 names is another one: "a fault in replay on one build would leave two devices different with no error". A running sum does catch that, because the device adds the hash of what its replay made.

Fix: make the test the fault. A device whose replay of a received entry leaves a record that differs from the pusher's stops at that sync. If stored records that change with no sync are also worth catching, say when the whole fingerprint is worked out again (on open, say) and give that its own limit.

Two more lines worldcrafter-5vtw's list should owe, because a false stop ends sync for a world that is fine:

- Two builds that both read a revision agree on its fingerprint, including after an upgrade step has rewritten records on one of them. Otherwise the first deploy that changes a record's shape stops every device still on the old build.
- A device that stops keeps its unsent writing, and the message says so. The item's "the writer can open the world from the server again" would drop it.

## Finding 3: Important: nothing says what a device has open after Main moves to another version

Recommendation: fix now

Decision 2 says the name is one value for the world and syncs. worldcrafter-9xrl says "which version a device is on is that device's choice". Together they leave this case open: the writer makes the elven version Main on the laptop. The phone has the old Main open, and after its next sync it is on a version that is no longer Main. The writer goes on with the story on the phone and writes into the old Main without knowing. Nothing is lost, but they then have a merge to do that they didn't choose, and the Outcome's "they make that version Main" hasn't happened on that device.

Criteria 5 and 6 don't cover it. Criterion 6 only asks that the name reaches the other device.

A device still running an older build is the same case, and worse: it treats the ID `main` as Main for as long as its tab stays open (`onMain` in `app/src/sync/client.ts`), and would go on syncing that version alone.

Fix: decide it in decision 2 and put it in criterion 6. Either a device that had Main open follows the name at its next sync, with its unsent changes staying in the version they were written in, or it stays and tells the writer that this version is no longer Main. And whatever carries the name is something an older build refuses to read, so that device stops with "reload" (`docs/rebuild/sync.md`, "A revision a device refuses") and doesn't carry on.

## Finding 4: Useful: once Main moves, a version started from the old Main can't be brought into the new one, and two levels of versions become ordinary

Recommendation: defer

A writer starts versions A and B from Main and makes A Main. B merges only with the version it came from, which is now an ordinary version, so the dialog offers no way to bring B into Main. They can get there in two merges, B into the old Main and that into A, which nothing in the plan says or tests.

The same move makes "versions that were started from other versions more than one deep" the normal shape: every version started after Main has moved is a grandchild of `main`. The mission lists that under "Not proven when this closes".

Suggested: one test in worldcrafter-6sjz that starts a version from a version that was made Main and merges it both ways, one that takes the two-merge route, and a line in the dialog that says which version a version can be merged with.

## Finding 5: Useful: nothing measures what a stored base for each merge costs

Recommendation: defer

Decision 4 accepts "one more copy of the world for each merge", and `architecture.md` plans to send it with the merge's entry. `docs/rebuild/sync.md` gives a year's world as 4 MB and a year's server storage as 112 MB of the 500 MB D1's free plan allows. A writer who brings Main into a version each week, in two versions, adds about 100 copies a year. Whether that is 20 MB or 400 MB depends on how well a copy compresses, and no criterion asks.

Suggested: worldcrafter-qmmy's report gives the size of one stored base on the world of `measure:history`, on the device and as sent, and worldcrafter-9xrl adds the figure to "What it costs".

## Finding 6: Useful: the mission names Gemini 4 Neon as its reviewer, and there is no quota for it

Recommendation: defer

Authority says "Reviews are by Gemini 4 Neon, with a fresh Claude Fable thread as the second reader". Since 2026-12-24 Sumeet's standing instructions route every review to a fresh Fable or Opus thread until the other providers' quota returns. A lead who follows the mission asks for a model that can't run.

Suggested: change the line to "by a fresh thread that didn't write the change, on the model Sumeet's current instructions name".
