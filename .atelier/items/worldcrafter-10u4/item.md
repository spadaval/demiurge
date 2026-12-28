---
schema: atelier.item
schema_version: 3
id: worldcrafter-10u4
title: Promote Beat to storyRecords with typed links, legacy migration, and History/Undo/Sync support
status: changes_requested
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by:
- worldcrafter-8xec
implementers:
- thread:delegated-task:command%3Amcp%3A12ac496d-f9e9-4edb-8d9f-1595a8f8f0a5%3Adelegate-task%3A7995f166-65c3-46bb-a98e-81a4298e7b0f
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T06:56:39.521Z
---

## Goal

Promote `Beat` from untyped `annotations` into first-class typed `storyRecords` (`beat/<encodedSceneId>/<encodedBeatId>`, `Scene.beats`) while keeping `blockId -> beatId` anchors in `passage-beats:<documentId>` and preserving full History restoration, cross-collection Undo, item-by-item sync merge, Co-author `editProse`, and lossless legacy migration across open and closed scenes.

See [decisions.md](../../missions/worldcrafter-whvh/decisions.md) Fork 1 and [architecture.md](../../missions/worldcrafter-whvh/architecture.md) §§1, 2.2, and 3.

Owes mission criterion 3:
- Define `Beat` (`StoryRecordKind`: `"beat"`, ref `beat:<sceneId>/<beatId>`) with plain fields (`name`, `summary`, `purpose`, optional `learns`, `holdsBack`, `outdated`), optional `flashback?: boolean`, and optional typed refs (`depicts`, `pressures`, `reveals`, `implies`, `withholds`, `plants`, `paysOff`, `reliesOn`), plus `Scene.beats?: string[]`.
- Register `beat` and `Scene.beats` across all **9** core points AND every Beat-specific History/Undo/Sync consumer:
  - `undo/undo.ts:1732` (`beatsBack` checks scene-scoped `storyRecords` beats + legacy parts so restored paragraphs reattach cleanly without cross-scene ID collision or deleted-beat reattachment).
  - `undo/undo.ts:404` (`isEmptyPassages` treats non-empty `anchors` as non-empty even with `beats: []`).
  - `storage/change-log.ts:470-510` (continues splitting `anchor:<blockId>` when `beats: []`), `undo/plan.ts:446-451` (cross-collection beat + anchor undo coupling), `undo/describe.ts:383,438`, `undo/agreed.ts:180`.
  - `sync/combine/merge.ts` (item-by-item list merge for `Scene.beats` on `kind === "scene"`, matching `mergeSceneOrder`).
  - `agent/prose-tools.ts:451-523` (keep `{ version: 1, beats: [], anchors }` compatible so `editProse` never drops anchors).
  - `workspace/document-session.ts:94` (`SidecarWrites` / atomic `BatchWrite` saving `Scene.beats` alongside document + annotations on Ctrl+Z / Redo after `reorderBeats`).
  - `agent/proposals.ts:245-262` (`proposalSnapshot` omits empty `beats` array; legacy tool definitions unchanged).
- Implement shared `app/src/story/beats-migration.ts`:
  - Pure `mergeLegacyAnnotationBeats(story, annotations, tombstones)` read projection used across all readers so existing worlds' beats are immediately visible without writing on read.
  - Shared `ensureSceneBeatsMigrated(storage, sceneId)` invoked by EVERY beat-writing path (open editor, closed-scene Co-author write, simulation accept, commands) inside the same atomic batch, checking `storyRecords` tombstones so deletions never resurrect across offline sync.
- Update `app/src/sync/combine/trial-steps.ts` to exercise migrated `storyRecords` beats, `Scene.beats`, and anchors; update `docs/rebuild/history.md` and `docs/rebuild/sync.md`; run `combine-trial.ts` sweeps (zero new failures beyond pre-existing `worldcrafter-dgc0` seed 986, explicitly documented) and extended `d2b622d0` `sync-builds-trial.ts`.

## Ready for review

