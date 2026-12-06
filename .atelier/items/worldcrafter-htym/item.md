---
schema: atelier.item
schema_version: 3
id: worldcrafter-htym
title: Unify World Wiki entities, folders, and starter folders in StorageAdapter and app/src/story/
status: building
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

- [ ] `Actor` and `StoryObject` in `app/src/story/story.ts` support optional `documentId` and `folderId`; non-actor world entities (`place`, `culture`, `magic_system`, `technology`, `natural_law`, `species`, `note`) are first-class records in `Story` and valid `Ref` targets across `Fact.about`, `Event` participants, `OpenQuestion.about`, `Scene` links, `Knowledge.what`, and `Talk` (`TopicScope`).
- [ ] `WikiFolder` records (`id`, `name`, `parentId`, `order`) persist in `storyRecords` with sync tombstones, cycle prevention on re-parenting, and safe delete behavior that never drops child articles or Plate documents.
- [ ] Starter folders (`People`, `Organizations`, `Places`, `Cultures`, `Magic`, `Objects`, `History`, using deterministic IDs to prevent sync duplicates) seed **once** when a persisted marker in `storyRecords` is absent and no folders exist yet (including on the existing `default` world), and never re-seed after user deletion.
- [ ] Existing legacy `worldEntries` in stored worlds or imported world files migrate cleanly into unified entities preserving their `documentId` and prose without duplication, covered by migration tests.
- [ ] Pure `entityBacklinks(story, ref)` query in `app/src/story/queries.ts` returns every `Scene` (in telling order, with link kinds) and every `Fact`, `Event`, `Drive`, and `OpenQuestion` referencing `ref`.
- [ ] Storage contract tests (memory + IndexedDB) and `world-file.ts` JSON export/import tests pass round-trip, and existing world files (versions `1–3`, `world-file.ts:60`) and IndexedDB databases (up to version `5`, `indexeddb.ts:38`) load without data loss.
- [ ] A test proves that two devices which each seed starter folders in an empty world hold one set of starter folders after their records merge, because the folder IDs and the marker ID are deterministic (plan review `1-pw7v.8`).
- [ ] `cd app && bun run check` passes.

## Lead notes

From the plan review's deferred findings, settled by the lead on 2026-12-06:

- `entityBacklinks(story, ref)` is a pure graph query over `Story`: scenes, link kinds and records. It does not read documents or match names in paragraphs (plan review `1-xc01.2`). Paragraph locations are `worldcrafter-eh1z`.
- An older build refuses a story that holds a record kind it does not know (`storyFromRecords` in `app/src/story/store.ts`). That is accepted: see decision 6 in `.atelier/missions/worldcrafter-ux8o/decisions.md`. Do not loosen the unknown-kind check in this item.

## Scope

In: `app/src/story/` schema, persistence (`store.ts`), `refs.ts`, `queries.ts`, starter-folder seeding, `worldEntries` migration, and `app/src/storage/` (`world-file.ts`, contract tests). Out: agent tool registration (`worldcrafter-9tvf`), Wiki UI (`worldcrafter-v21q`), and sidebar layout (`worldcrafter-ejbb`).
