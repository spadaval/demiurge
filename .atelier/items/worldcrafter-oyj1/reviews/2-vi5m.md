---
schema: atelier.review
schema_version: 3
round: 2
commit: 85dab45742607afbac04ae13895c0e308c42478b
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3Affe6459c-77de-4ac8-b149-1426131082eb
model: null
verdict: approve
created_at: 2026-12-20T11:23:55.952Z
---

## Summary

All six findings from round 1 (`1-vhym.1`–`1-vhym.6`) are fixed, and the round-2 additions (per-item Trash markers for offline sync convergence, `listOfKind("trash")` with IndexedDB v8 `byKind` index and v6/v7 writer-lock protection, and format v5 gating for JSON backups and mixed v3–v5 Git bundles) hold against the goal and every Done when line. One minor non-blocking `Useful:` gap remains in `removeParticipant` (`defer`).

### What was checked and how

- **Full validation suite:** Ran `bun run check` in `app/` (`tsc --noEmit`, `biome check` across 357 files, and `bun test`: 2,410 pass, 0 fail across 126 files) and `atelier check` in the repo root (all records and descriptors validate).
- **Diff and contract audit:** Reviewed `git diff a37b32310bc13ff6b6b68a547690f1801c008160..85dab45742607afbac04ae13895c0e308c42478b` and the full branch diff `master...85dab45742607afbac04ae13895c0e308c42478b` across storage, sync, Git history, story commands/store/trash/edit-report/wiki/queries, context/generation, agent/bookkeeping, Talk, Gloss, Sources, CLI, and app services. Audited all callers of `loadStory`, `bible.state`, `storyRecords`, `withoutRefs`, and scene/article removal entry points.
- **Targeted reproduction probes (Bun against `app/src`):**
  - Rechecked all six `1-vhym` regressions directly: `bibleScene` (canonical vs `activeStory`), `listInternalSources`/`listWikiArticles`/`detectProseSuggestions`/`resolveInternalSource`/`sceneArticleLinks`, `scopeName`/`topicScopeProblem`/`topicPrompt`/`talkPageTitle`/`worldTabTitle`, `prepareSuggestionCommand`, `setSceneChapter` and hidden dependent records, `editLinks`/`setReaderQuestionScenes`, batch rollback in `executeStoryCommands`, and `gapSuspended` + fact/knowledge fixed point.
  - Probed `canonicalMoveIndex` with empty books/chapters, leading and trailing trashed scenes, and books/chapters whose only scenes are in Trash (moving scenes into and across them without splitting any container).
  - Probed offline two-device IndexedDB sync through `inProcessWorker` when device A removes an unlinked actor while device B attaches prose to that actor: after convergence, `assertActiveDocument` and `saveActiveDocumentWrites` block the late-linked prose on both devices and `trashedDocuments(activeStory(...))` retains it.
  - Probed v7→v8 `fake-indexeddb` upgrade with pre-existing `storyRecords` (`listOfKind` indexes existing and new records), special-character IDs (`a/b%20c é`) through `exportWorld`/`parseWorldFile`/`loadTrashState`, and compound `executeStoryCommands` (`setSceneDocument` + `removeDocument` refused atomically).