- [x] `Beat` (`StoryRecordKind`: `"beat"`, key `beat/<encodedSceneId>/<encodedBeatId>`, ref `beat:<sceneId>/<beatId>`) and `Scene.beats` are defined, parsed, validated, command-backed, and omitted on untouched worlds.
- [x] All 9 core registration points plus History/Undo/Sync/prose-tools registrations are wired and unit-tested: `undo/undo.ts` (`beatsBack` paragraph restore with live beat, deleted beat, and two scenes sharing a beat ID; `isEmptyPassages` with `beats: []`), `undo/plan.ts` (one Undo covering beat + anchors across collections), `storage/change-log.ts`, `undo/describe.ts`, `undo/agreed.ts`, `sync/combine/merge.ts` (item-by-item `Scene.beats` merge), `agent/prose-tools.ts` (`editProse` preserving anchors on migrated scenes), `workspace/document-session.ts` (atomic `Scene.beats` + blocks save on reorder/Ctrl+Z), and `agent/proposals.ts` (`proposalSnapshot` + legacy proposal replay on new build and untouched-world proposal on `d2b622d0`).
- [x] Shared `beats-migration.ts` read projection and atomic `ensureSceneBeatsMigrated` write path are tested across: (a) reading a closed legacy scene without writes, (b) writing a new beat to a closed legacy scene without hiding old beats, (c) open-session migration, (d) offline concurrent migration + legacy edit/delete in both sync orders without resurrecting deleted beats, and (e) reopen + Undo preserving beats, order, and anchors.
- [x] `trial-steps.ts` exercises migrated beats, `Scene.beats`, and anchors; `combine-trial.ts` (80-step ordinary and deletion sweeps `1..1000` plus targeted beat-migration trials) passes with zero new failures (documenting pre-existing `worldcrafter-dgc0` seed 986 explicitly); `sync-builds-trial.ts` verifies `d2b622d0` interop and fail-closed reload for `beat` and `Scene.beats`.
- [x] `docs/rebuild/history.md` and `docs/rebuild/sync.md` document cross-collection beat/anchor history and `Scene.beats` merging.
- [x] `cd app && bun run check` and `cd app && bun run build` pass.

## Scope

In: `Beat` & `Scene.beats` schema, 9 core registrations, History/Undo/Sync/document-session/prose-tools/proposals wiring, shared legacy migration, `history.md`/`sync.md` updates, and sync/combine trials.
Out: Ordered beat engine roll-up/contradictions/Co-author (`worldcrafter-zdud`), Notion-style Plate editor UI (`worldcrafter-vrfy`), and `StoryRule` (`worldcrafter-dgiq`).

## Report

A scene's beats are now `beat/<scene>/<beat>` story records, ordered by `Scene.beats`. The annotation keeps only which paragraph belongs to which beat. The beat editor looks and works as before.

**Different from the plan: there are no tombstones.** The plan had the migration check tombstones, so that a deleted beat isn't brought back by an older annotation. That can't hold when two updated devices each move the same scene's beats while apart and one of them deletes a beat. It would also hide beats after taking a world back to before the move. Instead the move empties `beats` in the annotation, so a beat still in an annotation is one nobody has moved or deleted. Undo, `putBack` and combining read an older change to those beats as a change to the records (`undo/beats.ts`, `sync/combine/beats.ts`). With that switched off, 14 of the 21 tests in `sync/combine/beats.test.ts` fail. With it, 3,000 seeds of three devices mixing both forms end alike, with no beat lost and no deleted beat back.

### Round 2: what the two reviews found

Every finding held, and all are fixed in `b74b3f75`.

| Finding | What was lost | Fix, and its test |
|---|---|---|
| Relinking a scene whose beats had moved (three cases) | A deleted beat came back on Undo, an older build's edit was dropped by sync, and another document's own beat went | The emptied annotation names the scene that has its beats (`movedTo`), and Undo and combining go by that and not by today's link. A scene that has beats takes none from another document. `story/beats-links.test.ts` |
| An open editor wrote its old map of paragraphs over a command's | The command's change to a paragraph | A save changes only the paragraphs the editor moved. `app/scene-beats.test.ts` "saving a beat leaves the paragraphs a command moved meanwhile" |
| A command's beat showed only after reopening | | `watchBeats` tells the workspace, which shows it by the way Undo and sync use. While text generates, it shows with the next save. "a command's beat shows in the open editor, and its next save keeps both" |
| `1-g1k0.1`: a restored paragraph lost its beat when the annotation was gone | An anchor to a live beat | The annotation is made again. `undo/beats.test.ts` "a paragraph that comes back is on its beat after no paragraph was on any" |
| Undo put a paragraph on a deleted beat | Undo reported success for a beat that wasn't there | It stays where it is and is listed as `missing`. `ac96542c` did the same, so this is older than this item. "Undo puts no paragraph back on a beat that is gone, and says so" |
| `1-g1k0.2`: a proposal didn't find a beat it refers to | | Beats are looked up by scene and ID. `agent/proposals.test.ts` "a typed plan on a scene that relies on a beat finds the beat" |
| `1-g1k0.3`: a failed read emptied the open outline | | The editor keeps what it had, and asks again at its next save. "beats that can't be read then leave the editor those it had" |
| `1-g1k0.4`: deleting a beat in the editor left refs to it | | "deleting a beat takes it out of what refers to it" |

