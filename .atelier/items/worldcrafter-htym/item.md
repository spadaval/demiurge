---
schema: atelier.item
schema_version: 3
id: worldcrafter-htym
title: Unify World Wiki entities, folders, and starter folders in StorageAdapter and app/src/story/
status: open
mission: worldcrafter-ux8o
labels:
- architecture
- storage
- wiki
priority: high
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.261469090Z
---

## Goal

Walking skeleton for Mission `worldcrafter-ux8o`: establish one canonical World Wiki entity and folder model in `app/src/story/` persisted through `StorageAdapter` (memory and IndexedDB), with starter folders seeded on new world creation, optional `documentId` Plate prose links, non-actor entity refs, and lossless `world-file.ts` JSON export/import. See `architecture.md` in `.atelier/missions/worldcrafter-ux8o/`.

## Done when

- [ ] `Actor` and `StoryObject` in `app/src/story/story.ts` support optional `documentId` and `folderId`; non-actor world entities (`place`, `culture`, `magic_system`, `technology`, `natural_law`, `species`, `note`) are first-class records in `Story` and valid `Ref` targets across `Fact.about`, `Event` participants, `OpenQuestion.about`, `Scene` links, `Knowledge.what`, and `Talk` (`TopicScope`).
- [ ] `WikiFolder` records (`id`, `name`, `parentId`, `order`) persist in `storyRecords` with sync tombstones, cycle prevention on re-parenting, and safe delete behavior that never drops child articles or Plate documents.
- [ ] New worlds seed editable starter folders (`People`, `Organizations`, `Places`, `Cultures`, `Magic`, `Objects`, `History`) when empty, without overwriting existing folders or re-seeding after user deletion.
- [ ] Pure `entityBacklinks(story, ref)` query in `app/src/story/queries.ts` returns every `Scene` (in telling order, with link kinds) and every `Fact`, `Event`, `Drive`, and `OpenQuestion` referencing `ref`.
- [ ] Storage contract tests (memory + IndexedDB) and `world-file.ts` JSON export/import tests pass round-trip, and existing v1/v2 world files and IndexedDB stores load without data loss.
- [ ] `cd app && bun run check` passes.

## Scope

In: `app/src/story/` schema, persistence (`store.ts`), `refs.ts`, `queries.ts`, starter-folder seeding, and `app/src/storage/` (`world-file.ts`, contract tests). Out: agent tool registration (`worldcrafter-9tvf`), Wiki UI (`worldcrafter-v21q`), and sidebar layout (`worldcrafter-ejbb`).
