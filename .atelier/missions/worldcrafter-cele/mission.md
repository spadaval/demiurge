---
schema: atelier.mission
schema_version: 3
id: worldcrafter-cele
title: Every change is recorded and any one can be undone, in one history that replaces Git
status: done
labels: []
lead: mcp:launch:3227361d8fced228a9d007786d0efd976c6938679018995372f3e39e786c6735
planners:
- dfb4ff46-665c-48b4-90b6-a58dcbe4805c
ready: null
created_at: 2026-12-23T03:00:43.860Z
---

## Why

Sumeet asked for this on 2026-12-22. The aim, first stated on 2026-12-16, is to make it easy to roll back and move between versions, so that the AI can act freely without an approval step in front of it: "easy reverts beats an approval flow in almost all circumstances."

Demiurge can't do that yet. Its Git history versions the whole world about once a minute, so undoing one thing the agent did also throws away everything written since. Four separate systems keep the past (editor undo, document snapshots, Git checkpoints and an archive of regenerated text), and two of them have no screen. Git was chosen so that a world could be an ordinary repository, on GitHub or edited by outside agents. Sumeet doesn't want either: "let's just get rid of git."

## Outcome

Demiurge keeps one history. Every saved change is recorded as it happens, with who made it, what asked for it, and what each paragraph or record said before and after. Nobody has to make checkpoints.

When the agent changes something, it is simply done, and one line says what changed, with **Show** and **Undo**. Any change can be undone later without losing newer work. A writer can open the history of a scene, an article or a single paragraph and take back any earlier wording. They can name a moment, start another version of the world from it, or return to it.

Alternatives stay separate from history. Passage alternatives and story trees are choices the writer still has, so they are part of the work. History records what happened to them, like everything else.

Git, document snapshots and the regeneration archive are gone. A world keeps everything it holds now and everything recorded since the log began. Its older checkpoints, Recovery list and snapshots are deleted without being converted, which Sumeet approved on 2026-12-23.

## Success criteria

1. **Nothing escapes the log.** A test over every storage write path, on memory and IndexedDB, shows that each write to the world lands in the log in the same transaction, or neither lands. Replaying a long random run of edits, with the writer and the agent taking turns, reproduces the world exactly after every save. Stored requests and agent sessions are kept as they are and not replayed (decision 4).
2. **Undo keeps newer work.** Tests undo an agent run over several scenes and story records after later edits to other paragraphs, to the same paragraph, to a record it created and to one it deleted. Later work is byte-for-byte unchanged, and whatever couldn't be undone is listed with its older text. Undoing the undo brings the change back.
3. **It works in an open editor.** Undoing a change to an open scene keeps typing that wasn't saved yet and needs no reload.
4. **Any paragraph explains itself.** For text a model wrote or changed, the writer can reach the request that produced it from the paragraph.
5. **Removing the old data harms nothing.** A fixture world made by the build that was live before this mission, with several versions and snapshots, is upgraded through every build of the mission. Afterwards every current record and every change the log recorded is intact, the versions the log recorded are all there, and the Git objects, Recovery list and snapshots are gone. A failed or interrupted removal leaves the world usable.
6. **Backups carry history.** A world file with its history restores into a fresh browser with every version and change. World files from earlier formats still open.
7. **It stays small and quick.** On a simulated year of heavy writing, the log takes less space than the snapshots and Git objects today's build keeps for the same writing, and saving a scene takes no more than 20 ms longer at the median. The figures are recorded in `docs/rebuild/history.md`.
8. **Git is gone.** `app/package.json` has no Git library, and no code reads Git objects.
9. **The agent edits prose directly.** Asked to change something across three scenes, it does so without an approval step, and one Undo reverses all of it.
10. `bun run check` passes on each item and on assembled master. Local Chromium trials cover 320, 860 and 1,400 pixels with keyboard and simulated touch. PRODUCT.md, DESIGN.md and `docs/rebuild/` describe the result.

**For Sumeet to judge:** whether undo feels safe enough to let the agent loose on a real scene, and whether the history is readable instead of a wall of entries.

