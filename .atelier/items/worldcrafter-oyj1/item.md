---
schema: atelier.item
schema_version: 3
id: worldcrafter-oyj1
title: Restore scenes, articles and loose documents with their prose and references
status: approved
mission: worldcrafter-o2wm
labels: []
priority: medium
blocked_by:
- worldcrafter-vuq8
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3Aecea2353-d72e-4a2e-bade-66fbb48de37c
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T05:03:39.772Z
---

## Goal

Trash and restore scenes, articles and loose documents through typed commands without destroying graph references or prose.

## Done when

- [x] Route existing writer-facing removal through Trash. Cover the Wiki delete action, CLI and agent removals of scenes and articles (removeScene, removeActor, removeObject and removeEntity wherever exposed). Exercise those entry points and restore the original IDs, prose and inbound references. Do not call withoutRefs or delete the owned document.
- [x] Reserve removed identities, suspend continuity warnings for removed targets and exclude legacy fallback matches. Refuse removal if the open document cannot flush and close.
- [x] Test repeated operations, failure rollback, linked and open documents, container moves, restore order, persistence, old backups and history.
- [x] Verify removed records stay out of drafts, active manuscript selection, context, generation and agent tools. Ensure backup still contains them.
- [x] Test activeStory across queries, agent reads, disclosure and continuity. Validate loose document ownership in the serialized store operation and guard workspace open and restore paths.

## Scope

No purge or Trash page. Provide the active selection contract for later search, counts and export.

## Report

Removal now preserves the canonical story, its prose and inbound references. A separate marker for each removed item reserves its identity and owned prose. Existing Wiki deletion, CLI remove-scene/remove-actor/remove-object and every agent scene/article removal use that contract. Restore commands remove the marker instead of replaying an old snapshot, so unrelated edits and container moves survive. Writer-facing move positions map back into the canonical sequence while removed scenes keep their identities and membership. Explicit prose unlinking remains separate. PRODUCT.md and DESIGN.md describe the behavior; no Trash page or purge operation was added.

`activeStory` supplies the read contract for queries, Wiki trees, manuscript selection, disclosure, continuity, mentions, agent context and bookkeeping. Saving or applying commands to that projection is refused. Removed prose stays out of Drafts and legacy context. Malformed bibles refuse generation instead of falling through to legacy entries. Legacy scene disclosure is recalculated when its revealing scene is removed. Assembled prose requests and their revisions retain the Trash selection and refuse to send after it changes.

Loose ownership is checked inside the serialized store operation, including compound commands, against scene/article ownership, legacy entries and the Scratchpad. App removal flushes pending first prose and loaded editors, checks closing, and reopens saved document tabs if the removal write fails. Open, delayed-open and held-session save paths recheck the marker, including prose attached to an already removed owner by a later sync. The full canonical graph, documents and markers remain in JSON backups and Git history.

### Initial submission

- `bun run check` in app passed: TypeScript, Biome, and all 2,397 tests across 126 files. A separate final TypeScript check covers the final command-wrapper refactor.
- The targeted story/manuscript run passed 607 tests, and the targeted context/generation/Trash run passed 48 tests. It covers both memory and IndexedDB, Lighthouse Mara knowledge and scene links, original prose/IDs, restore order, repeated actions, failed saves and closes, failed removal rollback, pending article prose and session opens, held-session saves, ownership races, container moves, legacy Watcher aliases after import, malformed bibles, old-format inputs and Git history.
- CLI subprocess tests cover remove/add under an old scene ID, hidden Markdown until restore, and actor/object inbound links. Wiki component tests exercise its real delete action. Existing tests were changed to assert canonical retention separately from active visibility.
- `git diff --cached --check`, `atelier check --staged`, and `atelier check` passed. Only the intended item, product/design docs, implementation and regression tests are staged.

### Review fixes and evidence

The six findings in 1-vhym held. The app now publishes the active bible to its views, including Sources and the Talk action on stale tabs. Gloss, the Sources helpers, Talk scope checks and staged bookkeeping suggestions also filter direct calls. Talk rejects new topics on removed records before storing anything. Document ownership and disclosure still consult the original story when a later sync attaches prose to an already removed owner.

