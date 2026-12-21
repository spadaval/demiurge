---
schema: atelier.review
schema_version: 3
round: 1
commit: 3c7dbf936702783acdf1c4382b2daea5f8caf36f
reviewers:
- thread:delegated-task:command%3Amcp%3A7960a222-e7f7-499c-85ab-7539b12d4900%3Adelegate-task%3A22eb2a96-564b-4d40-a3d2-0560e3500f7c
model: null
verdict: approve
created_at: 2026-12-21T19:08:17.476Z
---

## Summary

- **Complexity:** medium — adds one narrow storage read (`StorageAdapter.readWriting()`) across memory, IndexedDB, connected and watched adapters, plus a pure saved-selection module (`app/src/manuscript/saved-view.ts`), populated legacy fixture and contract document shared by downstream mission items.
- **Value:** high — the mission outcome requires search, word counts and readable Markdown export to share one coherent, leak-free view of saved ownership and telling order without exposing Trash, Scratchpad or disputed writing.
- **Risk of merging it:** low — additive changes only, with no modifications to existing consumers, model-facing queries, UI, IndexedDB schema version, or JSON/Git backup formats.

The value outweighs the cost and the scope matches the goal and frozen decisions (`worldcrafter-ey1n` `decisions.md` §1); no `Shrink:` or `Reject:` finding is warranted.

### What was checked and how

- Read the full diff `master...3c7dbf936702783acdf1c4382b2daea5f8caf36f` (11 files: `app/src/storage/{types,memory,indexeddb}.ts`, `app/src/workspace/connected-storage.ts`, `app/src/app/bible.ts`, `app/src/manuscript/{saved-view.ts,saved-view.test.ts,fixtures/legacy-claims.ts}`, `app/src/storage/read-writing.test.ts`, `docs/rebuild/saved-writing.md`, and `.atelier/items/worldcrafter-skjo/item.md`) alongside `app/src/story/{store,story,trash,trash-record,wiki,scratchpad-id,containers,metadata}.ts`, `app/src/world/{facts,kinds}.ts`, `app/src/content/schema.ts`, `app/src/app/passages-model.ts`, and `.atelier/missions/worldcrafter-ey1n/{mission,decisions}.md`.
- Verified each Done-when line against both implementation and tests:
  - Single coherent read: memory clones `documents`, `storyRecords` and `worldEntries` synchronously; IndexedDB uses one `readonly` transaction over those three stores only (verified by `IDBDatabase.prototype.transaction` spy, held uncommitted `readwrite` transaction test, unchanged `exportWorld` and unchanged IndexedDB `working` revision token); connected and `watchStoryWrites` adapters forward `readWriting()` including reader connections and whole-read reconnect retry.
  - Ownership before visibility: `selectWriting` registers all canonical scene and article claims (`actor`, `object`, `entity` distinct) before filtering explicit Trash (`inTrash`), flags active owners suppressed by another owner's Trash (`removed`) without revealing hidden owners, reserves `SCRATCHPAD_ID` and `purpose: "world-scratchpad"` (`reserved`), withholds duplicate/incompatible/unknown-kind claims (`disputed`) from every result including loose drafts, attaches `parseEntryFacts`-validated legacy aliases only to uniquely owned compatible articles, and preserves `manuscriptComplete` independently of article/draft/unowned-entry `searchComplete` failures.
  - Fixtures and compatibility: `legacy-claims.ts` exercises all four legacy cases before and after `prepareWiki` and exact JSON restore on both adapters; pinned `lighthouse-v1`–`v3` fixtures remain unchanged with `worldEntries: []`, complete manuscript and incomplete Find (`doc-lamp`); invalid story diagnostics stay generic without leaking hidden record fields; model-facing queries (`sceneDocuments`, `storedProse`) and Git/JSON backup paths are untouched.
- Independently ran `NODE_OPTIONS=--max-old-space-size=4096 bunx tsc --noEmit`, `bun run lint` (Biome, 435 files, 0 issues), `git diff --check master...3c7dbf936702783acdf1c4382b2daea5f8caf36f`, `atelier check`, and targeted test suites covering `src/storage/`, `src/story/`, `src/workspace/`, `src/manuscript/`, `src/history/`, and `src/app/bible.test.ts` (1,043 tests across 40 files, all passing).

### What could not be checked

- Real-browser IndexedDB scheduling, multi-tab live sync and large-world latency (tests run in Bun with memory storage and `fake-indexeddb`).
- Live editor overlays, stale-read rejection across workspace switches and UI integration (explicitly out of scope and owned by `worldcrafter-rub3` and downstream items).