**Not proven when this closes:** behaviour on Sumeet's own worlds before he opens them, physical phones, Safari, and history shared between devices.

## Scope

- **Walking skeleton.** worldcrafter-psh6 records every change. worldcrafter-cphx undoes one and shows it after an agent run. Both are useful before anything old is touched.
- **History the writer can read.** worldcrafter-m1ro shows the history of a document and a paragraph.
- **Regenerating.** worldcrafter-2zwj keeps the earlier text as an alternative.
- **Agent edits.** worldcrafter-yx9v lets the agent change prose directly. It follows worldcrafter-2zwj because both change the open editor and how AI text is traced.
- **Replacing Git.** worldcrafter-0e3x moves Versions and backups onto the log. worldcrafter-mnhn then removes Git and snapshots, their data and what only they needed. worldcrafter-x81a, which would have converted old history, is dropped (decision 7).

Out of scope:

- Merging simultaneous edits to one paragraph, and several people writing at once (decision 5).
- Sending history between devices. Sync isn't switched on yet (worldcrafter-zvj0).
- Merging two versions of a world automatically.
- Outside agents reaching a world through MCP. That is backlog item worldcrafter-76it.
- Replacing the accept step in Scratchpad Process and Bookkeeping. Undo makes that possible, and it is a separate choice for Sumeet. Story trees drop theirs in their own mission (worldcrafter-n5hu), once worldcrafter-cphx lands.

Story trees (worldcrafter-n5hu) can carry on beside this. Its criterion 2 asks for a Git bundle round trip. Once worldcrafter-mnhn lands, a world file with its history takes that place.

Snapshot thinning in worldcrafter-3z9j (its item worldcrafter-ey04 and the retention part of its Outcome) stops mattering once snapshots go. That mission's lead decides what to do with it.

The choices behind this are in [decisions.md](decisions.md), and what was checked in the code is in [architecture.md](architecture.md).

## Authority

Sumeet set the direction on 2026-12-22: one fine-grained history, alternatives kept apart from it, and Git removed. The lead makes reversible engineering and layout decisions within `DESIGN.md`.

Removing Git is approved. On 2026-12-23 Sumeet approved deleting each world's old Git history, Recovery list and document snapshots without converting them, as decision 7 now says. A world's current records and everything the log has recorded must survive. Ask Sumeet before any other deletion of writing or history, before spending on models or using credentials, and before widening the scope. Tests use simulated providers. No dev servers, watches or skipped checks.

## Result

All seven items are merged and live, and the lead ran the assembled build at master `0bfca293` on 2026-12-23: `cd app && bun run check` passed with 5,095 tests, `bun run build` passed, and all seven browser trials passed (`check:first-prose`, `check:regenerate`, `check:settings`, `check:story-trees`, `check:undo`, `check:history`, `check:versions`). worldcrafter-x81a was dropped: Sumeet chose to delete old Git history instead of converting it (decision 7).

1. **Nothing escapes the log.** Met by worldcrafter-psh6, in `app/src/storage/change-log.test.ts` and the storage contract tests on memory and IndexedDB, which pass on the assembled build.
2. **Undo keeps newer work.** Met by worldcrafter-cphx, in `app/src/undo/undo.test.ts`, `plan.test.ts` and `workspace.test.ts`. worldcrafter-m1ro later made undo keep a paragraph the writer has since made versions of, and list it.
3. **It works in an open editor.** Met by worldcrafter-cphx. `bun run check:undo` shows it in Chrome at 320, 860 and 1,400 px.
4. **Any paragraph explains itself.** Met by worldcrafter-m1ro (paragraph history with its request) and worldcrafter-yx9v (the mark on agent-edited paragraphs). `bun run check:history` passes.
5. **Removing the old data harms nothing.** Met by worldcrafter-mnhn, in `app/src/storage/old-git-data.test.ts` and `versions-upgrade.test.ts`, on fixture worlds made at `DB_VERSION` 10, 11, 12 and 13. Versions only Git knew are gone, as decision 7 says. The replaced regeneration text is cleared from annotations but stays in the change log as the earlier value of that change.
6. **Backups carry history.** Met by worldcrafter-0e3x, in `app/src/storage/world-file.test.ts`: format 8 carries every version and change, and formats 1 to 7 still open. Importing a file with history was not tried in Chrome. A backup doesn't carry the notice that names dropped versions.
7. **It stays small and quick.** `bun run measure:history` on the assembled build: a simulated year adds 117.7 MB to the log, against 314 MB for the snapshots and Git objects it replaced. Saving a scene takes 0.7 ms longer at the median for 2,000 words and 1.2 ms for 10,000. The figures are in `docs/rebuild/history.md`.
8. **Git is gone.** `app/package.json` names no Git library and `app/src/history/` is deleted. `gitObjects` is named only where the store is created for old upgrades and cleared.
9. **The agent edits prose directly.** Met by worldcrafter-yx9v, in `app/src/agent/prose-tools.test.ts` and `app/src/undo/workspace.test.ts`: three scenes, no approval step, one Undo. Only simulated models were used.
10. **Checks and docs.** `bun run check` passed on each item and on the assembled build, and the trials cover the three widths. PRODUCT.md, DESIGN.md and `docs/rebuild/` were updated by each item.