`trial-sweep.ts moved … links` is new: devices also link the scene to another document and back. Round 1's `sync/combine/beats.ts` fails 127 of its first 1,000 seeds, and this one none of 3,000.

### Round 3

Both fix-now findings held, and are fixed in `1dcaff15`. Each test failed before its fix.

- `2-5vbv.1`: History refused to restore a paragraph or the text to a moment before the move, once the emptied annotation was gone. `beatsBack` now makes that record again with `beats: []`. `undo/beats.test.ts` "a paragraph from before the move comes back on its beat after the annotation went", and the same for the text.
- `2-5vbv.2`: sync took a loose document's new beat into the scene that had left it, when that scene had no beats. The scene now has to be linked to that document still. `story/beats-links.test.ts` "and also when the scene has no beats left", in both sync orders.

`bun run check`: 6709 pass, 1 skip, 0 fail, in 5 min 16 s. The `moved` sweep, seeds 1 to 3000 at 14 steps with and without `links`, and the `beats` sweep, seeds 1 to 1000 at 80 steps in `rule` and `memory`: 0 failed. The `links` sweep can't produce the second finding, because its devices never write in a document the scene has left. Only the test covers it.

Findings `2-5vbv.3`, `.4` and `.5` are deferred.

### Tests for each harm

| Harm | Test |
|---|---|
| 1. Lost beats or anchors | `app/scene-beats.test.ts` "the first change to a beat moves all of them, whole, in its one save"; `story/beats.test.ts` "a scene keeps its beats and their order", through 16 commands that write scenes, Trash, text and rows; `storage/world-file.test.ts` |
| 2. Deleted beats coming back | `sync/combine/beats.test.ts` "a beat deleted after the move stays deleted beside older changes" and "two devices that each move them don't bring back what one deleted", in both sync orders |
| 3. A write on read | `app/scene-beats.test.ts` "opening and closing one writes nothing"; `story/beats.test.ts` "are read with the scene, and reading writes nothing"; `story/spec-fields.test.ts`, unchanged |
| 4. Devices that diverge | `sync/combine/beats.test.ts` "beats added on both and moved on one are all there, in one order" and "different orders on both end as one, with no conflict"; every sweep now fails on a conflict about the order |
| 5. One Undo that covers half | `app/scene-beats.test.ts` "a reorder, its Ctrl+Z and its redo are each one save of prose, order and beats"; `undo/beats.test.ts` "one Undo and one Redo take a deleted beat's record, place and paragraphs" |

The third checklist line: (a) `story/beats.test.ts` "are read with the scene, and reading writes nothing"; (b) `app/scene-beats.test.ts` "a command on a closed scene moves its beats and adds to them"; (c) the same file, "the first change to a beat moves all of them"; (d) `sync/combine/beats.test.ts`, all of "a scene's beats changed apart"; (e) `app/scene-beats.test.ts` "a reorder, its Ctrl+Z and its redo" (which ends by reopening) and "History's Undo of a beat change reaches the open editor".

### What writes beats

| Path | How it goes through the one move |
|---|---|
| The open editor: the outline, drafting, suggestions, What happens next, regeneration, Ctrl+Z | `passages-controller.ts` hands the session an edit, and `saveActiveDocumentWrites` calls `ensureSceneBeatsMigrated` in the save's batch |
| Story commands and the story CLI | `executeStoryPlan` calls `ensureSceneBeatsMigrated` before it plans |
| Undo, Redo and `putBack` | `undo/beats.ts` (`moveBeats`), in the undo's batch |
| Sync, merging worldlines, bringing one change across | `sync/combine/beats.ts`, in the combined entries |
| The co-author's `editProse` | Changes anchors only, inside the story queue, and leaves `beats` as it finds it |
| Restoring the world to a moment, importing a world file | Writes a whole state as it was, in whichever form |
| The demo world | Writes the older form when it makes the world |

