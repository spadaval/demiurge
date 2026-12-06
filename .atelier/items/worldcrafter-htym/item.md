---
schema: atelier.item
schema_version: 3
id: worldcrafter-htym
title: Unify World Wiki entities, folders, and starter folders in StorageAdapter and app/src/story/
status: changes_requested
mission: worldcrafter-ux8o
labels:
- architecture
- storage
- wiki
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A411c46af-f76b-43f5-a7a7-a2527583970a%3Adelegate-task%3A46c5522a-3bcc-479d-8181-a4da202d2e39
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.261469090Z
---

## Goal

Walking skeleton for Mission `worldcrafter-ux8o`: establish one canonical World Wiki entity and folder model in `app/src/story/` persisted through `StorageAdapter` (memory and IndexedDB), with one-time starter-folder seeding (including for the existing `default` world), one-time migration of legacy `worldEntries`, optional `documentId` Plate prose links, non-actor entity refs, scene-level backlinks, and lossless `world-file.ts` JSON export/import. See `architecture.md` in `.atelier/missions/worldcrafter-ux8o/`.

## Done when

- [x] `Actor` and `StoryObject` in `app/src/story/story.ts` support optional `documentId` and `folderId`; non-actor world entities (`place`, `culture`, `magic_system`, `technology`, `natural_law`, `species`, `note`) are first-class records in `Story` and valid `Ref` targets across `Fact.about`, `Event` participants, `OpenQuestion.about`, `Scene` links, `Knowledge.what`, and `Talk` (`TopicScope`).
- [x] `WikiFolder` records (`id`, `name`, `parentId`, `order`) persist in `storyRecords` with sync tombstones, cycle prevention on re-parenting, and safe delete behavior that never drops child articles or Plate documents.
- [x] Starter folders (`People`, `Organizations`, `Places`, `Cultures`, `Magic`, `Objects`, `History`, using deterministic IDs to prevent sync duplicates) seed **once** when a persisted marker in `storyRecords` is absent and no folders exist yet (including on the existing `default` world), and never re-seed after user deletion.
- [x] Existing legacy `worldEntries` in stored worlds or imported world files migrate cleanly into unified entities preserving their `documentId` and prose without duplication, covered by migration tests.
- [x] Pure `entityBacklinks(story, ref)` query in `app/src/story/queries.ts` returns every `Scene` (in telling order, with link kinds) and every `Fact`, `Event`, `Drive`, and `OpenQuestion` referencing `ref`.
- [x] Storage contract tests (memory + IndexedDB) and `world-file.ts` JSON export/import tests pass round-trip, and existing world files (versions `1–3`, `world-file.ts:60`) and IndexedDB databases (up to version `5`, `indexeddb.ts:38`) load without data loss.
- [x] A test proves that two devices which each seed starter folders in an empty world hold one set of starter folders after their records merge, because the folder IDs and the marker ID are deterministic (plan review `1-pw7v.8`).
- [x] `cd app && bun run check` passes.

## Lead notes

From the plan review's deferred findings, settled by the lead on 2026-12-06:

- `entityBacklinks(story, ref)` is a pure graph query over `Story`: scenes, link kinds and records. It does not read documents or match names in paragraphs (plan review `1-xc01.2`). Paragraph locations are `worldcrafter-eh1z`.
- An older build refuses a story that holds a record kind it does not know (`storyFromRecords` in `app/src/story/store.ts`). That is accepted: see decision 6 in `.atelier/missions/worldcrafter-ux8o/decisions.md`. Do not loosen the unknown-kind check in this item.

## Scope

In: `app/src/story/` schema, persistence (`store.ts`), `refs.ts`, `queries.ts`, starter-folder seeding, `worldEntries` migration, and `app/src/storage/` (`world-file.ts`, contract tests). Out: agent tool registration (`worldcrafter-9tvf`), Wiki UI (`worldcrafter-v21q`), and sidebar layout (`worldcrafter-ejbb`).

## Report

The bible now holds the World Wiki: non-actor world entities, nested folders, starter folders and links from articles to their prose documents, and legacy `worldEntries` become bible records when a world opens. Commit `ce408e6`; `cd app && bun run check` passes (1817 tests).