**Review.** Gemini reviewed worldcrafter-psh6 with Grok and reviewed worldcrafter-cphx. Gemini's quota then ran out and Codex was out all week, so the other five items were reviewed by Grok 4.6 alone. worldcrafter-0e3x and worldcrafter-mnhn each had a second Grok thread reading only for data loss, which is two reads and not two labs.

**Left for later:** worldcrafter-ulk3, worldcrafter-g3nh, worldcrafter-ouwz, worldcrafter-bmku and worldcrafter-o9xv.

**Still for Sumeet to judge, and not proven:** as listed under Success criteria. No real model and no real world of Sumeet's has run on this build.

## Plan responses

- 1-abf2.1: fixed in 4042c3f0c5667839a83b715156ea0764e4b56467
- 1-abf2.2: fixed in 4042c3f0c5667839a83b715156ea0764e4b56467
- 1-abf2.3: fixed in 4042c3f0c5667839a83b715156ea0764e4b56467
- 1-abf2.4: fixed in 4042c3f0c5667839a83b715156ea0764e4b56467
- 1-bujg.1: fixed in 4042c3f0c5667839a83b715156ea0764e4b56467
- 1-bujg.2: fixed in 4042c3f0c5667839a83b715156ea0764e4b56467
- 1-bujg.3: fixed in 4042c3f0c5667839a83b715156ea0764e4b56467
- 1-bujg.4: fixed in 4042c3f0c5667839a83b715156ea0764e4b56467
- 1-bujg.5: fixed in 4042c3f0c5667839a83b715156ea0764e4b56467
- 1-bujg.6: fixed in 4042c3f0c5667839a83b715156ea0764e4b56467
- 1-bujg.7: fixed in 4042c3f0c5667839a83b715156ea0764e4b56467
- 2-eb71.1: fixed in 36399c691c2a645d581ccae9e25cf9c50dd6fb7a
- 2-eb71.2: fixed in 36399c691c2a645d581ccae9e25cf9c50dd6fb7a
- 2-eb71.3: fixed in 36399c691c2a645d581ccae9e25cf9c50dd6fb7a

## Authorization

- Go-ahead from owner for the plan at 9c936763a06a0db29bb6a47ccb8485150d500899, relayed by dfb4ff46-665c-48b4-90b6-a58dcbe4805c, 2026-12-23T03:15:47.358Z: yes to all, launch the Fable thread
- Go-ahead from owner for the plan at a783d41aa7ea4c46f56196f85cee780f5b751c78, relayed by mcp:launch:3227361d8fced228a9d007786d0efd976c6938679018995372f3e39e786c6735, 2026-12-23T05:13:59.205Z: Yes, deleting the old git stuff is fine. (2026-12-23, in the thread 'Sync impact of versioning', answering: Can the old Git history and snapshots be deleted? Your current worlds would stay, but their old versions, checkpoints and snapshots would be gone for good. Earlier that day: There's nothing in the app yet that matters. We'll skip the backups.)