Scratchpad proposals and bookkeeping can't write beats: `proposal-plan.ts` refuses the commands.

### Measured

Run again in round 2, on `b74b3f75`:

- `bun run check`: 6704 pass, 1 skip, 0 fail, in 5 min 18 s. `bun run build` passes.
- Sweeps, seeds 1 to 1000 at 80 steps, `rule` and `memory`, each ordinary, with `deletions` and with `beats`: 0 failed in all six. In `memory`, a dismissed conflict came back in 4, 22 and 12 seeds, the same seeds as in round 1.
- `moved`, seeds 1 to 3000 at 14 steps, with and without `links`: 0 failed.
- `sync-builds-trial.ts --base d2b622d0`: "6 times d2b622d0 asked for an update, kept local writing and left the server intact. After updating, both devices and the server agreed.", in 2 min 2 s.
- `check:undo`, `check:history`, `check:arrows` and `check:regenerate`: PASS.

Not run again in round 2: the `405ec020` builds trial, `check:versions`, the merge trial and the 120-step sweep. The rest of this section is from round 1.

`bun scripts/trial-sweep.ts`, seeds 1 to 1000 at 80 steps. "Before" is `ac96542c`, which is `master` without this change. No seed fails in either.

| Sweep | Before | After |
|---|---|---|
| `rule` | 0 failed, 6 s | 0 failed, 6 s |
| `memory` | 0 failed, 24 s | 0 failed, 27 s |
| `rule`, `deletions` | 0 failed, 5 s | 0 failed, 6 s |
| `memory`, `deletions` | 0 failed, 27 s | 0 failed, 29 s |
| `rule`, `beats` (new) | | 0 failed, 6 s |
| `memory`, `beats` (new) | | 0 failed, 30 s |
| `moved`, seeds 1 to 3000 at 14 steps (new) | | 0 failed, 10 s |
| `rule` at 120 steps | 986 failed | 986 failed |

Seed 986 is `worldcrafter-dgc0`, and cuts down to the same 10 steps before and after. The seeds are the same, but the trial world now has a scene with beats, so a run isn't the same writes as before. `bun scripts/merge-trial.ts rule 1 1000 80` loses nothing, with and without `deletions`.

- `bun scripts/sync-builds-trial.ts`: "6 times d2b622d0 asked for an update, kept local writing and left the server intact. After updating, both devices and the server agreed.", in 2 min 2 s. "5 times 405ec020 asked for an update, kept local writing and left the server intact. After updating, both devices and the server agreed.", in 1 min 42 s. The world has an older beat throughout, which stays unmoved until the beat step. `d2b622d0` also opens and applies a Scratchpad review made by this build.
- `bun run check`: 6679 pass, 1 skip, 0 fail, in 5 min 17 s. The skip is the worldline test in memory storage, which has no worldlines.
- `bun run build`: passes. `check:undo`, `check:arrows`, `check:history` and `check:versions`: PASS.

### Bug found on the way

The merge trial found that a scene one device deleted and another edited came back without its order of beats, or with an empty `beats: []`. Both are fixed in `mergeSceneBeats`. It was in this item's own code.

### Known limits

None of these loses text.

- A command can't link to another scene's beat that hasn't been moved yet. It is refused as not existing.
- Linking a scene to another document leaves its moved beats with the scene. If that document has older beats of its own, they are kept but out of sight until the scene is unlinked or has no beats left.
- Ctrl+Z after deleting a beat in the editor brings the beat back, but not other records' links to it. History's Undo brings both.
- When two scenes share one document, its older beats show in only one of them.
- A save that changes beats fails, and is tried again, while the story can't be read.
- An open conflict about an older beat's text can't be put in place after the move. The listing stays, and can be dismissed.
- Settling a conflict by deleting a beat leaves its ID in `Scene.beats` and in the anchors, where it is skipped.
- Changing beats in the editor doesn't stamp the scene's `updatedAt`.
- `setBeatLinks` doesn't report links it dropped, and an edit report doesn't name beats.
- A document that is no scene's keeps its beats in its annotation, so the story can't read them.

### Responses

- 1-g1k0.1: fixed in b74b3f75ef4cff99ba2b9146483c64cb242c6f76
- 2-5vbv.1: fixed in 1dcaff15eee216a93775a5d4e74c7502b72a5293
- 2-5vbv.2: fixed in 1dcaff15eee216a93775a5d4e74c7502b72a5293