- **Schema** (`app/src/story/story.ts`). `Actor`, `StoryObject` and the new `WorldEntity` (`place`, `culture`, `magic_system`, `technology`, `natural_law`, `species`, `note`) share an optional `documentId` and `folderId`. `entity` is a new `RefKind`, so facts, participants, open questions, candidates, scene links, knowledge and talk topics (`entity:<id>`) can all name one. `setParticipant` now accepts entities: it used to refuse anything but actors and objects, which would have broken the event-participant line. The story file leaves every new key out when empty, so older files read and write the same.
- **Folders.** `WikiFolder` records persist as `folder/<id>` in `storyRecords`, so they get tombstones and sync like any bible record. New commands: `addFolder`, `renameFolder`, `moveFolder` (refuses moving a folder into itself or anything inside it), `removeFolder` (moves its folders and articles up to its parent, and never touches documents), plus `addEntity`, `updateEntity`, `removeEntity`, `setArticleDocument` and `fileArticle`. A loop that two devices' moves merge into still loads: `wikiTree` shows the looped folders at the top. Refusing such a story on load would have locked the writer out of their world.
- **Starter folders** (`app/src/story/wiki.ts`). There are seven, with IDs `starter-people` … `starter-history`, and a singleton `wikiSeeded` record. They seed only while the mark is absent and no folders exist, and the mark is set either way, so deleting them never brings them back. `prepareWiki` runs in `createAppServices` before the first bible read when the tab can write, so the existing `default` world is seeded too. It runs through the store's command queue via a new `updateStory`, and when there is nothing to do it writes nothing. A test seeds two empty stores, merges B's records into A, and gets one set of folders.
- **Legacy migration.** Each readable `worldEntries` record becomes an actor (person or organization) or an entity, with id `entry-<documentId>`, the document's title as name, the same `documentId`, and filed in the matching starter folder if that folder exists. An unlinked actor or entity of the same kind and name is linked instead of duplicated. Scene entries are skipped. Each migrated document gets a `migratedEntry/<documentId>` record, so an entity the writer removes later is not recreated. The `worldEntries` records and documents are left untouched: their fields, relations and aliases have no home in the bible yet, and `src/world/` still reads them. Tests cover a stored world and an imported version 1 world file over memory and IndexedDB, and a migrated world exports and re-imports losslessly.
- **`entityBacklinks(story, ref)`** (`app/src/story/queries.ts`) is a pure graph query. It returns scenes in telling order with their link kinds (`actor`, `viewpoint`, `depicts`, `pressures`, `reveals`, `implies`, `withholds`, `plants`, `paysOff`) and `documentId`, plus the facts, events (as participants), drives and open questions (directly or through a candidate's `touches`) that name the ref.
- **Compatibility.** World-file format and IndexedDB version are unchanged: the new records are ordinary `storyRecords`. The lighthouse fixture now holds every new record kind, so the existing world-file round-trip tests (memory and IndexedDB) and the "every record kind" test cover them. The old-version world-file and DB-upgrade tests pass unchanged.

Left for others:
- The wiki commands are left out of the agent's tools and the story CLI. A new `ToolCommandType` (every command except `WIKI_COMMAND_TYPES`) keeps both registries compiling without them; `worldcrafter-9tvf` registers them. The read tools already accept `entity` refs, and `list entity` works.
- Docs: `docs/rebuild/story-model.md` describes the entities, folders, starter seeding and migration, and the new singleton records.

Round 2 fix for 1-eu54.1: `reconcileMigratedArticles` in `app/src/story/wiki.ts` runs on every open after migration. It folds a record migration made (`entry-<documentId>`) into the other record for the same document, or an unlinked record of the same kind and name. The survivor is a record migration didn't make, then the lowest ID, so every device picks the same one. `redirectArticle` in `app/src/story/commands.ts` re-points every reference: refs, scene actors and viewpoint, drive owners, memberships, knowledge and version tellers. A reference to `entry-<documentId>` that arrives after the fold, written by a device that hadn't folded yet, is pointed at the record now linking that document. The regression test runs both devices through `syncWorld` and the in-process Worker, over memory and IndexedDB, and both end with one actor, both facts on it, identical records, and a further `prepareWiki` that writes nothing. One trade-off: an unlinked actor or entity the writer later adds with the same kind and name as a migrated one is folded into it on the next open. A talk topic scoped to a folded record (`actor:entry-…`) is not rewritten, since talk records sit outside the bible; it reads as removed.

### Responses

- 1-eu54.1: fixed in 2a0c8d224e5a5fc46fc5b867803e7a91b9b1414f