Commands refuse changes to a removed scene or hidden records that depend on it. Editing visible links keeps suspended links, including an opening scene while the writer changes a reader question's answer. The CLI builds edits from active links and commits to the complete story. Hidden facts and drive origins no longer produce false event gaps. A batch that cannot prepare its last removal rolls back earlier editors in reverse order.

Move positions map to a boundary between visible neighbors inside the destination and outside adjacent books and chapters. I compared 8,853 scene, chapter and book moves across 16 selections of removed scenes in a ten-scene manuscript against every possible insertion in the full order. The set of accepted positions agreed in every case. The regression tests also check the actual order after restore.

Two offline devices removing Mara and Arrival lost one removal when both wrote a shared list. This happened in either sync order on memory and IndexedDB. Each identity now has its own validated record keyed by kind and encoded ID. Both removals and independent restores converge in both orders with the in-process Worker. The by-kind index lets open and save checks read markers separately even while a full bible refresh is held.

An older app could still display removed prose through a document link and accept a backup containing that prose. IndexedDB version 8 prevents the older app from reopening the upgraded world. Backups and Git checkpoints require v5 only while a marker is present. One Git bundle now exercises ordinary v3, Scratchpad v4 and Trash v5 checkpoints. The pinned original bundle verifies, and v1 through v3 JSON still load without record churn on the second preparation on both adapters.

### Trials

The final `bun run check` passed TypeScript, Biome and 2,410 tests across 126 files. The staged diff and Atelier checks passed.

- In Chromium at 320 and 860 pixels, the Wiki confirmation measured 44 pixels high. Removing Mara kept her original record and scene links, with no entry in Drafts and no prose at the old link. A failed save kept the dirty editor open. With the first link refresh held, both the first and second edits survived removal.
- Through the sidebar and recovery page, a v7 writer could finish its last save before upgrade. A second reader opened at v8. The older build refused the upgraded world and a v5 backup.
- At 320, 860 and 1,400 pixels I outlined three chapters, moved one, started scene 2.1, edited the Scratchpad and imported a separate world. Editing the copy and removing and restoring the source left the two worlds independent.
- The CLI restored the original listings and links for an actor, object and scene. An agent removal followed by an unrelated scene edit and backup import excluded Mara's legacy entry and prose from mentions, chat and completion context. Restore kept the new scene summary, knowledge, links and original prose. A malformed story refused generation.

These trials use synthetic local worlds. They do not cover physical phones, deployed service workers, real providers or live cross-device sync with older devices. Update all clients before syncing. There is no purge operation or Trash page.

### Event links after review

I took over the item to carry the reviewed fixes through the shared command, storage and app paths. The second review identified one remaining way to erase an event link. I reproduced it for actors, objects and entities through the agent and for an actor through the CLI. All four cases failed before the fix. The shared `removeParticipant` command now checks for an active participant, as the reviewer suggested. The tests verify that removal fails while the article is in Trash, the link returns on restore and explicit unlinking works again.

I also exported a Chromium world containing a removed article and a Scratchpad, then imported a separate copy. All document and story records matched. The Scratchpad opened and the removed document stayed unavailable at its direct link. With that same v5 file on memory and IndexedDB, restoring the last article kept its prose, scene links, knowledge and Scratchpad. The next export used v4.

### Reviewer task

Review the full item against every Done when line and recheck 1-vhym. Include the six regressions, independent offline removals and restores, marker validation, the v7 writer and mixed v3 through v5 history. Check active and restored content through the Wiki, CLI and agent, failed saves and closes, late owner links and stale model requests. Run `bun run check` in app and `atelier check`, then record the verdict. Leave merge, push and mission closure to the lead.

### Responses

- 1-vhym.1: fixed in 4ba17130a394c51d0d6213dcbe7d46673cd9866b
- 1-vhym.2: fixed in 4ba17130a394c51d0d6213dcbe7d46673cd9866b
- 1-vhym.3: fixed in 4ba17130a394c51d0d6213dcbe7d46673cd9866b
- 1-vhym.4: fixed in 4ba17130a394c51d0d6213dcbe7d46673cd9866b
- 1-vhym.5: fixed in 4ba17130a394c51d0d6213dcbe7d46673cd9866b
- 1-vhym.6: fixed in 4ba17130a394c51d0d6213dcbe7d46673cd9866b
