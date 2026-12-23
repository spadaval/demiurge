---
schema: atelier.item
schema_version: 3
id: worldcrafter-mnhn
title: Remove Git, document snapshots and the old checkpoint machinery
status: in_review
mission: worldcrafter-cele
labels: []
priority: high
blocked_by:
- worldcrafter-0e3x
implementers:
- thread:delegated-task:command%3Amcp%3A31e28896-dc37-4481-b49c-86397fd85774%3Adelegate-task%3A4f685b99-de66-4f20-98d2-b29edb009022
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T03:00:51.527Z
---

## Goal

One system keeps the past, so there is one thing to understand, test and back up. Every new kind of record no longer has to prove it survives Git.

## Done when

- [x] Opening a world as its writer removes the old data `architecture.md` lists under "Old Git data": Git objects, snapshots and their content, the Recovery list, `refs` and `working`. A read-only tab removes nothing, with a test. A fixture world made by the build that was live before the mission keeps every current record, every change the log recorded and every version the log recorded with its name, archive state and proposal note, compared before and after. That holds for a world that goes straight from the live build, or from worldcrafter-psh6's, to this one. Removal that fails or stops halfway leaves a world that opens and saves, and finishes on the next open.
- [x] `isomorphic-git`, `buffer`, the build workaround for them in `app/vite.config.ts`, the repository, bundle and Git code are gone. Nothing reads Git objects.
- [x] Documents no longer write snapshots. The promises they made still hold and are tested against the log: select-all and delete can be recovered after a save, accepting AI text and repair on load can be reversed, and a document replaced by sync can be brought back (agree with worldcrafter-ezlm's lead what remains of this once sync sends the log). World files that contain snapshots still open, and their snapshots are not brought in.
- [x] The guard against opening another world's storage still works.
- [x] Every test outside `src/history/` that used Git to show its records survive now shows it with versions and a world file with history. The report lists them.
- [x] Nothing writes archived regenerations any more: the `ai_provenance_archived` records and `replaces.content` that `app/src/generate/generator.ts` writes on regenerating and on accepting. The replaced text already stored is deleted with the old data, in the writer's tab, as decision 7 says, and **Earlier regenerations** leaves the writing tools. A record is deleted whole only if nothing else reads it; one that still says which request wrote accepted text keeps that. Passage alternatives and worldcrafter-2zwj's alternatives are untouched, with a test.
- [x] `retention.ts` and its thinning rule are gone. worldcrafter-3z9j's lead has been told that worldcrafter-ey04 has nothing left to do, and drops it.
- [x] Docs describe one history. `docs/rebuild/history.md` replaces the Git page, and no living doc still tells anyone to use bundles or snapshots.
- [x] The report says how many lines and how many kB of the built app went.
- [x] `cd app && bun run check` passes.

## Scope

In: removal, and moving test coverage. Out: new features.

## Report

A world now has one history. The first time its writer opens it in this build, everything Git, the document snapshots and the regeneration archive left behind goes, after its versions have been carried into the log. **`DB_VERSION` stays 13.** The deletion can't be undone: reverting this commit brings the code back, not the data.

### What the build deletes from a world

1. `gitObjects`: every Git object.
2. `snapshots` and `snapshotContent`: every separate copy of a document.
3. In `revisions`: the `op:*` rows (the Recovery list), `refs` (Git's list of versions) and `working`. `creationToken` stays, and so does any key it doesn't know.
4. In annotations:
   - `replaces.content`, and `archived.content` on archived records;
   - the raw output (`text`, `received`, `logprobs`) of an archived record whose reason is "replaced", unless its segment is still in the document or in a passage version;
   - an archived "replaced" record that names no request, whole.

### Choices to judge

- **The stores are cleared after opening, not deleted in an upgrade step.** An upgrade that fails keeps the world shut, and it also runs in a read-only tab. Clearing can fail or stop halfway and finish on the next open. With no new `DB_VERSION` the deploy can still be reverted, and worldcrafter-tpzx can take 14 without either step knowing of the other. The empty stores stay in the schema; a later upgrade could drop them.
- **Git's list goes only after step 13 has read it.** Step 13 runs in the upgrade, before a world opens. `removeOldHistory` also refuses that list unless the log says the carry ran.
- **The replaced text is still in the log.** Clearing it is a recorded change, "Removed old copies of regenerated text", because sync and undo read those records. So the log keeps what it had recorded of that text, including in this change, and undoing the change brings it back until the next open. Taking it out of the log would break the rule that everything recorded survives.
- **It looks on every open by the writer**, because another version or a world file can bring such copies back. That reads all annotations once at startup. I didn't measure it on a large world.
- **A document outside the schema** is repaired as it opens, and storage keeps the original until something is saved. That save records the original exactly as it was stored, in the same transaction, or fails. Undo won't put back content the editor can't open, so the original can be read from the log but not restored with a button.
- **A full disk no longer makes a document read-only.** It opens, the page says "Not saved", and saving is retried with the edits kept. The stored text stays as it was.
- **World files** still carry `records.snapshots` as an empty list, because older builds refuse a file without it. A file that has snapshots opens, whatever their reason, and they aren't brought in.

### Sync and other items

- `app/src/sync/client.ts` is untouched. Its `sync_conflict` snapshot path was already gone, as the sync mission's lead confirmed. The reason value, its tests and its docs are removed here.
- `retention.ts` is gone, so **worldcrafter-ey04 has nothing left to do**. I haven't dropped it or told its mission. The lead of this mission does that.

### How it was checked

- `old-git-data.test.ts` and `old-history.test.ts` open fixture worlds made by the builds at `DB_VERSION` 10, 11, 12 and 13 and compare them store by store before and after: current records, log changes, and each version's name, archive state and note. They also fail the deletion at each step, close the world halfway, and open it as a reader. Two fixtures are new: `world-v10-regenerated.json` and `world-v13.json`, each written by those builds' own code.
- I also put all five fixture worlds into real Chrome and opened them with the built app. The old stores were empty afterwards. No current record or log entry was missing or changed, except the regeneration records above. That was a one-off script and isn't in the repository.
- `bun run check` passes with 5,095 tests, and so do all seven `check:*` trials. `measure:history` still gives 118 MB for a year of log.
- **Not checked:** a real writer's world, or one large enough to show how long the clearing takes.

### Tests that used Git

These now show their records surviving with versions and a world file with history:

- `agent/proposals`, `context/request-explanation`, `manuscript/download`
- `story/containers`, `story/trash`, `story/scratchpad`, `talk/scratchpad`
- `trees/round-trip`, `sync/client`
- `storage/discussion-version`, `storage/change-log`, `storage/compatibility`, `storage/history-upgrade`, `storage/read-writing`
- `app/world-management`, `app/world-startup`

Dropped, because they tested only removed code:

- Five Git checkout tests in `history-upgrade.test.ts`: starting a version's log, a version that changed while away, adopting one, a restore of annotations only, and a checkout that fails. `versions.test.ts` and `undo/world.test.ts` cover versions and restoring on the log.
- The Git tree format and naming tests in `trees/round-trip.test.ts`.
- The Git case of the older-writer loop in `world-management.test.ts`.

The fixture `lighthouse.bundle` went with them. It held the world of `lighthouse-v3.json` as a Git checkpoint.

### Size

- **Lines:** 4,852 removed and 1,781 added over the whole change. Without tests, fixtures and `bun.lock`, about 2,300 removed and 400 added, docs excluded.
- **Built app:** 5.3 kB less JavaScript (2,268.6 kB to 2,263.3 kB; 1.5 kB less gzipped). Most of the saving had already come with worldcrafter-0e3x, which stopped the app loading the Git code. The build before that, `56d32263`, had a 141 kB chunk for it, loaded only when Versions was opened.
