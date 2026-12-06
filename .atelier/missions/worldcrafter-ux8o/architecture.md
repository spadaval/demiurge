# Architecture: Unified World Wiki & Bible Migration (`worldcrafter-ux8o`)

## Core Contracts

### 1. One Canonical Entity Identity & Legacy Migration
- `Actor` (`person` | `organization`) and `StoryObject` (`object`) in `app/src/story/story.ts` gain optional:
  - `documentId?: string` (links to a `StoredDocument` Plate prose tree, created on demand just like `Scene.documentId`).
  - `folderId?: string | null` (placement in the Wiki folder tree).
- Non-actor world kinds (`place`, `culture`, `magic_system`, `technology`, `natural_law`, `species`, `note`) are represented as first-class `WorldEntity` records in `Story` (`id`, `name`, `kind`, `notes`, `documentId?`, `folderId?`), added to `RefKind` so `Fact.about`, `Event` participants, `OpenQuestion.about`, `Scene` links (`reveals`, `implies`, `withholds`, `plants`, `paysOff`), `Knowledge.what`, and `Talk` (`TopicScope { kind: "record", ref }`) can reference them uniformly.
- **One-time migration of legacy `worldEntries`:** Owned by `worldcrafter-htym`. Existing `worldEntries` in world files (versions `1–3`, `app/src/storage/world-file.ts:60`) and IndexedDB databases (up to version `5`, `app/src/storage/indexeddb.ts:38`) migrate cleanly on load/import into unified `Actor` / `StoryObject` / `WorldEntity` records linked to their existing `documentId` without duplicating records or losing prose.

### 2. Arbitrary Nested Wiki Folders + One-Time Starter Folders
- `WikiFolder` record in `Story` (`storyRecords` collection, keeping `SYNC_FIELDS` and `world-file.ts` round-trip automatic):
  - `{ id: string; name: string; parentId: string | null; order: number }`
- Deleting a folder must not delete its articles (re-parent children to `parentId` or root `null`, or refuse if non-empty — implementer chooses and documents in tests; never silently drop prose documents).
- **One-time starter-folder seeding:** Because the app opens a single `default` world with no separate "create world" wizard, starter folders (`People`, `Organizations`, `Places`, `Cultures`, `Magic`, `Objects`, `History` — editable/deletable reversible defaults) are seeded **once** when a persisted `wikiSeeded` (or equivalent) marker record in `storyRecords` is absent and no folders exist yet. Once seeded, the marker persists so deleting all folders never re-seeds them, and deterministic folder IDs (`folder:people`, etc.) avoid duplicate starter folders across syncing devices.

### 3. Bidirectional Scene-Level Backlinks (`app/src/story/queries.ts`)
- Pure store-backed query `entityBacklinks(story, ref)` returns every `Scene` (in telling order, with `documentId` and link kinds such as `depicts`, `pressures`, `reveals`, `implies`, `withholds`, `plants`, `paysOff`, `actor`, `viewpoint`) and every atomic `Fact` / `Event` / `Drive` / `OpenQuestion` touching `ref`.
- Delivers scene-level jumps in Mission `worldcrafter-ux8o`; paragraph-level prose mention scanning across unlinked text remains out of scope (`worldcrafter-eh1z`).

### 4. Real-World Manuscript & Layer Wiring (`worldcrafter-xwae`)
- `app/src/app/manuscript.ts` derives books, chapters, reading order, and chronology spark directly from `Story.scenes` (via `bible.state`) instead of `loadOutline` (retiring the legacy `outline` dependency for live UI while keeping `outlines` collection readable for backward-compatible migration).
- `New scene` creates both a `StoredDocument` and a linked `Scene` record in `Story.scenes` atomically (or rolls back cleanly on error).
- `app/src/app/main.tsx` wires real worlds to bible-backed layers (`app/src/layers/bible.ts`) rather than an empty `layerSource`, and `app/src/layers/state.ts` does not default `Speakers` on when a scene has zero speaker data.

## Hotspot Files & Seams
- `app/src/story/story.ts`, `app/src/story/store.ts`, `app/src/story/refs.ts`, `app/src/story/commands.ts`, `app/src/story/queries.ts`, `app/src/story/tools.ts` — canonical schema, mutations, and backlinks.
- `app/src/storage/types.ts`, `app/src/storage/world-file.ts`, `app/src/storage/indexeddb.ts` — persistence, tombstones, and backward-compatible load of existing world files (v1–v3) and IndexedDB stores (up to v5).
- `app/src/app/manuscript.ts`, `app/src/app/main.tsx`, `app/src/app/rail.tsx`, `app/src/app/inspector.tsx` — UI consumers migrated in `xwae` and `v21q` (handoff seam for Mission `worldcrafter-ejbb`).

## Walking Skeleton
`worldcrafter-htym` proves the full vertical slice first: one-time starter-folder seeding (with persistent marker), creating a non-actor entity (`place:saltcombe`) + linking an optional Plate `documentId`, migrating legacy `worldEntries`, persisting through both Memory and IndexedDB `StorageAdapter`s, and round-tripping losslessly through `world-file.ts` JSON export/import.