- **Not checked:** Browser rendering / phone-width CSS layout (44px targets), physical devices, deployed service workers, or live network sync (matching the submission's stated trial limits).

## Finding 1: Critical: Active read contract misses Gloss/Layers, Sources, Talk scopes, and stale tab chrome
Recommendation: fix now
Was: 1-vhym.1
Response: fixed in 4ba17130a394c51d0d6213dcbe7d46673cd9866b
Now: fixed

Verified: `createBible` publishes `activeStory(loaded.value)` to `bible.state`; `bibleScene`, `sources-model.ts` helpers, `talk/scope.ts` (`scopeName`/`topicScopeProblem`, plus `topicPrompt`/`talkPageTitle` via `scopeName`), `worldTabTitle`, and `prepareSuggestionCommand` all project `activeStory(story)` even on direct calls with a canonical story. `talk.start` and `talk.raise` reject removed scopes before writing anything.

## Finding 2: Important: Container and scene moves fail when a neighboring book or chapter starts with a trashed scene
Recommendation: fix now
Was: 1-vhym.2
Response: fixed in 4ba17130a394c51d0d6213dcbe7d46673cd9866b
Now: fixed

Verified: `canonicalMoveIndex` searches the full range `[left..right]` between visible neighbors for a boundary inside the destination run and outside neighboring book/chapter runs. Verified against leading/trailing trashed scenes, empty books/chapters, and containers whose only scenes are in Trash.

## Finding 3: Important: Unrelated scene-link edits either wipe canonical trashed links or fail with unknown_id
Recommendation: fix now
Was: 1-vhym.3
Response: fixed in 4ba17130a394c51d0d6213dcbe7d46673cd9866b
Now: fixed

Verified: `editLinks` preserves suspended references in `setSceneActors`, `setScenePressures`, `setSceneLinks`, `updateOpenQuestion`, and `updateCandidate`; `setReaderQuestionScenes` preserves a hidden `opensAt`/`answeredAt` end when `null` is sent; CLI `runEdit` builds from `activeStory(story)` and applies to canonical `story`; `Sources` reads projected `bible.state`.

## Finding 4: Important: Legacy disclosure in gatherWorldContext drops late-synced trashed documents
Recommendation: fix now
Was: 1-vhym.4
Response: fixed in 4ba17130a394c51d0d6213dcbe7d46673cd9866b
Now: fixed

Verified: `trashedDocuments` and `ownedDocuments` resolve against `sources.get(story) ?? story`, so calling `trashedDocuments(activeStory(story))` inside `enrichWithStory` (and `rail.tsx`) retains late-synced document IDs attached to already-trashed owners.

## Finding 5: Important: Commands allow mutating trashed scenes via setSceneChapter and mutating or deleting hidden dependent records
Recommendation: fix now
Was: 1-vhym.5
Response: fixed in 4ba17130a394c51d0d6213dcbe7d46673cd9866b
Now: fixed

Verified: `setSceneChapter` checks `isScene(command.id)` against `active.scenes`; `existing`, `resolveRefs`, `isActor`, `isDrive`, `isScene`, and `set*Metadata` validate against `activeStory(story)`, blocking mutations and deletions of hidden drives, facts, versions, knowledge, and memberships. (See Finding 7 for the remaining non-blocking `removeParticipant` check.)

## Finding 6: Important: Multi-removal command batches leak closed tabs on guard failure, and gapSuspended misses event_unreferenced from trashed drives/facts
Recommendation: fix now
Was: 1-vhym.6
Response: fixed in 4ba17130a394c51d0d6213dcbe7d46673cd9866b
Now: fixed

Verified: `executeStoryCommands` records each `PreparedRemoval` as it prepares and rolls back earlier closers in reverse order if a later `prepareRemoval` or the serialized write fails. `gapSuspended` checks `source.scenes` (`depicts`), `source.drives` (`origins`), and `source.facts` (`about`) for `event_unreferenced`, and `activeStory` runs a fixed-point loop over `facts` and `knowledge` after hiding drives and versions.

## Finding 7: Useful: removeParticipant checks canonical participants instead of active participants
Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in c99dcf6. removeParticipant checks active participants. The CLI regression and all three agent cases failed before the change and now preserve the event role through restore while allowing explicit unlinking afterwards.

In `app/src/story/commands.ts:2074-2089`, `case "removeParticipant"` checks `story.participants` instead of `active.participants` (and does not check `available(command.who)`). As a result, explicitly calling `removeParticipant` via CLI or agent tool for an actor, object, or entity that is currently in Trash succeeds and removes its canonical participation link instead of refusing with `unknown_id` (unlike `setParticipant` and the other commands in `commands.ts`).

Reproduced: after `setParticipant(storm, actor:mara, "keeper")` and `removeActor("mara")`, `applyStoryCommand(story, { type: "removeParticipant", event: "storm", who: { kind: "actor", id: "mara" } })` returns `ok` and drops Mara's canonical participation.

Because `activeStory` hides trashed participants from all views and queries, this is not reachable from the UI and is safe to defer; switching the existence check to `active.participants` will bring `removeParticipant` in line with the rest of `commands.ts`.
