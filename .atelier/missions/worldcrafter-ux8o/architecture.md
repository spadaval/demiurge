# Architecture: Unified World Wiki & Bible Migration (`worldcrafter-ux8o`)

## Core Contracts

### 1. One Canonical Entity Identity (No Duplicate Wiki vs. Story Records)
- `Actor` (`person` | `organization`) and `StoryObject` (`object`) in `app/src/story/story.ts` gain optional:
  - `documentId?: string` (links to a `StoredDocument` Plate prose tree, created on demand just like `Scene.documentId`).
  - `folderId?: string | null` (placement in the Wiki folder tree).
- Non-actor world kinds (`place`, `culture`, `magic_system`, `technology`, `natural_law`, `species`, `note`) are represented as first-class `WorldEntity` (or `WikiEntity`) records in `Story` (`id`, `name`, `kind`, `notes`, `documentId?`, `folderId?`), added to `RefKind` so `Fact.about`, `Event` participants, `OpenQuestion.about`, `Scene` links (`reveals`, `implies`, `withholds`, `plants`, `paysOff`), `Knowledge.what`, and `Talk` (`TopicScope { kind: "record", ref }`) can reference them uniformly.
- **No parallel `worldEntries` identity:** Existing `worldEntries` in v1/v2 world files or IndexedDB databases migrate cleanly on load/import into unified entities + folders rather than creating duplicate records.

### 2. Arbitrary Nested Wiki Folders + Starter Folders
- `WikiFolder` record in `Story` (`storyRecords` collection, keeping `SYNC_FIELDS` and `world-file.ts` round-trip automatic):
  - `{ id: string; name: string; parentId: string | null; order: number }`
- Deleting a folder must not delete its articles (re-parent children to `parentId` or root `null`, or refuse if non-empty — implementer chooses and documents in tests; never silently drop prose documents).
- **Starter folders seeded on new world creation** (when a fresh world has no folders and no entities yet): `People`, `Organizations`, `Places`, `Cultures`, `Magic`, `Objects`, `History`. Starter folders are ordinary `WikiFolder` records — fully renamable, nestable, and deletable.

### 3. Bidirectional Backlinks (`app/src/story/queries.ts`)
- Pure store-backed query `entityBacklinks(story, ref)` returns every `Scene` (in telling order, with `documentId`, link kind such as `depicts` / `pressures` / `reveals` / `implies` / `withholds` / `plants` / `paysOff` / `actor` / `viewpoint`, and matching prose block ID when the scene prose names it) and every atomic `Fact` / `Event` / `Drive` / `OpenQuestion` touching `ref`.
- Powers both the Wiki Article's **"In the Manuscript"** section and the Story Agent's backlink query tool.

### 4. Real-World Manuscript & Layer Wiring (`worldcrafter-xwae`)
- `app/src/app/manuscript.ts` derives books, chapters, reading order, and chronology spark directly from `Story.scenes` (via `bible.state`) instead of `loadOutline` (retiring the legacy `outline` dependency for live UI while keeping `outlines` collection readable for migration).
- `New scene` creates both a `StoredDocument` and a linked `Scene` record in `Story.scenes` atomically (or rolls back cleanly on error).
- `app/src/app/main.tsx` wires real worlds to bible-backed layers (`app/src/layers/bible.ts`) rather than an empty `layerSource`, and `app/src/layers/state.ts` does not default `Speakers` on when a scene has zero speaker data.

## Hotspot Files & Seams
- `app/src/story/story.ts`, `app/src/story/store.ts`, `app/src/story/refs.ts`, `app/src/story/commands.ts`, `app/src/story/queries.ts`, `app/src/story/tools.ts` — canonical schema and mutations.
- `app/src/storage/types.ts`, `app/src/storage/world-file.ts`, `app/src/storage/indexeddb.ts` — persistence, tombstones, and backward-compatible load of existing v1/v2 world files.
- `app/src/app/manuscript.ts`, `app/src/app/main.tsx`, `app/src/app/inspector.tsx` — UI consumers migrated in `xwae` and `v21q` (handoff seam for Mission `worldcrafter-ejbb`).

## Walking Skeleton
`worldcrafter-htym` proves the full vertical slice first: seeding starter folders on a new world, creating a non-actor entity (`place:saltcombe`) + linking an optional Plate `documentId`, persisting through both Memory and IndexedDB `StorageAdapter`s, and round-tripping losslessly through `world-file.ts` JSON export/import.
