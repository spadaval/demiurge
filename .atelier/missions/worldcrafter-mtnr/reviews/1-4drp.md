---
schema: atelier.review
schema_version: 3
round: 1
commit: b58c4fcee293cae79ba2e584c134e8f8c56beee7
reviewers:
- thread:delegated-task:command%3Amcp%3A56631e43-5197-43f3-a4ff-116917bcbb02%3Adelegate-task%3A78e4721a-9c56-47db-8ebf-0b118948bd83
model: gemini-4-neon
verdict: changes
created_at: 2026-12-25T01:52:36.383Z
---

## Summary

I reviewed the mission plan at `b58c4fcee293` (`mission.md`, `architecture.md`, `decisions.md`, `docs/shaping/version-model.md`, `docs/glossary.md`, and the five planned items: `worldcrafter-qmmy`, `worldcrafter-9xrl`, `worldcrafter-6sjz`, `worldcrafter-x09s`, and `worldcrafter-5vtw`, plus `worldcrafter-giw1` as a dependency) and cross-checked every architectural claim against the codebase in `app/src/storage/`, `app/src/sync/`, `app/src/undo/`, `app/src/worker/`, `app/src/generate/`, `app/src/app/`, and `app/migrations/`. I did **not** read `.atelier/missions/worldcrafter-mtnr/reviews/1-ohn3.md` before writing this review or issuing my verdict.

**Size**
- **Complexity:** high — spans cross-version three-way merge with per-pair bases, multi-version sync across storage/client/Worker, a movable Main pointer across ~10 call sites, cross-version single-change cherry-picking, and push/pull state fingerprinting with D1 and IndexedDB schema changes.
- **Value:** high — eliminates data loss in "Use this version as Main", unblocks syncing every version (`worldcrafter-9xrl`), enables non-destructive Main switching and merging, and closes the silent-divergence gap in the sync prototype bar.
- **Risk of merging it:** high — wrong base storage breaks replay, rebase, backups, or multi-device merges; moving Main under the current `architecture.md` list silently overwrites API keys/model settings and scrambles open tabs; an inconsistent fingerprint design either fails its own test or blows its latency budget.

The overall direction and item split are well-justified (each item maps cleanly to an explicit part of the approved Outcome, so no `Shrink:` or `Reject:` is warranted), and putting `worldcrafter-qmmy` first as the walking skeleton is the right sequencing. However, two critical architectural assumptions in `architecture.md` and `worldcrafter-6sjz` contradict the current code and will break storage/sync or clobber user settings if built as written, and four important design gaps in `worldcrafter-5vtw`, `worldcrafter-9xrl`/`6sjz`, `worldcrafter-qmmy`, and `worldcrafter-x09s` need to be settled in the plan before implementation starts.

## Finding 1: Critical: Merge-base storage assumption in `architecture.md` breaks `start` invariants and omits pair-wide cross-version/cross-device lookup

Recommendation: fix now

`architecture.md` ("Where a base can be kept") assumes `worldcrafter-qmmy` can store a merge's base in `historyStates` under `[device, seq, collection, key]` "the same way" as a `start` entry and that `storage.sync.details` will therefore carry it over sync automatically (`Assumption: a merge can store its base the same way, with the entry that records the merge`).

In the current codebase, that assumption does not hold for four reasons:

1. **A merge entry cannot be `kind: "start"`.** `replayTo` (`app/src/storage/indexeddb-history.ts:555-580`), `readRecordAt` (`indexeddb-history.ts:631-650`), and `asDifferences` (`app/src/sync/combine/stored.ts:116-148`) treat a `start` entry's `historyStates` snapshot as the **target version's state after that entry**, whereas Decision 4's merge base is the **source version's state** (not the target's post-merge state). Moreover, `undoChange` requires an `edit` entry's `records` to undo part-by-part, and `rewrite` (`app/src/storage/indexeddb-sync.ts:445-449`) deletes `["start", ...]` and its `historyStates` rows whenever a `start` entry is rebased into an `edit` (which happens if a device merges offline while another device edits the target version).
2. **An `edit` entry's attached state does not travel or survive maintenance paths today.** `readDetails` (`app/src/storage/indexeddb-sync.ts:183-189`) only reads `historyStates` for `entry.kind === "start"`; `checkReceived` (`app/src/storage/sync-store.ts:295-298`) throws if `starts` names any non-`start` entry; `receive` (`indexeddb-sync.ts:502-506`) writes `["start", device, version, seq]` into `historyMeta` (which would poison `findStart` / `replayTo`); `renameDevice` (`indexeddb-sync.ts:536-550`) only migrates `historyStates` rows indexed under `["start", was, ...]`; and `readArchive` / `restoreArchive` (`app/src/storage/indexeddb-versions.ts:418, 520-585`) only back up and restore `start` and `parked` states.
3. **The base belongs to the `(parent, child)` pair across both versions' logs, not to one version.** Merging `child -> parent` writes an entry in `parent`'s log, while merging `parent -> child` writes an entry in `child`'s log. After `V -> M` (base S1 recorded on `M`) and `M -> V` (base S2 recorded on `V`), a subsequent `V -> M` must read S2 from `V`'s log, and undoing Merge 2 (on `V`) must fall back to S1 from `M`'s log. Checking whether a merge entry was undone also requires `undoState` (`app/src/undo/undo.ts:182`) to take a `version` parameter, because today it calls `storage.history.entries(undoId(...))` on the active version only.
4. **Cross-device ordering and newly opened devices.** Once `worldcrafter-9xrl` lands, two devices may merge the same pair in opposite directions; deciding which non-undone merge base is newest requires server-revision order (plus local `seq`), not single-device `seq`. And a device that just ran `openWorld` does not have historical `start` or merge-base states until `fetchLog` finishes.

If `worldcrafter-qmmy` builds on the current `architecture.md` assumption, it will either corrupt replay/rebase/backups or require a storage-format rewrite in `worldcrafter-9xrl`.

**Fix:** Replace the assumption in `architecture.md` and `worldcrafter-qmmy` with an explicit storage contract before `worldcrafter-qmmy` starts: keep merge entries as `kind: "edit"`, store merge bases under a distinct key/index from `start` (e.g., `["merge-base", ...]` in `historyMeta`/`historyStates`, ignored by `findStart`/`replayTo` and preserved across `rewrite`, `renameDevice`, and `readArchive`/`restoreArchive`), extend `EntryDetails`/`ReceivedEntries`/`WorldHistory` with a separate `bases` field in `worldcrafter-9xrl` (or up front), resolve the active base for a `(parent, child)` pair by checking both versions' merge entries in order while skipping entries undone in their own version (adding `version` to `undoState`), and define the behavior when a newly opened synced device attempts to merge before `fetchLog` completes.

## Finding 2: Critical: Changing `generate/shared-settings.ts` and `draftTabs` to follow movable Main (`worldcrafter-6sjz`) will clobber API keys/model settings and scramble open tabs

Recommendation: fix now

`architecture.md` ("Where `main` means Main") and `docs/shaping/version-model.md` ("Main") list `generate/shared-settings.ts`, `draftTabs` (`app/src/app/history-session.ts:155`), and upgrade step 13 (`createVersions` in `app/src/storage/indexeddb-versions.ts:91`) as places to update from `MAIN` (`"main"`) to the movable Main label, and `worldcrafter-6sjz`'s Scope includes "every place that reads the ID `main` to mean Main (`architecture.md`, 'Where `main` means Main')". Criterion 5 also requires a test or lint rule banning `MAIN` to mean Main.

Three entries on that list break if switched to the movable Main label:

1. **Stale API keys and model settings (`app/src/generate/shared-settings.ts:69-79`, `app/src/storage/change-log.ts:334`).** `MODEL_SETTINGS_KEY` (`"story-identities/settings/models"`) starts with `STORY_IDENTITY_PREFIX`, so `stateOf` includes it in every version's `WorldState` and `createVersion` copies it into every fork (`indexeddb-versions.ts:238`). If a writer forks version `V`, later updates their API key, providers, or agent defaults on Main, and then makes `V` Main (which Criterion 5 requires to write no record of the world), `V` still holds the stale `MODEL_SETTINGS_KEY` from when `V` was forked. If `shared-settings.ts` switches to read/write whichever version is currently Main, `take()` on synced devices will silently overwrite current API keys and model settings with `V`'s old snapshot.
2. **Open tabs lost or swapped (`app/src/app/history-session.ts:155`).** `draftTabs(store, id)` uses unprefixed localStorage keys when `id === MAIN` and `${key}:${id}` otherwise. That is a per-version storage-key convention, not a check for which version is Main. Changing it to check the movable Main pointer violates `worldcrafter-6sjz`'s own Out-of-scope ("renaming ... any stored key") and causes the new Main to open the old Main's tabs while the old Main loses its tabs.
3. **Historical upgrade step 13 (`app/src/storage/indexeddb-versions.ts:91-155`).** `createVersions` / `renameToMain` migrates pre-log Git worlds where the initial version ID is `"main"`. Changing a historical DB upgrade step is unnecessary and risks breaking upgrades of old databases. (Similarly, `history-file.ts:183` must keep opening older backups that lack a separate `main` pointer by defaulting to `MAIN`.)

**Fix:** Update `architecture.md` ("Where `main` means Main"), `docs/shaping/version-model.md`, and `worldcrafter-6sjz` to explicitly exclude storage-key and legacy-upgrade sites (`draftTabs`, upgrade step 13, and fallback default in `history-file.ts`) from the movable-Main rule and Criterion 5's lint/test check. Decide where `MODEL_SETTINGS_KEY` lives once Main can move (e.g., anchored to the fixed `"main"` version ID or moved to world-level sync metadata outside per-version `WorldState`) so moving Main can never roll back API keys or model settings.

## Finding 3: Important: `worldcrafter-5vtw` (fingerprint) has a contradiction between Criterion 8's test, its 5 ms budget, and the running-XOR design, and misses drift on push

Recommendation: fix now

Criterion 8 (`mission.md`) requires:
> "A test changes one record of a device's agreed copy behind sync's back. The next sync stops for that world and says why, and syncing a world that agrees costs no more than 5 ms longer at the median, on the world of `bun run measure:history`."

Meanwhile `docs/shaping/version-model.md` ("A fingerprint on each push") proposes:
> "Each push carries a fingerprint of the version's agreed records as the push leaves them. The server stores it beside the revision. A device that has applied a pull works out its own and compares. ... A running sum of the record hashes avoids hashing the whole world at each sync: take out a record's old hash and add its new one."

There are two concrete problems with this combination:

1. **A cached running XOR will fail Criterion 8's test unless it re-reads the whole world.** If a device maintains a running XOR updated inside `putAgreed` when sync writes records, changing an untouched record in `syncRecords` behind sync's back never changes the cached XOR — so the next sync will not detect it unless that exact record happens to be touched by the next push. Conversely, scanning and hashing every agreed record on a year-old world (~4 MB in IndexedDB) on every sync is directly in tension with the 5 ms median budget.
2. **Comparing only on pull does not stop a drifted pushing device.** If Device A's agreed copy drifts and Device A pushes, the server blindly records Device A's drifted fingerprint without verifying it; Device A continues syncing with no error, and only a later pull on Device B notices a mismatch without knowing which device drifted. If a push also carries the version's `base` fingerprint (before the push) and the server checks it against the previous revision's stored fingerprint for that version, a drifted device is caught immediately on push as well as on pull.

**Fix:** Reconcile Criterion 8 and `docs/shaping/version-model.md` before `worldcrafter-5vtw` is specified: clarify whether the fingerprint is computed incrementally inside `putAgreed` (which catches replay/combine bugs within 5 ms, and should be tested by corrupting the agreed copy of a record touched by sync or injecting a replay bug) or over a full scan (and adjust the latency budget or run full verification out of the hot path). Also check the pre-push (`base`) fingerprint on the server against the previous revision's stored fingerprint for that version so a drifted device stops on push as well as on pull.

## Finding 4: Important: Multi-version sync (`worldcrafter-9xrl`) and movable Main (`worldcrafter-6sjz`) omit the server/client contract for multi-version pushes, `openWorld` metadata, and per-version `syncRecords`

Recommendation: fix now

Checking `app/src/sync/protocol.ts`, `app/src/sync/client.ts`, `app/src/worker/worlds.ts`, and `app/src/storage/indexeddb-sync.ts` shows four load-bearing pieces that `architecture.md`, `worldcrafter-9xrl`, and `worldcrafter-6sjz` do not yet account for:

1. **A push currently carries a single `version` (`protocol.ts:147`, `worlds.ts:288`), while `nextEntries` (`client.ts:242-261`) returns entries across all versions.** Criterion 6 requires syncing when a device switches versions offline with unsent changes in more than one version. `push` must either split pushes at version boundaries or carry per-version record groups (which also determines how `worldcrafter-5vtw`'s per-push fingerprint works).
2. **`openWorld` / `downloadWorld` (`client.ts:898-985`) runs before `fetchLog` and currently fetches only hardcoded `version: MAIN`.** Once every version syncs (`worldcrafter-9xrl`) and Main can move (`worldcrafter-6sjz`), a device opening a world from the server has no way to know which version is Main, what other versions exist (names, archive state, parent `from`), or how to download their records before `fetchLog` finishes — because the server (`app/migrations/`, `worker/worlds.ts`) has no table, column, or response field for version metadata or the Main pointer.
3. **Migration authority and planning.** `architecture.md` ("Seams") says "Only worldcrafter-5vtw, and perhaps worldcrafter-9xrl, add one [migration]", and `worldcrafter-6sjz` mentions no migration. Storing the version list and movable Main pointer on the server so `openWorld` can immediately open the actual Main version will almost certainly require a D1 migration in `worldcrafter-9xrl` or `worldcrafter-6sjz` (which touches the live-DB Authority boundary).
4. **Per-version agreed records require an IndexedDB schema change.** `syncRecords` in `app/src/storage/indexeddb-sync.ts:6, 134, 205` is keyed `[collection, key]` without `version`. Storing agreed records per version in `worldcrafter-9xrl` needs an additive IndexedDB upgrade step (e.g., migrating existing rows under `[MAIN, collection, key]` or adding a per-version store), which is not listed in `architecture.md`.

**Fix:** Add a concise sync-contract section to `architecture.md` (and note the migration / IDB upgrade in `worldcrafter-9xrl` and `worldcrafter-6sjz`) covering: single-version vs multi-version push framing, how version metadata and the movable Main pointer are stored on the server and fetched by `openWorld` before `fetchLog`, and the additive IndexedDB upgrade for per-version `syncRecords`.

## Finding 5: Important: `worldcrafter-qmmy` does not specify how the Versions dialog merges into a non-open version, and `worldcrafter-6sjz` does not specify the old Main's display name

Recommendation: fix now

Two user-facing / storage boundary details are underspecified in the items:

1. **Writing a merge into a non-open version (`worldcrafter-qmmy`).** `storage.batch()` only writes to the currently open (`active`) version (`app/src/storage/indexeddb-history.ts:255`), while non-open versions live in `historyStates["parked", ...]`. `worldcrafter-qmmy` requires "the Versions dialog offers both" directions (child into parent and parent into child), but its Scope lists only `app/src/undo/`, `app/src/storage/`, and `app/src/app/versions-dialog.tsx` — omitting `app/src/app/history-session.ts` (which `makeMain` currently uses for a reload-and-apply `VersionTicket` when Main is not open). Either the dialog only offers merging **into the open version** (so each direction is offered when its target is open), or it adds a merge `VersionTicket` in `history-session.ts`, or storage adds a parked-version write path.
2. **Display name of the old Main (`worldcrafter-6sjz`).** Today `mainVersion` (`app/src/storage/versions.ts:144`) sets `id: "main", name: "Main"`, and `editVersion` (`versions.ts:154`) forbids renaming or archiving `id === MAIN`. When another version (say `"Space Elves"`) becomes Main, the old version (`id: "main"`) stays as an ordinary version still literally named `"Main"`. Without deciding how the movable `Main` label relates to `WorldVersion.name` (e.g., a badge/role separate from `name`, what the original version is called once Main moves, and making the *current* Main unarchivable while allowing the old `"main"` to be renamed/archived), the UI will show two things that look like Main.

**Fix:** Clarify in `worldcrafter-qmmy` whether merging always targets the currently open version (or uses a `history-session.ts` reload ticket when targeting a non-open version), and clarify in `worldcrafter-6sjz` how the movable Main label is distinguished from `WorldVersion.name` and how rename/archive guards move from `id === MAIN` to the current Main version.

## Finding 6: Important: `worldcrafter-x09s` has conflicting mechanisms across docs, breaks on list parts under plain `before === now`, and collides on world-wide `undo-reports`

Recommendation: fix now

1. **Contradictory algorithm between documents.** `docs/shaping/version-model.md` ("Later") says cherry-picking feeds the version's real entries into `rebase`, whereas `decisions.md` Decision 6 and `worldcrafter-x09s` Scope say "applying one change's parts to another version, where each part still says what the change found, and listing the rest" (part-by-part `before === now`, like `planUndo` in reverse).
2. **List parts break under naive `before === now`.** For an agent turn that inserts or deletes a paragraph or scene (the primary case in Criterion 7), the entry's `order` / `sceneOrder` / `children:*` / `beats` / `branches` part stores the entire ID list `before` and `after`. If the target version added or removed *any* other paragraph in the same document since the fork, `target.order !== change.before`, so plain part equality refuses to insert the agent's paragraph even when there is no real clash. Cherry-picking a single change requires list-aware merging (as `restoreList` in `app/src/undo/plan.ts:154` or `mergeList` in `app/src/sync/combine/lists.ts` does).
3. **Reusing the same `change` ID across versions collides in `undo-reports`.** Decision 6 says the brought-across change "keeps its change ID, its author and its request." While `historyChanges` is keyed `[device, version, id]`, `app/src/undo/undo.ts:208` stores undo reports in `agentRecords` (which is world-wide, not per version) under `undo-reports/${await hashRecord(undo)}` where `undo` is `undo/1/${change}` with no `version`. Undoing the same change ID in both versions causes one `UndoReport` to overwrite the other. (Similarly, `dismissMarks` in `app/src/undo/agent-marks.ts:165` keys dismissals by `[block, change]` across all versions; decide whether cross-version mark dismissal is intended.)

**Fix:** Reconcile `docs/shaping/version-model.md` with Decision 6 on the cherry-pick mechanism, note that list parts (`order`, `sceneOrder`, `children:*`, `beats`, `branches`) need list-aware application rather than exact `before` equality, and scope `reportId` in `app/src/undo/undo.ts` by version (or give the applied change a fresh ID with a provenance link) so undoing the same change in two versions cannot collide.

## Finding 7: Useful: Using `gainedTalk` for bidirectional merges (`worldcrafter-qmmy`) duplicates diverged conversations on round-trip merges

Recommendation: defer

`worldcrafter-qmmy` specifies "Conversations follow `gainedTalk`", and `architecture.md` instructs taking `talkRecords` out before calling `rebase`. If both `M` and `V` reply to topic `T`:
1. Merging `V -> M` via `gainedTalk` creates a copy topic `T~<V.id[:8]>` ("... (from V)") in `M`.
2. A later reverse merge `M -> V` via `gainedTalk` sees `T~<V.id[:8]>` is absent from `V` and copies it back into `V` — duplicating `V`'s own messages beside `T` while also creating `T~<M.id[:8]>`.

Meanwhile, `app/src/sync/combine/talk.ts` (`mergeDiscussion`, already inside `rebase`) combines diverged discussions cleanly into one topic without creating `~<id>` copies, and writing its output beside the `planOf` writes (just as conflicts are written separately) preserves the rule that undo never removes conversations.

**Suggestion:** Consider letting `rebase`'s `mergeDiscussion` handle `talkRecords` (written outside `planOf` so undo leaves conversations alone), or if `gainedTalk` is kept for `worldcrafter-qmmy`, guard it against copying `~<targetId>` copies back into their originating version.

## Finding 8: Useful: Undoing a merge leaves conflict records listing the exact text that is now back in place

Recommendation: defer

`docs/shaping/version-model.md` notes that undoing a merge leaves conflict records listed until dismissed, as sync does. Because a version merge puts `V`'s text in place and lists `M`'s text in the conflict record, immediately undoing the merge restores `M`'s text in place while leaving the conflict record open with `M`'s identical text. `listConflicts` (`app/src/sync/conflicts.ts:55-76`) does not filter out listed texts that equal `now`, so the Conflicts screen will offer to replace text `"X"` with `"X"`.

**Suggestion:** When implementing `worldcrafter-qmmy`, either have `listConflicts` / `openPart` suppress listed texts equal to `now` (while keeping the conflict record intact so a subsequent re-merge still works) or verify how the Conflicts screen renders a self-matching entry after merge undo.
